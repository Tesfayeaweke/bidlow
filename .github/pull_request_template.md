## Summary
<!-- Describe what this PR changes and why -->

## Affected Areas
- [ ] `backend/migrations/` (PostgreSQL schema / migrations)
- [ ] `backend/lua/` (Redis Lua scripts)
- [ ] `backend/src/` (API, ledger, Ethiopian payments, WebSockets)
- [ ] `android/` (Kotlin + Jetpack Compose UI)
- [ ] `tests/` (Unit, concurrency, ACID, security tests)
- [ ] `.github/` or docs

## Engineering & Compliance Checklist (`AGENTS.md`)
- [ ] `prototype/` remains untouched (read-only Stage 1 reference).
- [ ] All money/bid math uses `NUMERIC(12, 2)`, `BigInt` integer cents, or `BigDecimal` (zero `FLOAT`/`DOUBLE`).
- [ ] All balance updates use `SELECT ... FOR UPDATE` + append-only `credit_transactions`.
- [ ] Zero cross-user bid amount leakage while auctions are active.
- [ ] No `com.android.billingclient` / Google Play In-App Billing added to `android/`.
- [ ] No secrets committed (`JWT_SECRET`, gateway keys loaded from env only).

## Verification
- [ ] `cd backend && npm run typecheck && npm run build`
- [ ] `cd tests && npm test`
- [ ] `cd android && ./gradlew testDebugUnitTest assembleDebug`
