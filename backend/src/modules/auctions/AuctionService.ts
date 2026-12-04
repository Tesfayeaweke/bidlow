import { Pool } from 'pg';
import Redis from 'ioredis';
import {
  centsToCanonical,
  parseEtbToCents,
  parseSignedDbDecimalToCents,
} from '../../utils/money';
import { maskPhone } from '../../utils/privacy';
import { auctionKeys } from '../../redis/scripts';

export class AuctionError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'AuctionError';
  }
}

interface AuctionRow {
  id: string;
  title: string;
  description: string;
  category: string;
  prize_image_url: string;
  prize_value: string;
  bid_fee: string;
  min_bid: string;
  max_bid: string;
  status: 'active' | 'closing' | 'closed' | 'cancelled';
  starts_at: Date;
  ends_at: Date;
  total_bids: number;
  total_participants: number;
  created_at: Date;
}

interface AuctionResultRow {
  id: string;
  auction_id: string;
  winner_user_id: string | null;
  winner_name: string | null;
  winner_phone: string | null;
  winning_bid: string | null;
  total_revenue: string;
  total_bids: number;
  unique_bids_count: number;
  audit_hash: string;
  determined_at: Date;
}

export class AuctionService {
  constructor(private readonly pool: Pool, private readonly redis: Redis) {}

  async listAuctions() {
    const res = await this.pool.query<AuctionRow>(
      `SELECT id, title, description, category, prize_image_url,
              prize_value::text, bid_fee::text, min_bid::text, max_bid::text,
              status, starts_at, ends_at, total_bids, total_participants, created_at
       FROM auctions
       ORDER BY
         CASE WHEN status = 'active' THEN 0 ELSE 1 END,
         ends_at ASC`
    );

    const resultsRes = await this.pool.query<AuctionResultRow>(
      `SELECT ar.id, ar.auction_id, ar.winner_user_id, u.full_name AS winner_name,
              u.phone_number AS winner_phone, ar.winning_bid::text, ar.total_revenue::text,
              ar.total_bids, ar.unique_bids_count, ar.audit_hash, ar.determined_at
       FROM auction_results ar
       LEFT JOIN users u ON u.id = ar.winner_user_id`
    );
    const resultMap = new Map(resultsRes.rows.map((r) => [r.auction_id, r]));
    const serverTime = new Date().toISOString();

    const items = await Promise.all(
      res.rows.map(async (row) => {
        const counts = await this.readLiveCounts(row);
        const resultRow = row.status === 'closed' ? resultMap.get(row.id) : undefined;
        return this.mapAuction(row, counts.totalBids, counts.totalParticipants, resultRow, serverTime);
      })
    );
    return items;
  }

  async getAuction(auctionId: string) {
    const res = await this.pool.query<AuctionRow>(
      `SELECT id, title, description, category, prize_image_url,
              prize_value::text, bid_fee::text, min_bid::text, max_bid::text,
              status, starts_at, ends_at, total_bids, total_participants, created_at
       FROM auctions WHERE id = $1`,
      [auctionId]
    );
    const row = res.rows[0];
    if (!row) {
      throw new AuctionError('Auction not found', 404, 'AUCTION_NOT_FOUND');
    }

    let resultRow: AuctionResultRow | undefined;
    if (row.status === 'closed') {
      const r = await this.pool.query<AuctionResultRow>(
        `SELECT ar.id, ar.auction_id, ar.winner_user_id, u.full_name AS winner_name,
                u.phone_number AS winner_phone, ar.winning_bid::text, ar.total_revenue::text,
                ar.total_bids, ar.unique_bids_count, ar.audit_hash, ar.determined_at
         FROM auction_results ar
         LEFT JOIN users u ON u.id = ar.winner_user_id
         WHERE ar.auction_id = $1`,
        [auctionId]
      );
      resultRow = r.rows[0];
    }

    const counts = await this.readLiveCounts(row);
    return this.mapAuction(
      row,
      counts.totalBids,
      counts.totalParticipants,
      resultRow,
      new Date().toISOString()
    );
  }

