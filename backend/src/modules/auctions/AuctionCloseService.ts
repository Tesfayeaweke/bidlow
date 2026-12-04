import { Pool } from 'pg';
import Redis from 'ioredis';
import { withTransaction } from '../../db/pool';
import { BiddingLuaScripts, auctionKeys } from '../../redis/scripts';
import { ensureAuctionWarmed } from '../../redis/warmup';
import { centsToCanonical, parseEtbToCents, parseSignedDbDecimalToCents } from '../../utils/money';
import { CanonicalAuditBidEntry, computeAuditHash, maskPhone } from '../../utils/privacy';
import { BidWriterWorker } from '../bidding/BidWriterWorker';
import { WalletService } from '../wallet/WalletService';
import { RealtimeHub } from '../../ws/hub';
import { AuctionError } from './AuctionService';
import { resolveLowestUniqueBid } from './WinnerResolver';

interface JoinedBidRow {
  id: string;
  user_id: string;
  bid_amount: string;
  fee_paid: string;
  placed_at: Date;
  phone_number: string;
  full_name: string;
}

export class AuctionCloseService {
  private schedulerTimer: NodeJS.Timeout | null = null;
  private schedulerBusy = false;

  constructor(
    private readonly pool: Pool,
    private readonly redis: Redis,
    private readonly scripts: BiddingLuaScripts,
    private readonly bidWriter: BidWriterWorker,
    private readonly walletService: WalletService,
    private readonly hub?: RealtimeHub
  ) {}

  startScheduler(intervalMs: number = 1000): void {
    if (this.schedulerTimer) return;
    this.schedulerTimer = setInterval(() => {
      void this.closeExpiredAuctions().catch(() => undefined);
    }, intervalMs);
  }

