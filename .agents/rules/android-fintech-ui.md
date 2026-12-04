---
trigger: model_decision
description: "Apply whenever building, styling, or updating Android screens, Jetpack Compose UI components, Material themes, typography, images, or navigation under android/."
---

# Android Fintech UI & Visual Parity Rules

## 1. Visual Parity With Stage 1 Prototype (`prototype/public/index.html`)
Every screen in `android/` MUST preserve the **Fintech Emerald Clean** visual system built and verified in `prototype/public/index.html`:
- **Color Tokens:**
  - Mint backdrop / highlight frame: `#A7D7B8`
  - Screen canvas background: `#F6F7F9`
  - Elevated card surface: `#FFFFFF` (22dp corner radius, soft subtle shadow, never heavy dark borders)
  - Primary Emerald action / brand: `#43A047` (pressed `#388E3C`)
  - Soft Emerald pill / positive badge fill: `#E8F5E9` with `#2E7D32` text
  - Debit / alert red: `#EF4444` (`#FEE2E2` soft background, `#DC2626` text)
  - Primary ink: `#111827`, Muted secondary: `#6B7280`, Subtle tertiary: `#9CA3AF`

## 2. Exact 4-Tab Navigation & Screen Architecture
Use a floating bottom navigation dock with the exact 4 tabs (`Home`, `Transactions`, `Auctions`, `Profile`):
1. **Home:** Total Balance card (with hide/show eye toggle and emerald trend sparkline), horizontal category filter pills, proportional donut chart summarizing prize categories, and clean prize cards with square product thumbnails.
2. **Transactions:** Solid white header surface (`#FFFFFF`, back arrow, centered title, rounded search bar, filter toggle) sitting cleanly above the `#F6F7F9` scrollable card list. **All top-up credits appear in Emerald (`+... ETB`); ALL bid fee debits MUST appear in Red (`-... ETB`).**
3. **Auctions:** Full-width product banner container (`#F4F6F8`, floating time-left badge), clean stats row (`Prize Value`, `Bid Fee`, `Bids`), and direct `Place Secret Bid` (active) or `Reveal Winner` (closed) buttons triggering smooth **bottom-sheet modals**.
4. **Profile:** User avatar, phone number, current ETB balance, 18+ verification / Provably Fair status badges, language switcher (`English` / `Amharic`), and logout.

## 3. Typography & Ethiopic Readiness
- **Display / Headings:** Bundle and apply `Plus Jakarta Sans` (weight 600–800, tight `-0.02em` letter spacing).
- **Body & Numbers:** Bundle and apply `Inter` with mandatory tabular figures (`fontFeatureSettings = "tnum"`) on ALL ETB balances, transaction rows, bid amounts, and ticking countdown timers so digits never jitter horizontally.
- **Amharic Support:** Configure `Noto Sans Ethiopic` fallback with comfortable `lineHeight` (1.45×–1.6×) for Amharic labels (`፩`, Ethiopic script) without vertical clipping.

## 4. Real Product Imagery & Low-Bandwidth Polish
- Use crisp studio product photos (matching `prototype/public/images/galaxy-s24.jpg`, `macbook-air.jpg`, `bajaj-re.jpg`) loaded cleanly on `#F4F6F8` card containers via `ContentScale.Fit`—never regress to emoji icons for prizes.
- Keep APK footprint lean, cache prize photos aggressively (`Coil`), and handle slow/flaky mobile connections gracefully with skeleton loaders and clear retry states (never blank screens).
- Format all display amounts with exact 2-decimal precision (`BigDecimal`) and proper singular/plural labels (`1 bid` vs `2 bids`).
