---
trigger: model_decision
description: "Apply whenever designing, implementing, or auditing live bidding logic, Redis key schemas, Lua scripts in backend/lua/, WebSocket status updates, or auction winner resolution."
---

# Redis Bidding Engine & Winner Determination Rules

## 1. Per-Auction Redis Key Contract
Every active auction uses isolated keys partitioned by `auctionId` (UUID):
- `auction:{auctionId}:frozen` — String `"1"` (or timestamp marker). When present, ALL new bids MUST be rejected immediately.
- `auction:{auctionId}:bids` — Hash mapping canonical 2-decimal bid strings (e.g., `"3.17"`, `"0.50"`) to integer bid counts (`"1"`, `"2"`, etc.).
- `auction:{auctionId}:user:{userId}` — Set of canonical 2-decimal bid strings placed by that user in this auction.
- `auction:{auctionId}:participants` — Integer counter tracking unique participating users.
- `auction:{auctionId}:total_bids` — Integer counter tracking total accepted bids.

## 2. Atomic Bid Placement Rules (`backend/lua/`)
All live uniqueness evaluation MUST run in a **single atomic Redis Lua script** (`EVALSHA` / `EVAL`):
1. **Normalize bid string first:** Convert incoming exact decimal amounts to strict 2-decimal strings (`"3.17"`, never `"3.170"` or float approximations) before calling Lua. Validate bounds (`min_bid <= amount <= max_bid`) and ensure `bid_fee > 0`.
2. **Step 1 — Check Freeze:** If `GET auction:{id}:frozen` exists (or server time >= `endsAt`), return `{-1, "AUCTION_CLOSED"}`.
3. **Step 2 — Prevent Self-Duplicate:** Run `SISMEMBER` on `auction:{id}:user:{userId}`. If `1`, return `{-2, "DUPLICATE_BY_SELF"}` so a player cannot accidentally cancel out their own unique bid.
4. **Step 3 — Atomic Increment:** Run `HINCRBY` by `1` on `auction:{id}:bids` for the bid amount.
5. **Step 4 — Track User & Counters:** `SADD` the bid string to `auction:{id}:user:{userId}`, increment `total_bids`, and if `SCARD == 1` for that user, `INCR` `auction:{id}:participants`.
6. **Return exact count:** `count == 1` means `UNIQUE`; `count > 1` means `TAKEN`. Because Lua executes single-threaded in Redis, 100 concurrent requests on `"3.17"` MUST return `1` (`UNIQUE`) to exactly one caller and `2..100` (`TAKEN`) to the remaining 99.

## 3. Balance Deduction & Failure Compensation
- Verify/deduct `bid_fee` from the user's PostgreSQL `credit_balance` (via locked transaction) OR atomically reserve it; if Redis returns `AUCTION_CLOSED` or `DUPLICATE_BY_SELF`, compensate/refund immediately or perform DB deduction inside a safe saga so users are never charged for rejected bids.
- Emit accepted bid events asynchronously to PostgreSQL persistence + audit log writers without blocking the hot Redis response path.

## 4. Auction Freeze & Lowest Unique Bid Algorithm
Matches `prototype/server.js` (`/api/auctions/:id/close`) deterministically:
1. **Freeze First:** Set `auction:{id}:frozen` atomically before reading final counts so late bids cannot race the snapshot.
2. **Read & Filter:** Read `HGETALL auction:{id}:bids` and keep ONLY entries where integer `count == 1`.
3. **Sort Ascending:** Sort surviving unique amounts from lowest to highest using exact integer-cent (or `BigDecimal`) comparison—never floating-point drift.
4. **Resolve Winner:**
   - If zero entries remain: `winner_user_id = NULL`, `winning_bid = NULL`.
   - Otherwise: pick index `0` (lowest unique amount) and resolve its owner from PostgreSQL `bids` / user sets.
5. **Persist Immutable Result:** Write `auction_results` with `audit_hash` in PostgreSQL inside a transaction marking `auctions.status = 'closed'`.

## 5. Strict Bid Secrecy While Active
- Never broadcast other users' bid amounts, the current winning bid, or a frequency histogram via REST or WebSocket while `status = 'active'`.
- Real-time notifications may only report private status (`"Your bid 3.17 ETB is now TAKEN"`) to the affected bidder and aggregate `totalBids` / `totalParticipants` to all watchers.
