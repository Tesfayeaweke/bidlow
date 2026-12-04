# HOWLOW — Engineering Constitution (`AGENTS.md`)

HOWLOW is a **Lowest Unique Bid (LUB)** reverse-auction mobile platform built for **Ethiopia (ETB)** and distributed as a standalone **Android app on the Google Play Store**. Users load non-withdrawable ETB credits into an in-app wallet, submit secret decimal bids for high-value prizes (smartphones, laptops, Bajaj RE vehicles), receive private `UNIQUE` or `TAKEN` feedback, and at timer close the **lowest unique bid** wins.

Every agent, subagent, and contributor working in this repository MUST uphold the invariants below without exception.

---

## 1. Stage Transition Rule (`prototype/` Is Read-Only)

- `prototype/` contains the **Stage 1 interactive prototype** (`prototype/server.js`, `prototype/public/index.html`, bundled fonts in `prototype/public/fonts/`, and studio prize images in `prototype/public/images/`).
- **STRICT INVARIANT:** Treat `prototype/` as a **read-only reference specification** during all Stage 2 backend and Android work. Do NOT edit, refactor, or delete files inside `prototype/` unless the user explicitly requests changes to the Stage 1 demo.

---

## 2. Workspace Ownership Map

| Directory | Purpose | Status / Owner |
|---|---|---|
| `prototype/` | Stage 1 HTML/CSS/JS + Express demo & local preview server | Read-only reference |
| `backend/migrations/` | Stage 2 PostgreSQL DDL & schema migrations | `@backend-ledger-dev` |
| `backend/lua/` | Atomic Redis Lua scripts for live bidding & auction freeze | `@bidding-engine-dev` |
| `backend/src/` | Stage 2 API services, WebSockets, wallet, webhooks, auth | `@backend-ledger-dev` & `@bidding-engine-dev` |
| `android/` | Stage 2 native Android app (Kotlin + Jetpack Compose) | `@android-ui-dev` |
| `tests/` | Concurrency, ACID ledger, webhook, and fairness test suites | `@qa-verifier` |
| `.agents/rules/` | Domain-specific rulebooks loaded on demand (`model_decision`) | Shared governance |
| `.agents/agents/` | Custom subagent role definitions | Antigravity orchestration |

---

## 3. Global Non-Negotiable Invariants

1. **Exact `DECIMAL` Money Math Only:** NEVER use `FLOAT`, `DOUBLE`, or binary floating-point types for currency balances, prize values, bid fees, or bid amounts in databases, APIs, or mobile models. Always use `NUMERIC(12, 2)` / `DECIMAL(12, 2)` in PostgreSQL, canonical 2-decimal strings (or integer cents / fixed-point `BigDecimal`) in application code, and exact decimal handling in UI formatting.
2. **UUID Primary Keys Everywhere:** Every persistent table (`users`, `auctions`, `bids`, `auction_results`, `credit_transactions`) MUST use random `UUID` primary keys (`gen_random_uuid()` / UUID v4). Never expose sequential integer IDs (`1, 2, 3`).
3. **Immutable Append-Only Financial Ledger:** Never update a user's `credit_balance` without writing a corresponding row in `credit_transactions` inside the same database `SERIALIZABLE` or row-locked (`SELECT ... FOR UPDATE`) ACID transaction. Never allow `credit_balance < 0`.
4. **In-App Non-Withdrawable Credits Model:** Users top up ETB once via Ethiopian payment gateways to obtain non-withdrawable game credits, then bid instantaneously from their credit wallet without triggering an external wallet prompt per bid.
5. **Atomic Redis Lua Bidding:** Uniqueness checks (`count == 1` → `UNIQUE`, `count > 1` → `TAKEN`) MUST execute atomically inside Redis Lua scripts (`backend/lua/`). Never use non-atomic read-then-write checks in application memory.
6. **Server-Authoritative Time & Winner Math:** Auction timers, close-time freezes, and Lowest Unique Bid winner resolution (`group by 2-decimal bid → keep count == 1 → sort ascending → pick lowest`) MUST execute strictly server-side. Client countdowns are display-only.
7. **Zero Cross-User Bid Leakage:** While an auction is `active`, users ONLY see whether *their own* bids are `UNIQUE` or `TAKEN`, plus aggregate `totalBids` and `totalParticipants`. Never leak other users' bid amounts or distributions before close.
8. **No Google Play In-App Billing:** Never integrate Google Play Billing for credits or bid fees (prohibited for real-money/prize gaming). Top-ups MUST route through licensed Ethiopian payment aggregators/wallets (Chapa, ArifPay, SantimPay, Telebirr, CBE Birr, M-Pesa).
9. **Security, Privacy & Insider Isolation:** Hash all PINs with `bcrypt` or `Argon2id` (never store or return plaintext PINs or hashes). Load secrets (`JWT_SECRET`, gateway keys) from environment variables only. Mask phone numbers (`0911****11`) in public logs and auction results. Admin/staff accounts MUST be barred from placing bids.

---

## 4. Rule & Role Activation Protocol

Before editing or reviewing domain files, read and enforce the corresponding rulebook in `.agents/rules/`:

- **Database, migrations, wallet & ledger:** `.agents/rules/financial-ledger.md`
- **Live bidding, Redis Lua, WebSockets & close algorithm:** `.agents/rules/redis-bidding-engine.md`
- **Top-ups, Ethiopian gateways & webhook verification:** `.agents/rules/payments-ethiopia.md`
- **Android Kotlin/Compose screens, theme, fonts & assets:** `.agents/rules/android-fintech-ui.md`
- **Auth, PIN/JWT, rate limiting, SHA-256 audit vault & 18+ compliance:** `.agents/rules/security-fairness.md`

Every non-trivial change MUST include verification (unit, integration, concurrency, or visual verification) under `tests/` or Android checks before reporting completion.
