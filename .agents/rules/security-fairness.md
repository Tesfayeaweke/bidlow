---
trigger: model_decision
description: "Apply whenever implementing user authentication, OTP, PIN hashing, JWT handling, rate limits, Play Integrity / anti-bot defenses, SHA-256 Provably Fair audit logs, or Ethiopian/Play Store legal compliance."
---

# Security, Fairness & Compliance Rules

## 1. Authentication, PINs & Secrets
- **PIN Hashing:** Hash every user PIN using `bcrypt` (cost >= 10) or `Argon2id` with per-user salt. NEVER store plaintext PINs and NEVER include `pinHash` in any API JSON response or log line.
- **OTP Verification:** Production signup/password-reset MUST require SMS OTP verification before activating a phone number. Rate-limit OTP requests per phone and IP.
- **JWT Hygiene:** Load `JWT_SECRET` (minimum 256-bit entropy) and all gateway secrets strictly from environment variables. Hardcoded secrets (like the Stage 1 demo placeholder in `prototype/server.js`) are forbidden in `backend/src/`. Reject missing/expired/invalid tokens with `401`.
- **Fail Closed:** Never bypass signature verification, OTP verification, or auth checks behind permissive dev flags unless strictly gated to local test environments.

## 2. Insider Separation & Fair Play
- **Zero Insider Bidding:** Enforce role checks (`user.role === 'user'`) inside bidding middleware and DB checks so `admin`, `operator`, or staff accounts are strictly blocked from placing bids in any auction.
- **Provably Fair Audit Vault:** On every auction close, construct a canonical ordered list of all accepted bids `(bid_id, masked_phone, bid_amount, placed_at)`, compute its **SHA-256 `audit_hash`**, store it permanently in `auction_results.audit_hash`, and expose a masked public audit endpoint (`0911****11`) so players can independently verify no winning bid was fabricated or edited post-close.
- **Server-Authoritative Clocks:** All close cutoffs and countdown expirations use backend UTC time only; client timestamps are ignored.

## 3. Anti-Bot & Abuse Defense
- **Strict Rate Limiting:** Enforce per-user and per-IP sliding-window limits on bidding (e.g., max 1 bid/second per user per auction) and brute-force lockouts after repeated failed PIN attempts.
- **Client Attestation:** Design Android API auth/bid endpoints to accept and verify Google Play Integrity tokens in production to block automated emulator scripts and tampered APKs.

## 4. Legal & Google Play Real-Money Compliance (Ethiopia)
- **18+ Age Gate:** Onboarding and account registration MUST explicitly require and record `18+` age confirmation.
- **Geo-Fencing:** Support Ethiopia geo-verification and region enforcement to comply with Google Play gambling/prize-game distribution rules and Ethiopian Lottery Service (ELS) scoping.
- **Privacy by Default:** Mask phone numbers (`0911****11`) in all public leaderboards, winner announcements, and audit ledgers. Never leak PII or user bid histories to third parties.
