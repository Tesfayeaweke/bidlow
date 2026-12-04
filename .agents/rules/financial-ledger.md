---
trigger: model_decision
description: "Apply whenever designing, modifying, or auditing PostgreSQL schemas, SQL migrations, wallet balances, credit_transactions, or ETB money math in backend/migrations/, backend/src/, or tests/."
---

# Financial Ledger & PostgreSQL Rules

## 1. Core 5-Table Schema
Every Stage 2 migration in `backend/migrations/` MUST cleanly model the five core entities derived from `prototype/server.js` and the architecture spec:
1. `users` (`id`, `phone_number`, `full_name`, `role`, `kyc_level`, `pin_hash`, `credit_balance`, `referral_code`, `is_active`, `created_at`)
2. `auctions` (`id`, `title`, `description`, `prize_image_url`, `prize_value`, `bid_fee`, `min_bid`, `max_bid`, `status`, `starts_at`, `ends_at`, `total_bids`, `total_participants`, `created_at`)
3. `bids` (`id`, `auction_id`, `user_id`, `bid_amount`, `fee_paid`, `is_unique`, `placed_at`)
4. `auction_results` (`id`, `auction_id`, `winner_user_id`, `winning_bid`, `total_revenue`, `total_bids`, `unique_bids_count`, `audit_hash`, `determined_at`)
5. `credit_transactions` (`id`, `user_id`, `auction_id`, `amount`, `balance_after`, `type`, `status`, `idempotency_key`, `gateway_tx_id`, `reference`, `created_at`)

## 2. Primary Keys & Money Precision
- **UUIDs Only:** Every table MUST use `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`. Never use `SERIAL`, `BIGSERIAL`, or sequential integers for primary keys.
- **Exact DECIMAL Math:** Every ETB monetary or bid column (`credit_balance`, `prize_value`, `bid_fee`, `min_bid`, `max_bid`, `bid_amount`, `fee_paid`, `winning_bid`, `total_revenue`, `amount`, `balance_after`) MUST use `DECIMAL(12, 2)` (or `NUMERIC(12, 2)`). `REAL`, `FLOAT`, and `DOUBLE PRECISION` are strictly forbidden.
- **Timestamps:** Store all timestamps as `TIMESTAMPTZ NOT NULL DEFAULT NOW()` in UTC.

## 3. Ledger Integrity & Concurrency Constraints
- **No Negative Balances:** Enforce `CHECK (credit_balance >= 0)` at the PostgreSQL column level on `users`.
- **Valid Ranges & Fees:** Enforce `CHECK (bid_fee > 0)`, `CHECK (min_bid > 0 AND max_bid >= min_bid)`, `CHECK (fee_paid > 0)`, and `CHECK (bid_amount > 0)`.
- **No Duplicate Self-Bids:** Enforce a unique constraint `UNIQUE (auction_id, user_id, bid_amount)` on `bids` so database constraints match the game rule that a player cannot submit the exact same amount twice on one auction.
- **One Result Per Auction:** Enforce `auction_id UUID NOT NULL UNIQUE` on `auction_results`. Both `winner_user_id` and `winning_bid` MUST be nullable (`NULL` when zero unique bids exist at auction close).
- **Non-Cascading Financial History:** Foreign keys on `bids`, `auction_results`, and `credit_transactions` MUST use `ON DELETE RESTRICT`—financial and audit records are immutable and must never be cascade-deleted.
- **Row-Level Balance Locking:** Any service code deducting or crediting `users.credit_balance` MUST wrap the update inside an explicit DB transaction using `SELECT credit_balance FROM users WHERE id = $1 FOR UPDATE` and insert an append-only row into `credit_transactions` in the same transaction.
- **Idempotency Keys:** `credit_transactions` MUST enforce unique indexes on non-null `idempotency_key` and `gateway_tx_id` so retries cannot double-credit or double-debit.
- **Transactional Migrations:** Wrap schema changes cleanly in up/down migrations with explicit indexes on hot query paths (`bids(auction_id, bid_amount)`, `credit_transactions(user_id, created_at DESC)`, `auctions(status, ends_at)`).
