---
trigger: model_decision
description: "Apply whenever building wallet top-ups, Ethiopian payment gateway integrations (Chapa, ArifPay, SantimPay, Telebirr, CBE Birr, M-Pesa), payment webhooks, refunds, or Play Store billing compliance."
---

# Ethiopia Payments & Play Store Monetization Rules

## 1. No Google Play In-App Billing
- **Strict Prohibition:** NEVER include `com.android.billingclient` or Google Play In-App Purchases for buying bid credits or submitting bids. Google Play prohibits Play Billing for real-money / prize-auction mechanics.
- The Android app MUST remain free to download on Google Play and direct users to local licensed Ethiopian payment rails for game credit top-ups.

## 2. Multi-Gateway Ethiopian Payment Architecture
- Do NOT hardcode the app to Telebirr alone.
- Route external top-ups through an Ethiopian payment aggregator abstraction (`Chapa`, `ArifPay`, `SantimPay`) alongside direct **Telebirr**, **CBE Birr**, and **M-Pesa** wallet support so users across every Ethiopian bank/wallet can participate.
- Design a clean gateway interface (`PaymentGatewayAdapter`) in `backend/src/` so adding or failing over between Chapa, ArifPay, and Telebirr requires zero changes to core wallet or bidding logic.

## 3. Two-Step Non-Withdrawable Credit Wallet
- External ETB payments load **non-withdrawable in-app game credits** (`users.credit_balance`), stored at `1 ETB = 1 Credit` (`NUMERIC(12, 2)`).
- Bids deduct `bid_fee` instantaneously from internal credits; never initiate an external Telebirr/USSD prompt per bid.
- Do not build P2P cash transfers or cash-out withdrawals in the wallet service (prevents operating as an unlicensed e-money issuer under National Bank of Ethiopia rules).

## 4. Webhook Verification, Double-Check & Idempotency
- **Cryptographic Verification:** Every incoming webhook (`POST /api/v1/webhooks/:provider`) MUST verify the provider's HMAC/RSA webhook signature header using the raw request body and reject invalid signatures with `401/403`.
- **Never Trust Client Callbacks:** Client redirect URLs or "payment success" screens in Android are advisory only. ONLY credit a user's wallet after a verified server-to-server webhook AND a server-side verify API call to the gateway confirming status = success and exact `amount` + `currency = ETB`.
- **Idempotent Crediting:** Store `gateway_tx_id` (unique) and internal `idempotency_key` in `credit_transactions`. If a gateway retries the same webhook 5 times, only the first verified call may credit `users.credit_balance`; duplicates MUST return `200 OK` without mutating balances.

## 5. Refunds & Reconciliation
- If an auction is cancelled before close, credit back each participant's paid `fee_paid` via `credit_transactions` (`type = 'refund'`) using deterministic per-bid idempotency keys (`refund:<auctionId>:<bidId>`).
- Keep full external gateway references on every `topup` row for daily Telebirr/Chapa settlement reconciliation.
