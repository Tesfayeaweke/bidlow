import crypto from 'crypto';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { auctionKeys } from './scripts';
import { parseEtbToCents, centsToCanonical } from '../utils/money';

/**
 * Ensures Redis bid structures for an active auction are hydrated from PostgreSQL
 * if Redis has no active cache (e.g., after Redis restart). Uses a short NX lock
 * to avoid duplicate hydration under concurrent traffic.
 */
export async function ensureAuctionWarmed(
  pool: Pool,
  redis: Redis,
  auctionId: string
): Promise<void> {
  const keys = auctionKeys(auctionId);
  const alreadyWarmed = await redis.exists(keys.warmed);
  if (alreadyWarmed === 1) {
    return;
  }

  const lockKey = `auction:{${auctionId}}:warm_lock`;
  const lockToken = crypto.randomUUID();
  const acquired = await redis.set(lockKey, lockToken, 'PX', 5000, 'NX');

  if (!acquired) {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 25));
      if ((await redis.exists(keys.warmed)) === 1) return;
    }
    return;
  }

  try {
    if ((await redis.exists(keys.warmed)) === 1) return;

    const auctionRes = await pool.query<{ status: string }>(
      'SELECT status FROM auctions WHERE id = $1',
      [auctionId]
    );
    const auction = auctionRes.rows[0];
    if (!auction) return;

    const bidsRes = await pool.query<{
      user_id: string;
      bid_amount: string;
    }>('SELECT user_id, bid_amount::text FROM bids WHERE auction_id = $1 ORDER BY placed_at ASC', [
      auctionId,
    ]);

    const pipeline = redis.multi();
    pipeline.del(keys.bids, keys.participants, keys.totalBids, keys.firstOwner);

    if (auction.status !== 'active') {
      pipeline.set(keys.frozen, String(Date.now()));
    }

    const amountCounts = new Map<string, number>();
    const amountFirstOwner = new Map<string, string>();
    const userSet = new Set<string>();

    for (const row of bidsRes.rows) {
      const canonical = centsToCanonical(parseEtbToCents(row.bid_amount));
      const userBidsKey = auctionKeys(auctionId, row.user_id).userBids;
      pipeline.sadd(userBidsKey, canonical);
      const nextCount = (amountCounts.get(canonical) ?? 0) + 1;
      amountCounts.set(canonical, nextCount);
      if (nextCount === 1) {
        amountFirstOwner.set(canonical, row.user_id);
      } else {
        amountFirstOwner.delete(canonical);
      }
      userSet.add(row.user_id);
    }

    for (const [amt, cnt] of amountCounts.entries()) {
      pipeline.hset(keys.bids, amt, String(cnt));
    }
    for (const [amt, ownerId] of amountFirstOwner.entries()) {
      pipeline.hset(keys.firstOwner, amt, ownerId);
    }
    pipeline.set(keys.totalBids, String(bidsRes.rows.length));
    pipeline.set(keys.participants, String(userSet.size));
    pipeline.set(keys.warmed, '1');
    await pipeline.exec();
  } finally {
    const current = await redis.get(lockKey);
    if (current === lockToken) {
      await redis.del(lockKey);
    }
  }
}
