BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users table (players, operators, admins)
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_number VARCHAR(20) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'operator', 'admin')),
    kyc_level SMALLINT NOT NULL DEFAULT 1 CHECK (kyc_level >= 0),
    pin_hash TEXT NOT NULL,
    credit_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (credit_balance >= 0),
    referral_code VARCHAR(24) UNIQUE,
    age_verified_18_plus BOOLEAN NOT NULL DEFAULT FALSE,
    country_code CHAR(2) NOT NULL DEFAULT 'ET',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_pin_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_pin_attempts >= 0),
    locked_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Auctions table
CREATE TABLE auctions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(32) NOT NULL DEFAULT 'General',
    prize_image_url TEXT NOT NULL,
    prize_value NUMERIC(12, 2) NOT NULL CHECK (prize_value > 0),
    bid_fee NUMERIC(12, 2) NOT NULL CHECK (bid_fee > 0),
    min_bid NUMERIC(12, 2) NOT NULL CHECK (min_bid > 0),
    max_bid NUMERIC(12, 2) NOT NULL CHECK (max_bid >= min_bid),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closing', 'closed', 'cancelled')),
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ NOT NULL,
    total_bids INTEGER NOT NULL DEFAULT 0 CHECK (total_bids >= 0),
    total_participants INTEGER NOT NULL DEFAULT 0 CHECK (total_participants >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Bids table (secret bids, no duplicate self-bids per auction)
CREATE TABLE bids (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    bid_amount NUMERIC(12, 2) NOT NULL CHECK (bid_amount > 0),
    fee_paid NUMERIC(12, 2) NOT NULL CHECK (fee_paid > 0),
    is_unique BOOLEAN NOT NULL DEFAULT TRUE,
    placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bids_auction_user_amount UNIQUE (auction_id, user_id, bid_amount)
);

-- 4. Auction results table (one immutable result per closed auction)
CREATE TABLE auction_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id UUID NOT NULL UNIQUE REFERENCES auctions(id) ON DELETE RESTRICT,
    winner_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
    winning_bid NUMERIC(12, 2) CHECK (winning_bid IS NULL OR winning_bid > 0),
    total_revenue NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (total_revenue >= 0),
    total_bids INTEGER NOT NULL DEFAULT 0 CHECK (total_bids >= 0),
    unique_bids_count INTEGER NOT NULL DEFAULT 0 CHECK (unique_bids_count >= 0),
    audit_hash CHAR(64) NOT NULL,
    determined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Immutable append-only credit transactions ledger
CREATE TABLE credit_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    auction_id UUID REFERENCES auctions(id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount <> 0),
    balance_after NUMERIC(12, 2) NOT NULL CHECK (balance_after >= 0),
    type VARCHAR(24) NOT NULL CHECK (type IN ('topup', 'bid_fee', 'refund', 'bonus')),
    status VARCHAR(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed', 'reversed')),
    idempotency_key VARCHAR(160),
    gateway_tx_id VARCHAR(160),
    provider VARCHAR(32),
    reference TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Supporting payment intents for async Ethiopian payment checkout lifecycle
--    Keeps credit_transactions strictly append-only (written only when funds settle).
CREATE TABLE payment_intents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    provider VARCHAR(32) NOT NULL CHECK (provider IN ('chapa', 'telebirr', 'arifpay', 'santimpay', 'cbebirr', 'mpesa')),
    payment_method VARCHAR(32) NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    currency CHAR(3) NOT NULL DEFAULT 'ETB' CHECK (currency = 'ETB'),
    tx_ref VARCHAR(160) NOT NULL UNIQUE,
    gateway_tx_id VARCHAR(160),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'expired')),
    checkout_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- Enforce strict append-only immutability on credit_transactions at DB level
CREATE OR REPLACE FUNCTION prevent_credit_tx_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'credit_transactions is an immutable append-only ledger';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_credit_transactions_immutable
    BEFORE UPDATE OR DELETE ON credit_transactions
    FOR EACH ROW
    EXECUTE FUNCTION prevent_credit_tx_mutation();

-- Idempotency and hot-path indexes
CREATE UNIQUE INDEX uq_credit_tx_idempotency_key
    ON credit_transactions (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX uq_credit_tx_gateway_tx_id
    ON credit_transactions (gateway_tx_id)
    WHERE gateway_tx_id IS NOT NULL;

CREATE INDEX idx_bids_auction_amount
    ON bids (auction_id, bid_amount);

CREATE INDEX idx_bids_user_auction
    ON bids (user_id, auction_id, placed_at DESC);

CREATE INDEX idx_credit_tx_user_created
    ON credit_transactions (user_id, created_at DESC);

CREATE INDEX idx_auctions_status_ends
    ON auctions (status, ends_at);

CREATE INDEX idx_payment_intents_user_created
    ON payment_intents (user_id, created_at DESC);

COMMIT;
