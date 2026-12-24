# Hybrid market odds

Open [the simulator](index.html) to compare the existing probability with the estimate after simulated fills. The baseline control stands in for a fresh forecast from the historical and live MTA model. The examples use virtual Tokens.

## How the adjustment works

The publisher supplies its fresh fair YES probability for the selected train, stop and deadline, before its pricing margin. The adjustment uses the contract volumes of accepted tickets in that market. One contract pays one Token if it wins, so the ticket’s original `gross_win_minor` is its quantity in hundredths of a contract. For example, 20 Tokens at 50% buys 40 contracts.

After capping each account at 100 effective contracts and scaling both sides in proportion, let `Y` and `N` be the effective YES and NO volumes in contracts. The initial settings use:

```text
adjustment in percentage points = 8 × (Y − N) / (300 + Y + N)
hybrid fair probability = baseline fair probability + adjustment
```

No fills or balanced volume leave the estimate at the baseline. One rider with 100 YES contracts moves a 60% baseline to 62%, giving preview YES and NO asks of 64% and 40% with the existing two-point margin on each side. The 100-contract account cap applies across all of that rider’s tickets in the market. The eight-point limit bounds the total adjustment even when many accounts trade. These are starting values for testing. The signal measures demand, and its value as a forecast needs to be measured on settled markets.

## Cap decision and shadow comparison

Keep 100 effective contracts per rider per market for the first trial. Evaluate 200 alongside it in a shadow run that computes both prices without publishing either one. With no other fills, a rider trading at the cap can move the fair estimate by 2 percentage points at 100 contracts or 3.2 points at 200. The influence cap does not change the size or potential payout of an accepted ticket.

1. Sum accepted contracts across each rider's tickets in each market. Use the median, 90th percentile, and share above each cap to show how often the cap would discount volume.
2. For each eligible quote snapshot, compare the historical and MTA forecast with the versions using the 100- and 200-contract caps. Give both versions the same baseline and only the ledger fills that had committed by that snapshot. Keep the 300-contract depth and eight-point limit fixed.
3. Compare Brier score and calibration against the official YES or NO outcome at matching times before lock. Exclude voided markets. Compare the size and frequency of price moves and favor 100 if 200 does not improve the forecast on held-out markets. A shadow run uses the fills that actually occurred, so it cannot tell us how riders would trade under the higher cap.

## Publisher integration

[`server.sql`](server.sql) adds a private, read-only pricing function against the existing ticket ledger. It reads accepted, open tickets from non-test accounts for an eligible, still-open `p5_beta` market. It returns no row for invalid inputs or markets that should no longer trade. Ledger retries continue to use the existing idempotent ticket record.

Call `internal.hybrid_market_odds(market_id, fresh_baseline_yes_ppm)` from the trusted publisher after the baseline calculation and before applying the existing margin. Use `fair_yes_ppm` as the pre-margin value. Keep the same source freshness, quote expiry, lock, acceptance and liability checks. Each calculation starts from the original forecast for that tick. Once a purchase commits, the next eligible publish can include it. Earlier quotes and accepted payouts stay fixed.

The production publisher and historical model files are separate from this website checkout. This branch contains the simulator and SQL integration function. Applying the SQL alone does not change published odds.

Run `node --test research/hybrid-odds/model.test.cjs` for the model checks. Run [`server.test.sql`](server.test.sql) in a disposable PostgreSQL database with the core ledger and `server.sql` installed. It rolls back its fixtures.
