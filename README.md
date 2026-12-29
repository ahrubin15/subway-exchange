# Subway Exchange — Development Foundation

A free-to-play fictional-token NYC transit prediction game. **Not real-money betting.**

## UI redesign branch preview

Open `index.html` from a local static web server for the redesigned live market browser, prediction ticket, portfolio and guest pass. The default interface uses the existing live MTA market and account APIs.

The visual direction uses the existing Subway Exchange mark and subway-route colors, a dark exchange-style layout, a continuously rotating featured live market per route, and the existing ticket and reward animations. The market browsing and short-duration prediction workflows were informed by Kalshi and Polymarket, and the [Anti Slop](https://github.com/miqdadbadjuber/anti-slop), [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), and [Taste Skill](https://github.com/Leonxlnx/taste-skill) design guidance. Instrument Sans is included with its OFL license.

- The live guest pass starts with 250 browser-local practice Tokens and permits two predictions using current live quote IDs and prices, with a 100-Token maximum stake. The pass is for practice only and never affects the account ledger, Crews or global standings.
- After the second pick, the existing account signup flow offers the existing 1,000-Token opening grant for newly created accounts. No guest balance is transferred into an account.
- `0054_guest_market_outcomes.sql` proposes a narrow read-only RPC for official outcomes of published beta markets. Until the RPC is deployed, the local preview accepts practice picks and leaves them awaiting official results. Production enables the pass only when this RPC is available; review the migration, existing privacy/terms disclosures and migration order with the team before release. It is independent of Ben's saved-commutes schema (`0053`).
- `0056_accuracy_tags.sql` proposes a table of MTA prediction accuracy for saved commutes. It isn't live. What it does: `docs/accuracy-tags.md`. How to set it up: `docs/accuracy-setup.md`.
- `?practice=1` retains the fully simulated offline preview. `?classic=1` opens the existing live interface for comparison.

Run the UI and guest trial state tests with `node --test tests/*.test.js`.

## Current Status

- `index.html` — approved v0.6.1 frontend review; deployable unchanged using GitHub Pages `main / (root)`.
- All frontend markets, odds, accounts, settlements, and tokens in this file are **DEMO ONLY**, maintained in the browser.
- `docs/design/v0.6.1.html` — immutable design reference snapshot.
- `frontend/`, `backend/`, `data/`, `tests/` — foundation for future real integration, not functioning backend services yet.
- `.github/workflows/checks.yml` — no-dependency safety checks for commits/PRs.

## Preserve Your Current Website

A GitHub Pages deployment from `main / (root)` needs `index.html` at repository root. This package intentionally keeps it there. **Do not delete or rename that file.**

Before replacing the existing repository, create a backup branch or use GitHub's commit history to preserve the current version. Only overwrite the site after verifying you want this exact baseline.

## Run Local Checks

```bash
python3 -m unittest discover -s tests -v
```

Checks validate file presence, markup entrypoints and that the original approved HTML is byte-for-byte preserved. They **do not** prove live MTA feeds, real settlement, secure authentication, or mobile Safari gestures.

## Recommended Build Order

1. Confirm deployment/environment choice and costs (see `docs/architecture.md`).
2. Create isolated development secrets/credentials; never commit `.env` or API keys.
3. Implement MTA feed polling/archive and evidence-health reporting.
4. Forward-only shadow markets against real future events.
5. Implement server-side predictions, atomic wallet, and settlement; then connect frontend.
6. Add persistent user identity, Crews and rankings, in-app notifications, analytics and owner controls.

## Deploy

For the **current demo** keep GitHub Pages set to `Deploy from a branch` / `main` / `/(root)`. After a commit, check the Pages status. This foundation does not require GitHub Actions to deploy Pages.

## Important Restrictions

- Never expose credentials or service-role secrets in browser code.
- Never let clients specify final outcome, balance, payouts, or ledger entries.
- Public beta requires real data-use/legal review, settlement evidence gates, and account protection.
- $100 USD per month ceiling is an operating requirement; **billing alerts are not hard spending caps**.