  stopScheduler(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  async closeExpiredAuctions(): Promise<string[]> {
    if (this.schedulerBusy) return [];
    this.schedulerBusy = true;
    try {
      const due = await this.pool.query<{ id: string }>(
        "SELECT id FROM auctions WHERE status = 'active' AND ends_at <= NOW()"
      );
      const closedIds: string[] = [];
      for (const row of due.rows) {
        await this.closeAuction(row.id);
        closedIds.push(row.id);
      }
      return closedIds;
    } finally {
      this.schedulerBusy = false;
    }
  }

  /**
   * Freezes Redis BEFORE reading snapshot counts, drains pending stream writes,
   * deterministically resolves Lowest Unique Bid, writes immutable SHA-256 audit_hash,
   * and marks auction closed inside a single PostgreSQL transaction.
   */
  async closeAuction(auctionId: string) {
    await ensureAuctionWarmed(this.pool, this.redis, auctionId);

    // 1. Freeze Redis atomically BEFORE reading counts
    const snapshot = await this.scripts.freezeAndClose(auctionId, Date.now());

    // 2. Drain any pending stream entries into PostgreSQL
    await this.bidWriter.drainAuction(auctionId);

    const outcome = await withTransaction(this.pool, async (client) => {
      const auctionRes = await client.query<{ id: string; status: string }>(
        'SELECT id, status FROM auctions WHERE id = $1 FOR UPDATE',
        [auctionId]
      );
      const auction = auctionRes.rows[0];
      if (!auction) {
        throw new AuctionError('Auction not found', 404, 'AUCTION_NOT_FOUND');
      }

      if (auction.status === 'closed') {
        const existingRes = await client.query<{
          id: string;
          winner_user_id: string | null;
          winning_bid: string | null;
          total_revenue: string;
          total_bids: number;
          unique_bids_count: number;
          audit_hash: string;
          determined_at: Date;
        }>(
          `SELECT id, winner_user_id, winning_bid::text, total_revenue::text,
                  total_bids, unique_bids_count, audit_hash, determined_at
           FROM auction_results WHERE auction_id = $1`,
          [auctionId]
        );
        const existing = existingRes.rows[0];
        if (existing) {
          return {
            alreadyClosed: true,
            result: {
              id: existing.id,
              auctionId,
              winnerUserId: existing.winner_user_id,
              winningBid: existing.winning_bid
                ? centsToCanonical(parseEtbToCents(existing.winning_bid))
                : null,
              totalRevenue: centsToCanonical(parseSignedDbDecimalToCents(existing.total_revenue)),
              totalBids: existing.total_bids,
              uniqueBidsCount: existing.unique_bids_count,
              auditHash: existing.audit_hash,
              determinedAt: existing.determined_at.toISOString(),
            },
          };
        }
      }

      if (auction.status === 'cancelled') {
        throw new AuctionError('Cannot close a cancelled auction', 400, 'AUCTION_CANCELLED');
      }

      const bidsRes = await client.query<JoinedBidRow>(
        `SELECT b.id, b.user_id, b.bid_amount::text, b.fee_paid::text, b.placed_at,
                u.phone_number, u.full_name
         FROM bids b
         JOIN users u ON u.id = b.user_id
         WHERE b.auction_id = $1
         ORDER BY b.placed_at ASC, b.id ASC`,
        [auctionId]
      );

      // Build authoritative count map from Redis snapshot if populated, falling back to PG
      const counts: Record<string, number> =
        Object.keys(snapshot.bidCounts).length > 0 ? { ...snapshot.bidCounts } : {};

      if (Object.keys(counts).length === 0) {
        for (const b of bidsRes.rows) {
          const amt = centsToCanonical(parseEtbToCents(b.bid_amount));
          counts[amt] = (counts[amt] ?? 0) + 1;
        }
      }

      const resolution = resolveLowestUniqueBid(counts);
      let totalRevenueCents = 0n;
      const participants = new Set<string>();
      const auditEntries: CanonicalAuditBidEntry[] = [];

      let winnerUserId: string | null = null;
      let winnerName: string | null = null;
      let winnerMaskedPhone: string | null = null;

      for (const b of bidsRes.rows) {
        const canonicalAmount = centsToCanonical(parseEtbToCents(b.bid_amount));
        totalRevenueCents += parseEtbToCents(b.fee_paid);
        participants.add(b.user_id);

        const masked = maskPhone(b.phone_number);
        auditEntries.push({
          bidId: b.id,
          maskedPhone: masked,
          bidAmount: canonicalAmount,
          placedAt: b.placed_at.toISOString(),
        });

        if (resolution.winningBid !== null && canonicalAmount === resolution.winningBid) {
          winnerUserId = b.user_id;
          winnerName = b.full_name;
          winnerMaskedPhone = masked;
        }

        // Ensure final DB is_unique flag matches authoritative resolution
        const isUniqueFinal = counts[canonicalAmount] === 1;
        await client.query('UPDATE bids SET is_unique = $2 WHERE id = $1', [b.id, isUniqueFinal]);
      }

      const auditHash = computeAuditHash(auctionId, auditEntries);
      const totalRevenueStr = centsToCanonical(totalRevenueCents);
      const totalBidsCount = bidsRes.rows.length;

      await client.query(
        `UPDATE auctions
         SET status = 'closed', total_bids = $2, total_participants = $3
         WHERE id = $1`,
        [auctionId, totalBidsCount, participants.size]
      );

      const insertedRes = await client.query<{ id: string; determined_at: Date }>(
        `INSERT INTO auction_results (
          auction_id, winner_user_id, winning_bid, total_revenue,
          total_bids, unique_bids_count, audit_hash
        ) VALUES ($1, $2, $3::numeric(12,2), $4::numeric(12,2), $5, $6, $7)
        RETURNING id, determined_at`,
        [
          auctionId,
          winnerUserId,
          resolution.winningBid,
          totalRevenueStr,
          totalBidsCount,
          resolution.uniqueBidsCount,
          auditHash,
        ]
      );

      return {
        alreadyClosed: false,
        result: {
          id: insertedRes.rows[0].id,
          auctionId,
          winnerUserId,
          winnerName,
          winnerMaskedPhone,
          winningBid: resolution.winningBid,
          totalRevenue: totalRevenueStr,
          totalBids: totalBidsCount,
          uniqueBidsCount: resolution.uniqueBidsCount,
          auditHash,
          determinedAt: insertedRes.rows[0].determined_at.toISOString(),
        },
      };
    });

    if (!outcome.alreadyClosed && this.hub) {
      this.hub.broadcastAuctionClosed(auctionId, outcome.result.winningBid);
    }

    return outcome.result;
  }

  /**
   * Cancels an active auction and refunds every participant's paid bid fees
   * using deterministic per-bid idempotency keys (`refund:<auctionId>:<bidId>`).
   */
  async cancelAndRefundAuction(auctionId: string) {
    await this.redis.set(auctionKeys(auctionId).frozen, String(Date.now()));
    await this.bidWriter.drainAuction(auctionId);

    const bidsToRefund = await withTransaction(this.pool, async (client) => {
      const auctionRes = await client.query<{ status: string }>(
        'SELECT status FROM auctions WHERE id = $1 FOR UPDATE',
        [auctionId]
      );
      const auction = auctionRes.rows[0];
      if (!auction) {
        throw new AuctionError('Auction not found', 404, 'AUCTION_NOT_FOUND');
      }
      if (auction.status === 'closed') {
        throw new AuctionError('Cannot cancel an already closed auction', 400, 'AUCTION_CLOSED');
      }

      await client.query("UPDATE auctions SET status = 'cancelled' WHERE id = $1", [auctionId]);
      const bidsRes = await client.query<{
        id: string;
        user_id: string;
        fee_paid: string;
      }>('SELECT id, user_id, fee_paid::text FROM bids WHERE auction_id = $1 ORDER BY placed_at ASC', [
        auctionId,
      ]);
      return bidsRes.rows;
    });

    let refundedCount = 0;
    for (const bid of bidsToRefund) {
      const res = await this.walletService.creditWallet({
        userId: bid.user_id,
        amountCanonical: centsToCanonical(parseEtbToCents(bid.fee_paid)),
        type: 'refund',
        idempotencyKey: `refund:${auctionId}:${bid.id}`,
        auctionId,
        reference: `Refund for cancelled auction ${auctionId}`,
      });
      if (!res.alreadyProcessed) refundedCount += 1;
    }

    return { auctionId, status: 'cancelled', refundedCount };
  }

  /**
   * Public Provably Fair audit view exposed strictly AFTER auction close,
   * masking all phone numbers (`0911****11`) so zero PII is exposed.
   */
  async getPublicAudit(auctionId: string) {
    const auctionRes = await this.pool.query<{ status: string; title: string; prize_value: string }>(
      'SELECT status, title, prize_value::text FROM auctions WHERE id = $1',
      [auctionId]
    );
    const auction = auctionRes.rows[0];
    if (!auction) {
      throw new AuctionError('Auction not found', 404, 'AUCTION_NOT_FOUND');
    }
    if (auction.status !== 'closed') {
      throw new AuctionError(
        'Audit ledger is sealed while auction is still active',
        409,
        'AUCTION_STILL_ACTIVE'
      );
    }

    const resultRes = await this.pool.query<{
      id: string;
      winner_user_id: string | null;
      winner_name: string | null;
      winner_phone: string | null;
      winning_bid: string | null;
      total_revenue: string;
      total_bids: number;
      unique_bids_count: number;
      audit_hash: string;
      determined_at: Date;
    }>(
      `SELECT ar.id, ar.winner_user_id, u.full_name AS winner_name, u.phone_number AS winner_phone,
              ar.winning_bid::text, ar.total_revenue::text, ar.total_bids,
              ar.unique_bids_count, ar.audit_hash, ar.determined_at
       FROM auction_results ar
       LEFT JOIN users u ON u.id = ar.winner_user_id
       WHERE ar.auction_id = $1`,
      [auctionId]
    );
    const result = resultRes.rows[0];
    if (!result) {
      throw new AuctionError('Auction result missing', 404, 'RESULT_NOT_FOUND');
    }

    const bidsRes = await this.pool.query<{
      id: string;
      bid_amount: string;
      placed_at: Date;
      phone_number: string;
    }>(
      `SELECT b.id, b.bid_amount::text, b.placed_at, u.phone_number
       FROM bids b
       JOIN users u ON u.id = b.user_id
       WHERE b.auction_id = $1
       ORDER BY b.placed_at ASC, b.id ASC`,
      [auctionId]
    );

    const distribution: Record<string, number> = {};
    const entries: CanonicalAuditBidEntry[] = bidsRes.rows.map((b) => {
      const amt = centsToCanonical(parseEtbToCents(b.bid_amount));
      distribution[amt] = (distribution[amt] ?? 0) + 1;
      return {
        bidId: b.id,
        maskedPhone: maskPhone(b.phone_number),
        bidAmount: amt,
        placedAt: b.placed_at.toISOString(),
      };
    });

    const sortedDistribution = Object.entries(distribution)
      .sort(([a], [b]) => {
        const diff = parseEtbToCents(a) - parseEtbToCents(b);
        return diff < 0n ? -1 : diff > 0n ? 1 : 0;
      })
      .map(([amount, count]) => ({ amount, count }));

    return {
      auctionId,
      auctionTitle: auction.title,
      prizeValue: centsToCanonical(parseEtbToCents(auction.prize_value)),
      winnerUserId: result.winner_user_id,
      winnerName: result.winner_name,
      winnerMaskedPhone: result.winner_phone ? maskPhone(result.winner_phone) : null,
      winningBid: result.winning_bid
        ? centsToCanonical(parseEtbToCents(result.winning_bid))
        : null,
      totalRevenue: centsToCanonical(parseSignedDbDecimalToCents(result.total_revenue)),
      totalBids: result.total_bids,
      uniqueBidsCount: result.unique_bids_count,
      auditHash: result.audit_hash,
      determinedAt: result.determined_at.toISOString(),
      distribution: sortedDistribution,
      entries,
    };
  }
}
