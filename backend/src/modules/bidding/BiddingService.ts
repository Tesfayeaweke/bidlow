import crypto from 'crypto';
import { Pool } from 'pg';
import Redis from 'ioredis';
import {
  centsToCanonical,
  parseEtbToCents,
  MoneyValidationError,
} from '../../utils/money';
import { BiddingLuaScripts, auctionKeys } from '../../redis/scripts';
import { ensureAuctionWarmed } from '../../redis/warmup';
import { WalletService, WalletError } from '../wallet/WalletService';
import { BidWriterWorker } from './BidWriterWorker';
import { RealtimeHub } from '../../ws/hub';

export class BiddingError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'BiddingError';
  }
}

interface AuctionSpecRow {
  id: string;
  title: string;
  bid_fee: string;
  min_bid: string;
  max_bid: string;
  status: string;
  ends_at: Date;
}

export class BiddingService {
  constructor(
    private readonly pool: Pool,
    private readonly redis: Redis,
    private readonly scripts: BiddingLuaScripts,
    private readonly walletService: WalletService,
    private readonly bidWriter: BidWriterWorker,
    private readonly hub?: RealtimeHub
  ) {}

  async placeBid(input: {
    userId: string;
    auctionId: string;
    amount: string | number;
    requestIdempotencyKey?: string;
  }) {
    let bidCents: bigint;
    try {
      bidCents = parseEtbToCents(input.amount);
    } catch (err) {
      throw new BiddingError(
        err instanceof MoneyValidationError ? err.message : 'Invalid bid amount',
        400,
        'INVALID_BID_AMOUNT'
      );
    }

    const auctionRes = await this.pool.query<AuctionSpecRow>(
      `SELECT id, title, bid_fee::text, min_bid::text, max_bid::text, status, ends_at
       FROM auctions WHERE id = $1`,
      [input.auctionId]
    );
    const auction = auctionRes.rows[0];
    if (!auction) {
      throw new BiddingError('Auction not found', 404, 'AUCTION_NOT_FOUND');
    }
    if (auction.status !== 'active' || Date.now() >= auction.ends_at.getTime()) {
      throw new BiddingError('Auction is closed; no more bids accepted', 400, 'AUCTION_CLOSED');
    }

    const minCents = parseEtbToCents(auction.min_bid);
    const maxCents = parseEtbToCents(auction.max_bid);
    if (bidCents < minCents || bidCents > maxCents) {
      throw new BiddingError(
        `Bid must be between ${centsToCanonical(minCents)} and ${centsToCanonical(maxCents)} ETB`,
        400,
        'BID_OUT_OF_RANGE'
      );
    }

    const canonicalAmount = centsToCanonical(bidCents);
    const feeCanonical = centsToCanonical(parseEtbToCents(auction.bid_fee));
    const bidId = crypto.randomUUID();
    const debitKey = input.requestIdempotencyKey
      ? `bid-req:${input.userId}:${input.requestIdempotencyKey}`
      : `bid:${bidId}`;

    // Warm Redis from PG if needed before atomic check
    await ensureAuctionWarmed(this.pool, this.redis, auction.id);

    // Step 1: Reserve/debit bid fee atomically in PostgreSQL (SELECT ... FOR UPDATE)
    let debitResult;
    try {
      debitResult = await this.walletService.debitBidFee({
        userId: input.userId,
        auctionId: auction.id,
        bidAmountCanonical: canonicalAmount,
        feeCanonical,
        idempotencyKey: debitKey,
        reference: `Bid ${canonicalAmount} ETB on ${auction.title}`,
      });
    } catch (err) {
      if (err instanceof WalletError) {
        throw new BiddingError(err.message, err.statusCode, err.code);
      }
      throw err;
    }

    // Step 2: Execute atomic uniqueness check + Redis Stream append inside Redis Lua
    const nowEpochMs = Date.now();
    const placedAtIso = new Date(nowEpochMs).toISOString();
    let luaRes;
    try {
      luaRes = await this.scripts.placeBid({
        auctionId: auction.id,
        userId: input.userId,
        canonicalAmount,
        nowEpochMs,
        endsAtEpochMs: auction.ends_at.getTime(),
        bidId,
        feePaidCanonical: feeCanonical,
        placedAtIso,
      });
    } catch (err) {
      // Unexpected Redis failure -> compensate wallet debit immediately
      await this.walletService.creditWallet({
        userId: input.userId,
        amountCanonical: feeCanonical,
        type: 'refund',
        idempotencyKey: `bid-comp:${debitKey}`,
        auctionId: auction.id,
        reference: `Compensation refund for failed bid on ${auction.title}`,
      });
      throw err;
    }

    if (!luaRes.ok) {
      // Compensate immediately so rejected bids NEVER charge the user
      await this.walletService.creditWallet({
        userId: input.userId,
        amountCanonical: feeCanonical,
        type: 'refund',
        idempotencyKey: `bid-comp:${debitKey}`,
        auctionId: auction.id,
        reference: `Auto-refund for rejected bid (${luaRes.reason})`,
      });
      if (luaRes.reason === 'DUPLICATE_BY_SELF') {
        throw new BiddingError(
          `You already bid ${canonicalAmount} ETB on this auction. Try a different amount!`,
          409,
          'DUPLICATE_BY_SELF'
        );
      }
      throw new BiddingError('Auction is closed; no more bids accepted', 400, 'AUCTION_CLOSED');
    }

    // Step 3: Trigger async PostgreSQL persistence (non-blocking hot path)
    this.bidWriter.enqueueAuction(auction.id);

    // Step 4: Emit real-time WebSocket updates without cross-user bid leakage
    if (this.hub) {
      this.hub.broadcastAuctionStats(auction.id, luaRes.totalBids, luaRes.totalParticipants);
      this.hub.notifyUser(input.userId, {
        type: 'WALLET_UPDATED',
        balance: debitResult.balanceAfter,
      });
      if (luaRes.displacedOwner && luaRes.displacedOwner !== input.userId) {
        this.hub.notifyUser(luaRes.displacedOwner, {
          type: 'BID_STATUS_CHANGED',
          auctionId: auction.id,
          amount: canonicalAmount,
          status: 'TAKEN',
          message: `Your bid ${canonicalAmount} ETB is now TAKEN`,
        });
      }
    }

    const status = luaRes.count === 1 ? 'UNIQUE' : 'TAKEN';
    return {
      bid: {
        id: bidId,
        auctionId: auction.id,
        amount: canonicalAmount,
        feePaid: feeCanonical,
        status,
        placedAt: placedAtIso,
      },
      newBalance: debitResult.balanceAfter,
      totalBids: luaRes.totalBids,
      totalParticipants: luaRes.totalParticipants,
    };
  }

