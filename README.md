# HOWLOW (`bidlow`) — Lowest Unique Bid Auction Platform

HOWLOW is a **Lowest Unique Bid (LUB)** reverse-auction platform built for **Ethiopia (ETB)** and distributed as a standalone **Android (Kotlin + Jetpack Compose)** application backed by a **Node.js + TypeScript**, **PostgreSQL**, and **Redis Lua** engine.

Players top up non-withdrawable ETB game credits via Ethiopian payment rails (Chapa, Telebirr, CBE Birr, M-Pesa, ArifPay, SantimPay), submit secret 2-decimal bids for high-value prizes, receive private `UNIQUE` or `TAKEN` status feedback, and at server-authoritative close the **lowest unique bid** wins with a reproducible SHA-256 Provably Fair audit log.

---

## Repository Structure

| Directory | Purpose | Notes |
|---|---|---|
| `prototype/` | Stage 1 HTML/CSS/JS + Express demo & visual specification | **Read-only reference** per `AGENTS.md` |
| `backend/migrations/` | PostgreSQL DDL (`UUID` PKs, `NUMERIC(12, 2)`, append-only ledger) | Transactional `.up.sql` / `.down.sql` |
| `backend/lua/` | Atomic Redis Lua scripts (`place_bid.lua`, `freeze_and_close.lua`) | Single-threaded uniqueness & close freeze |
| `backend/src/` | Stage 2 API, Auth/OTP, Wallet, Ethiopian Payments, WebSockets, Close Scheduler | Node.js + TypeScript |
| `android/` | Native Android app (Kotlin + Jetpack Compose + Material 3) | Fintech Emerald Clean UI, zero Play Billing |
| `tests/` | Unit, 100-concurrency Redis Lua, PostgreSQL ACID, and compliance tests | `node:test` + `tsx` |
| `.agents/` | Engineering rulebooks (`.agents/rules/`) and role specs (`.agents/agents/`) | Shared AI & contributor governance |
| `.github/` | GitHub Actions CI, Dependabot, `CODEOWNERS`, PR & Issue templates | Automated checks on every PR |

---

## Quick Start

### 1. Start PostgreSQL 16 & Redis 7
```bash
docker compose -f backend/docker-compose.yml up -d
```

### 2. Configure & Run Backend API
```bash
cd backend
cp .env.example .env
npm ci
npm run migrate:up
npm run dev
```

### 3. Run the Full QA Verification Suite
```bash
cd tests
TEST_DATABASE_URL="postgres://howlow:howlow_dev_change_me@127.0.0.1:5432/howlow" \
TEST_REDIS_URL="redis://127.0.0.1:6379/15" \
npm test
```

### 4. Build & Test the Android App
```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```
The debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## Core Engineering Guarantees

See [AGENTS.md](AGENTS.md) and `.agents/rules/` for complete details:
- **Exact Money Precision:** Zero `FLOAT`/`DOUBLE` types—PostgreSQL uses `NUMERIC(12, 2)`, backend logic uses `BigInt` integer santim, and Android uses `BigDecimal` with tabular numerals (`tnum`).
- **Append-Only ACID Ledger:** All `credit_balance` updates run inside `SELECT ... FOR UPDATE` transactions paired with immutable `credit_transactions` rows enforced by a PostgreSQL trigger.
- **Atomic Bidding & Secrecy:** Redis Lua evaluates uniqueness atomically (`count == 1` → `UNIQUE`) without leaking other players' bid amounts while an auction is active.
- **Play Store & Ethiopian Compliance:** Zero Google Play In-App Billing (`com.android.billingclient`), `18+` registration gate, masked phone numbers (`0911****11`), and server-verified Ethiopian payment webhooks.

---

## Automation & CI/CD

Every push and pull request targeting `main` runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml):
1. **Stage 1 Protection & Static Compliance:** Enforces read-only `prototype/`, audits SQL migrations, and blocks Google Play Billing dependencies.
2. **Backend Build, Migrations & QA Suite:** Runs `tsc` typecheck/build, `migrate:up -> down -> up` against PostgreSQL 16, and executes all unit, 100-concurrency Redis Lua, ACID ledger, webhook replay, and security tests.
3. **Android Unit Tests & Debug APK:** Executes `./gradlew testDebugUnitTest assembleDebug` on JDK 17 and uploads the APK artifact.
