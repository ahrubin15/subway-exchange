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

## What is here

Ben chose on January 2, 2027 to include these, although the repo is public. The download is about 160 MB.

| Folder | What it is |
|---|---|
| `models/` | The frozen model, its fingerprint and the simple fix |
| `data/` | The training table, and one table per day for December 2-31, 2026 |
| `results/` | `step2.log` (choosing settings) and `first-look.txt` (December 21-31) |
| `accuracy_code/` | The code that follows trains, copied from Ben's `mta-accuracy` project |

**Not here:** the raw MTA feed files and the keys. So `build_table.py`, `checks.py`, `download.py` and the January test only
work on Ben's PC. To check the setup, `final_test.py first-look` should give the same numbers as `results/first-look.txt`.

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
- No keys in git, ever. New data, models and results are ignored by git: ask Ben before adding any.
- On a shared computer: no keys, keep files private, and check the load first. Some commands start up to 11 processes.
- Work only on `ben-arrival-model`, in this folder. Don't touch `main` (the live site runs from it), or the website, market,
  price or settlement code.
- Ask Ben before pushing. No pull requests or merges. Supabase and Cloudflare are read-only.
- Use short, plain English, and explain machine learning terms the first time.

## First task

Set up, run the tests and the first look, say whether both match, then wait for Ben.
