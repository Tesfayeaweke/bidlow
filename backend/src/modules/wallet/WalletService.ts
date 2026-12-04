import { Pool, PoolClient } from 'pg';
import { withTransaction } from '../../db/pool';
import {
  centsToCanonical,
  parseEtbToCents,
  parseSignedDbDecimalToCents,
} from '../../utils/money';

export class WalletError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'WalletError';
  }
}

export type CreditTxType = 'topup' | 'bid_fee' | 'refund' | 'bonus';

export interface WalletMutationResult {
  transactionId: string;
  balanceAfter: string;
  alreadyProcessed: boolean;
}

interface LockedUserRow {
  id: string;
  role: string;
  is_active: boolean;
  credit_balance: string;
}

export class WalletService {
  constructor(private readonly pool: Pool) {}

  async getBalance(userId: string): Promise<string> {
    const res = await this.pool.query<{ credit_balance: string }>(
      'SELECT credit_balance::text FROM users WHERE id = $1',
      [userId]
    );
    if (!res.rows[0]) {
      throw new WalletError('User not found', 404, 'USER_NOT_FOUND');
    }
    return centsToCanonical(parseSignedDbDecimalToCents(res.rows[0].credit_balance));
  }

  /**
   * Atomically debits bid_fee inside a row-locked PostgreSQL transaction and records
   * an immutable append-only credit_transactions row.
   */
  async debitBidFee(params: {
    userId: string;
    auctionId: string;
    bidAmountCanonical: string;
    feeCanonical: string;
    idempotencyKey: string;
    reference: string;
  }): Promise<WalletMutationResult> {
    const feeCents = parseEtbToCents(params.feeCanonical);
    if (feeCents <= 0n) {
      throw new WalletError('Bid fee must be positive', 400, 'INVALID_FEE');
    }

    return withTransaction(this.pool, async (client) => {
      const existing = await this.findByIdempotency(client, params.idempotencyKey);
      if (existing) {
        return {
          transactionId: existing.id,
          balanceAfter: centsToCanonical(parseSignedDbDecimalToCents(existing.balance_after)),
          alreadyProcessed: true,
        };
      }

      const user = await this.lockUser(client, params.userId);
      if (user.role !== 'user') {
        throw new WalletError(
          'Staff and admin accounts are prohibited from placing bids',
          403,
          'INSIDER_BID_FORBIDDEN'
        );
      }
      if (!user.is_active) {
        throw new WalletError('User account is inactive', 403, 'ACCOUNT_INACTIVE');
      }

      // Fast pre-check against persisted self-bids so we avoid unnecessary Lua churn
      const dupCheck = await client.query(
        'SELECT 1 FROM bids WHERE auction_id = $1 AND user_id = $2 AND bid_amount = $3::numeric(12,2)',
        [params.auctionId, params.userId, params.bidAmountCanonical]
      );
      if (dupCheck.rowCount && dupCheck.rowCount > 0) {
        throw new WalletError(
          `You already bid ${params.bidAmountCanonical} ETB on this auction`,
          409,
          'DUPLICATE_BY_SELF'
        );
      }

      const currentCents = parseSignedDbDecimalToCents(user.credit_balance);
      if (currentCents < feeCents) {
        throw new WalletError(
          `Insufficient credits. Required ${centsToCanonical(feeCents)} ETB, available ${centsToCanonical(currentCents)} ETB`,
          400,
          'INSUFFICIENT_CREDITS'
        );
      }

      const nextCents = currentCents - feeCents;
      const nextBalanceStr = centsToCanonical(nextCents);
      const txAmountStr = centsToCanonical(-feeCents);

      await client.query('UPDATE users SET credit_balance = $2::numeric(12,2) WHERE id = $1', [
        params.userId,
        nextBalanceStr,
      ]);

      const txRes = await client.query<{ id: string }>(
        `INSERT INTO credit_transactions (
          user_id, auction_id, amount, balance_after, type, status, idempotency_key, reference
        ) VALUES ($1, $2, $3::numeric(12,2), $4::numeric(12,2), 'bid_fee', 'completed', $5, $6)
        RETURNING id`,
        [
          params.userId,
          params.auctionId,
          txAmountStr,
          nextBalanceStr,
          params.idempotencyKey,
          params.reference,
        ]
      );

      return {
        transactionId: txRes.rows[0].id,
        balanceAfter: nextBalanceStr,
        alreadyProcessed: false,
      };
    });
  }