  /**
   * Returns ONLY the authenticated user's own bids for the specified auction.
   * Reads live uniqueness status from Redis while active, falling back to PG post-close.
   */
  async getMyBids(userId: string, auctionId: string) {
    await this.bidWriter.drainAuction(auctionId);

    const rowsRes = await this.pool.query<{
      id: string;
      bid_amount: string;
      fee_paid: string;
      is_unique: boolean;
      placed_at: Date;
    }>(
      `SELECT id, bid_amount::text, fee_paid::text, is_unique, placed_at
       FROM bids
       WHERE auction_id = $1 AND user_id = $2
       ORDER BY placed_at DESC`,
      [auctionId, userId]
    );

    const bidsKey = auctionKeys(auctionId).bids;
    const amounts = rowsRes.rows.map((r) => centsToCanonical(parseEtbToCents(r.bid_amount)));
    const redisCounts =
      amounts.length > 0 ? await this.redis.hmget(bidsKey, ...amounts) : [];

    return rowsRes.rows.map((row, idx) => {
      const canonical = amounts[idx];
      const liveCntStr = redisCounts[idx];
      const isUnique =
        liveCntStr !== null && liveCntStr !== undefined
          ? Number(liveCntStr) === 1
          : row.is_unique;

      return {
        id: row.id,
        amount: canonical,
        feePaid: centsToCanonical(parseEtbToCents(row.fee_paid)),
        status: isUnique ? ('UNIQUE' as const) : ('TAKEN' as const),
        placedAt: row.placed_at.toISOString(),
      };
    });
  }
}
