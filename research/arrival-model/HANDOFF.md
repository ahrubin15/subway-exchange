# Handoff: working on this from another computer

For a new Claude session, or anyone else, who hasn't seen the original work. Read this, then [README.md](README.md) and
`settings.json`.

## Set up (Linux or Mac)

```bash
git clone -b ben-arrival-model https://github.com/ahrubin15/subway-exchange.git
cd subway-exchange/research/arrival-model
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt     # built on Python 3.12
.venv/bin/python -m pytest tests
```

The README's commands are for Windows. Use `.venv/bin/python` in place of `.venv\Scripts\python`.

## What isn't here

This repo is public, so these are never committed. Ask Ben to copy them from his PC if a task needs them:

| Folder | What it is | Needed for |
|---|---|---|
| `models/` | The frozen model | Any scoring |
| `data/` | Training table and daily tables | `train.py`, `sanity.py`, `summary.py`, scoring |
| `results/` | Saved results and chosen settings | Seeing past results |
| `mta-accuracy/cache` | Raw MTA feed files, a separate project | `build_table.py`, `checks.py` |

Don't retrain to replace a missing frozen model, and don't work around a missing file.

## Where things stand (January 2, 2027)

- Steps 1 and 2 are done. The model was frozen on January 2, 2027, trained on December 2-20, 2026.
- The December 21-31 first look is done. It is not the verdict.
- **The January test is the real pass or fail.** It uses the first 7 full January days, can run after 5 AM New York time on
  January 8, and is scored once. **It runs on Ben's PC only**, where the feed files and the download key are.
- **Open question:** the feed often says "stopped" 30 seconds before the MTA's own arrival time, and nobody knows which is
  right. Timing about 20 real trains would settle it.
- Testing against the odds hasn't started, and waits for Ben's OK.

## Rules

- Don't run `final_test.py january` or look at January results anywhere but Ben's PC.
- Never change the frozen model, or `pass_rule` in `settings.json`. If January fails, any fix needs new, unseen days.
- No data, models, results or keys in git. Check before every commit.
- On a shared computer: no keys, keep files private, and check the load first. Some commands start up to 11 processes.
- Work only on `ben-arrival-model`, in this folder. Don't touch `main` (the live site runs from it), or the website, market,
  price or settlement code.
- Ask Ben before pushing. No pull requests or merges. Supabase and Cloudflare are read-only.
- Use short, plain English, and explain machine learning terms the first time.

## First task

Set up, run the tests, say which of the folders above are missing, then wait for Ben.