  async createAuction(input: {
    title: string;
    description: string;
    category: string;
    prizeImageUrl: string;
    prizeValue: string | number;
    bidFee: string | number;
    minBid: string | number;
    maxBid: string | number;
    durationMinutes: number;
  }) {
    const prizeValue = centsToCanonical(parseEtbToCents(input.prizeValue));
    const bidFee = centsToCanonical(parseEtbToCents(input.bidFee));
    const minBidCents = parseEtbToCents(input.minBid);
    const maxBidCents = parseEtbToCents(input.maxBid);
    if (minBidCents <= 0n || maxBidCents < minBidCents) {
      throw new AuctionError('Invalid min/max bid range', 400, 'INVALID_BID_RANGE');
    }

    const res = await this.pool.query<AuctionRow>(
      `INSERT INTO auctions (
        title, description, category, prize_image_url,
        prize_value, bid_fee, min_bid, max_bid, status, starts_at, ends_at
      ) VALUES (
        $1, $2, $3, $4,
        $5::numeric(12,2), $6::numeric(12,2), $7::numeric(12,2), $8::numeric(12,2),
        'active', NOW(), NOW() + ($9::int * INTERVAL '1 minute')
      )
      RETURNING id, title, description, category, prize_image_url,
                prize_value::text, bid_fee::text, min_bid::text, max_bid::text,
                status, starts_at, ends_at, total_bids, total_participants, created_at`,
      [
        input.title,
        input.description,
        input.category,
        input.prizeImageUrl,
        prizeValue,
        bidFee,
        centsToCanonical(minBidCents),
        centsToCanonical(maxBidCents),
        input.durationMinutes,
      ]
    );
    return this.mapAuction(res.rows[0], 0, 0, undefined, new Date().toISOString());
  }

  private async readLiveCounts(row: AuctionRow) {
    if (row.status !== 'active') {
      return { totalBids: row.total_bids, totalParticipants: row.total_participants };
    }
    const keys = auctionKeys(row.id);
    const [warmed, rawBids, rawParticipants] = await this.redis.mget(
      keys.warmed,
      keys.totalBids,
      keys.participants
    );
    if (warmed === '1') {
      return {
        totalBids: Number(rawBids ?? row.total_bids),
        totalParticipants: Number(rawParticipants ?? row.total_participants),
      };
    }
    return { totalBids: row.total_bids, totalParticipants: row.total_participants };
  }

  private mapAuction(
    row: AuctionRow,
    totalBids: number,
    totalParticipants: number,
    resultRow: AuctionResultRow | undefined,
    serverTime: string
  ) {
    const result = resultRow
      ? {
          id: resultRow.id,
          auctionId: resultRow.auction_id,
          winnerUserId: resultRow.winner_user_id,
          winnerName: resultRow.winner_name,
          winnerMaskedPhone: resultRow.winner_phone ? maskPhone(resultRow.winner_phone) : null,
          winningBid: resultRow.winning_bid
            ? centsToCanonical(parseEtbToCents(resultRow.winning_bid))
            : null,
          totalRevenue: centsToCanonical(parseSignedDbDecimalToCents(resultRow.total_revenue)),
          totalBids: resultRow.total_bids,
          uniqueBidsCount: resultRow.unique_bids_count,
          auditHash: resultRow.audit_hash,
          determinedAt: resultRow.determined_at.toISOString(),
        }
      : null;

    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      prizeImageUrl: row.prize_image_url,
      prizeValue: centsToCanonical(parseEtbToCents(row.prize_value)),
      bidFee: centsToCanonical(parseEtbToCents(row.bid_fee)),
      minBid: centsToCanonical(parseEtbToCents(row.min_bid)),
      maxBid: centsToCanonical(parseEtbToCents(row.max_bid)),
      status: row.status,
      startsAt: row.starts_at.toISOString(),
      endsAt: row.ends_at.toISOString(),
      serverTime,
      timeExpired: Date.now() >= row.ends_at.getTime(),
      totalBids,
      totalParticipants,
      result,
    };
  }
}
