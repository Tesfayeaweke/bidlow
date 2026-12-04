BEGIN;

DROP TRIGGER IF EXISTS trg_credit_transactions_immutable ON credit_transactions;
DROP FUNCTION IF EXISTS prevent_credit_tx_mutation();

DROP TABLE IF EXISTS payment_intents;
DROP TABLE IF EXISTS credit_transactions;
DROP TABLE IF EXISTS auction_results;
DROP TABLE IF EXISTS bids;
DROP TABLE IF EXISTS auctions;
DROP TABLE IF EXISTS users;

COMMIT;
