# Contributing to HOWLOW (`bidlow`)

Thank you for contributing! Before opening a pull request, please read [AGENTS.md](AGENTS.md) and the relevant rulebooks under `.agents/rules/`.

## Branching & Commit Workflow

This repository uses **trunk-based development**:
- `main` is always deployable and protected by CI.
- Branch directly from `main` using descriptive names:
  - `feat/<short-topic>` (e.g., `feat/chapa-live-adapter`)
  - `fix/<short-topic>` (e.g., `fix/bid-writer-redrain`)
  - `chore/<short-topic>` (e.g., `chore/ci-cache-tuning`)
- Use [Conventional Commits](https://www.conventionalcommits.org/):
  - `feat(payments): add live Telebirr signature verifier`
  - `fix(bidding): drain stream before auction freeze`
  - `test(ledger): add concurrent debit race assertions`
  - `ci: cache Gradle dependencies in workflow`

## Mandatory Pre-PR Checks

1. Do **not** modify files in `prototype/` unless the PR intentionally updates Stage 1 and carries the `allow-prototype-change` label.
2. Ensure backend compiles and passes all tests:
   ```bash
   cd backend && npm run typecheck && npm run build
   cd ../tests && npm test
   ```
3. Ensure Android compiles and passes unit tests:
   ```bash
   cd android && ./gradlew testDebugUnitTest assembleDebug
   ```
4. Never commit `.env` files, private keys, or release keystores.