  /**
   * Atomically credits a user's wallet (topup, refund, or bonus) inside a SELECT ... FOR UPDATE
   * transaction with idempotency protection on both idempotency_key and gateway_tx_id.
   */
  async creditWallet(params: {
    userId: string;
    amountCanonical: string;
    type: 'topup' | 'refund' | 'bonus';
    idempotencyKey: string;
    auctionId?: string | null;
    gatewayTxId?: string | null;
    provider?: string | null;
    reference?: string | null;
  }): Promise<WalletMutationResult> {
    const amountCents = parseEtbToCents(params.amountCanonical);
    if (amountCents <= 0n) {
      throw new WalletError('Credit amount must be positive', 400, 'INVALID_AMOUNT');
    }

    return withTransaction(this.pool, async (client) => {
      const existingByIdem = await this.findByIdempotency(client, params.idempotencyKey);
      if (existingByIdem) {
        return {
          transactionId: existingByIdem.id,
          balanceAfter: centsToCanonical(parseSignedDbDecimalToCents(existingByIdem.balance_after)),
          alreadyProcessed: true,
        };
      }

      if (params.gatewayTxId) {
        const existingByGw = await client.query<{ id: string; balance_after: string }>(
          'SELECT id, balance_after::text FROM credit_transactions WHERE gateway_tx_id = $1',
          [params.gatewayTxId]
        );
        if (existingByGw.rows[0]) {
          return {
            transactionId: existingByGw.rows[0].id,
            balanceAfter: centsToCanonical(
              parseSignedDbDecimalToCents(existingByGw.rows[0].balance_after)
            ),
            alreadyProcessed: true,
          };
        }
      }

      const user = await this.lockUser(client, params.userId);
      const currentCents = parseSignedDbDecimalToCents(user.credit_balance);
      const nextCents = currentCents + amountCents;
      const nextBalanceStr = centsToCanonical(nextCents);
      const creditAmountStr = centsToCanonical(amountCents);

      await client.query('UPDATE users SET credit_balance = $2::numeric(12,2) WHERE id = $1', [
        params.userId,
        nextBalanceStr,
      ]);

      const txRes = await client.query<{ id: string }>(
        `INSERT INTO credit_transactions (
          user_id, auction_id, amount, balance_after, type, status, idempotency_key, gateway_tx_id, provider, reference
        ) VALUES ($1, $2, $3::numeric(12,2), $4::numeric(12,2), $5, 'completed', $6, $7, $8, $9)
        RETURNING id`,
        [
          params.userId,
          params.auctionId ?? null,
          creditAmountStr,
          nextBalanceStr,
          params.type,
          params.idempotencyKey,
          params.gatewayTxId ?? null,
          params.provider ?? null,
          params.reference ?? null,
        ]
      );

      return {
        transactionId: txRes.rows[0].id,
        balanceAfter: nextBalanceStr,
        alreadyProcessed: false,
      };
    });
  }

  async listTransactions(
    userId: string,
    opts: { search?: string; filter?: 'all' | 'UNIQUE' | 'TAKEN' | 'TOPUP' | 'REFUND' } = {}
  ) {
    const res = await this.pool.query<{
      id: string;
      auction_id: string | null;
      amount: string;
      balance_after: string;
      type: CreditTxType;
      status: string;
      provider: string | null;
      reference: string | null;
      created_at: Date;
      auction_title: string | null;
      prize_image_url: string | null;
      bid_amount: string | null;
      is_unique: boolean | null;
    }>(
      `SELECT
        ct.id,
        ct.auction_id,
        ct.amount::text,
        ct.balance_after::text,
        ct.type,
        ct.status,
        ct.provider,
        ct.reference,
        ct.created_at,
        a.title AS auction_title,
        a.prize_image_url,
        b.bid_amount::text AS bid_amount,
        b.is_unique
       FROM credit_transactions ct
       LEFT JOIN auctions a ON a.id = ct.auction_id
       LEFT JOIN bids b ON ct.type = 'bid_fee' AND ct.idempotency_key = ('bid:' || b.id::text)
       WHERE ct.user_id = $1
       ORDER BY ct.created_at DESC
       LIMIT 200`,
      [userId]
    );

    const search = (opts.search || '').trim().toLowerCase();
    const filter = opts.filter || 'all';

    return res.rows
      .map((row) => {
        const bidStatus =
          row.type === 'bid_fee'
            ? row.is_unique === false
              ? 'TAKEN'
              : 'UNIQUE'
            : null;
        return {
          id: row.id,
          auctionId: row.auction_id,
          amount: centsToCanonical(parseSignedDbDecimalToCents(row.amount)),
          balanceAfter: centsToCanonical(parseSignedDbDecimalToCents(row.balance_after)),
          type: row.type,
          status: row.status,
          provider: row.provider,
          reference: row.reference,
          auctionTitle: row.auction_title,
          prizeImageUrl: row.prize_image_url,
          bidAmount: row.bid_amount
            ? centsToCanonical(parseEtbToCents(row.bid_amount))
            : null,
          bidStatus,
          createdAt: row.created_at.toISOString(),
        };
      })
      .filter((item) => {
        if (filter === 'TOPUP') return item.type === 'topup' || item.type === 'bonus';
        if (filter === 'REFUND') return item.type === 'refund';
        if (filter === 'UNIQUE') return item.type === 'bid_fee' && item.bidStatus === 'UNIQUE';
        if (filter === 'TAKEN') return item.type === 'bid_fee' && item.bidStatus === 'TAKEN';
        return true;
      })
      .filter((item) => {
        if (!search) return true;
        const haystack = [
          item.auctionTitle ?? '',
          item.provider ?? '',
          item.reference ?? '',
          item.bidAmount ?? '',
          item.type,
          item.bidStatus ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(search);
      });
  }

  private async lockUser(client: PoolClient, userId: string): Promise<LockedUserRow> {
    const res = await client.query<LockedUserRow>(
      'SELECT id, role, is_active, credit_balance::text FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    const user = res.rows[0];
    if (!user) {
      throw new WalletError('User not found', 404, 'USER_NOT_FOUND');
    }
    return user;
  }

  private async findByIdempotency(client: PoolClient, key: string) {
    const res = await client.query<{ id: string; balance_after: string }>(
      'SELECT id, balance_after::text FROM credit_transactions WHERE idempotency_key = $1',
      [key]
    );
    return res.rows[0] ?? null;
  }
}
