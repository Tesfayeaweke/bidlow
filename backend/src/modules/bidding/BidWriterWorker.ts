import { Pool } from 'pg';
import Redis from 'ioredis';
import { withTransaction } from '../../db/pool';
import { auctionKeys } from '../../redis/scripts';

const CONSUMER_GROUP = 'pg_writers';
const CONSUMER_NAME = 'writer_1';

interface ParsedStreamBid {
  streamId: string;
  bidId: string;
  auctionId: string;
  userId: string;
  amount: string;
  feePaid: string;
  isUnique: boolean;
  placedAt: string;
}

export class BidWriterWorker {
  private readonly knownAuctions = new Set<string>();
  private readonly drainInFlight = new Map<string, Promise<void>>();
  private readonly needsRedrain = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly pool: Pool, private readonly redis: Redis) {}

  start(intervalMs: number = 250): void {
    this.stopped = false;
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flushAllKnown().catch(() => undefined);
    }, intervalMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flushAllKnown();
  }

  enqueueAuction(auctionId: string): void {
    this.knownAuctions.add(auctionId);
    if (!this.stopped) {
      setImmediate(() => {
        void this.drainAuction(auctionId).catch(() => undefined);
      });
    }
  }

  async flushAllKnown(): Promise<void> {
    for (const auctionId of Array.from(this.knownAuctions)) {
      await this.drainAuction(auctionId);
    }
  }

  async drainAuction(auctionId: string): Promise<void> {
    this.needsRedrain.add(auctionId);
    const existing = this.drainInFlight.get(auctionId);
    if (existing) {
      return existing;
    }
    const task = (async () => {
      while (this.needsRedrain.has(auctionId)) {
        this.needsRedrain.delete(auctionId);
        await this.doDrainAuction(auctionId);
      }
    })().finally(() => {
      this.drainInFlight.delete(auctionId);
    });
    this.drainInFlight.set(auctionId, task);
    return task;
  }

  private async doDrainAuction(auctionId: string): Promise<void> {
    const streamKey = auctionKeys(auctionId).stream;
    const exists = await this.redis.exists(streamKey);
    if (exists === 0) return;

    try {
      await this.redis.xgroup('CREATE', streamKey, CONSUMER_GROUP, '0', 'MKSTREAM');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('BUSYGROUP')) throw err;
    }

    // First recover any pending unacknowledged entries ("0"), then read new entries (">")
    for (const cursor of ['0', '>'] as const) {
      while (true) {
        const res = (await this.redis.xreadgroup(
          'GROUP',
          CONSUMER_GROUP,
          CONSUMER_NAME,
          'COUNT',
          100,
          'STREAMS',
          streamKey,
          cursor
        )) as [string, [string, string[]][]][] | null;

        if (!res || res.length === 0) break;
        const entries = res[0][1];
        if (!entries || entries.length === 0) break;

        const parsed = entries.map(([streamId, fields]) =>
          this.parseStreamFields(streamId, fields)
        );
        await this.persistBatch(auctionId, parsed);
        await this.redis.xack(
          streamKey,
          CONSUMER_GROUP,
          ...parsed.map((p) => p.streamId)
        );

        if (entries.length < 100 && cursor === '>') break;
        if (cursor === '0' && entries.length === 0) break;
      }
    }
  }

  private parseStreamFields(streamId: string, rawFields: string[]): ParsedStreamBid {
    const map: Record<string, string> = {};
    for (let i = 0; i < rawFields.length; i += 2) {
      map[rawFields[i]] = rawFields[i + 1];
    }
    return {
      streamId,
      bidId: map.bidId,
      auctionId: map.auctionId,
      userId: map.userId,
      amount: map.amount,
      feePaid: map.feePaid,
      isUnique: map.isUnique === '1',
      placedAt: map.placedAt,
    };
  }

  private async persistBatch(auctionId: string, batch: ParsedStreamBid[]): Promise<void> {
    if (batch.length === 0) return;

    await withTransaction(this.pool, async (client) => {
      const duplicateAmounts = new Set<string>();

      for (const item of batch) {
        await client.query(
          `INSERT INTO bids (id, auction_id, user_id, bid_amount, fee_paid, is_unique, placed_at)
           VALUES ($1, $2, $3, $4::numeric(12,2), $5::numeric(12,2), $6, $7::timestamptz)
           ON CONFLICT (auction_id, user_id, bid_amount) DO NOTHING`,
          [
            item.bidId,
            item.auctionId,
            item.userId,
            item.amount,
            item.feePaid,
            item.isUnique,
            item.placedAt,
          ]
        );
        if (!item.isUnique) {
          duplicateAmounts.add(item.amount);
        }
      }

      if (duplicateAmounts.size > 0) {
        await client.query(
          `UPDATE bids
           SET is_unique = FALSE
           WHERE auction_id = $1 AND bid_amount = ANY($2::numeric(12,2)[]) AND is_unique = TRUE`,
          [auctionId, Array.from(duplicateAmounts)]
        );
      }

      await client.query(
        `UPDATE auctions a
         SET
           total_bids = sub.cnt,
           total_participants = sub.participants
         FROM (
           SELECT COUNT(*)::int AS cnt, COUNT(DISTINCT user_id)::int AS participants
           FROM bids
           WHERE auction_id = $1
         ) sub
         WHERE a.id = $1`,
        [auctionId]
      );
    });
  }
}
