# Subway Exchange — Development Foundation

A free-to-play fictional-token NYC transit prediction game. **Not real-money betting.**

## UI redesign branch preview

Open `index.html` from a local static web server for the redesigned market browser, prediction ticket, portfolio and guest pass experiment.

The visual direction uses the existing Subway Exchange mark and subway-route colors, with a light exchange-style layout, restrained typography and a focused chart next to the prediction ticket. The market browsing and short-duration prediction workflows were informed by Kalshi and Polymarket, and the [Anti Slop](https://github.com/miqdadbadjuber/anti-slop), [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), and [Taste Skill](https://github.com/Leonxlnx/taste-skill) design guidance. Instrument Sans is included with its OFL license.

- Guests receive 250 browser-local practice Tokens and can make two simulated predictions. Guest stakes are capped at 100 Tokens to leave enough for a second pick.
- After the second prediction, the preview offers a local account with a one-time 1,000-Token welcome grant. Practice history and account balances remain separate.
- The sample board and quick simulated settlement allow testing without creating production accounts or placing live tickets. `?live=1` opens the existing server-backed integration with the redesign skin. `?classic=1` opens the previous local demo.
- A production guest trial would need a server-authoritative anonymous identity, enforced trade limits, authoritative settlements, and a one-time signup grant. The branch prototype does not change database schemas or the deployed engine.

Run the trial state tests with `node --test tests/redesign-trial.test.js`.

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
