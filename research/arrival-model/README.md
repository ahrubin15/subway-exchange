# Arrival model: can we beat the MTA's own prediction?

A test on the 2 train. Nothing here touches the website, market, prices or settlement.

The December data, the frozen model and its results are in this branch (Ben's choice, January 2, 2027). Anything new in
`data/`, `models/` or `results/` is ignored by git unless it is added on purpose. **Keys never go in.**

## Set up (once, in PowerShell, from this folder)

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
```

It uses the separate `mta-accuracy` project, unchanged, to follow trains and decide when they arrived. It looks for that
folder next to this worktree, or wherever `MTA_ACCURACY_DIR` points. If neither exists it uses `accuracy_code/`, a copy of
the three code files and the station names, taken January 2, 2027. That copy is enough for the tests and for working with
finished tables. Building tables, `checks.py` and downloading need the full project with its saved feed files.

On another computer, start with [HANDOFF.md](HANDOFF.md).

## Step 1: build the training table

```powershell
.venv\Scripts\python build_table.py
```

About 6 minutes the first time, for December 2-20. Finished days are kept, so later runs are quicker (`--rebuild` starts over).
It ends with a summary and the checks. To run either alone: `summary.py`, `checks.py`.
Tests on made-up trains: `.venv\Scripts\python -m pytest tests`.

- **One row** is one MTA prediction: a train, a stop, and one of five moments (1, 3.5, 7.5, 12.5 and 17.5 minutes away).
- **`miss_s`** is actual minus predicted, in seconds. Plus means late.
- **Actual arrival** is the first time the train reported being stopped at the station. If it never did, or the time is
  doubtful, `arrival_status` says so and `miss_s` is blank. It is never guessed.
- **A day** is the MTA's service day, so a train that runs past midnight stays in one piece.

| Column | What it means, at the moment of the prediction |
|---|---|
| `lead_s`, `stops_away` | Seconds and stops until the train is due |
| `hour`, `weekday`, `weekend` | New York time |
| `assigned`, `left_origin` | Has the MTA given the trip a train? Has it left its first station? |
| `stopped_now`, `since_position_s` | Is it standing at a station? How old is its last position? |
| `since_planned_departure_s` | Time since it was due to leave its first station |
| `late_s` | Predicted arrival now, minus the first one listed. A stand-in for lateness |
| `gap_ahead_s`, `ahead_already_left` | Gap to the train ahead at that stop, on any numbered line |
| `change_60s`, `change_120s`, `change_300s` | How far the prediction moved in the last 1, 2 and 5 minutes |
| `last_train_miss_s`, `last_train_age_s` | The MTA's miss for the last 2 train there, and how long ago we learned it |
| `usual_miss_s`, `usual_miss_n` | Average miss at that stop and range on earlier days, and how many trains that is |

## Step 2: train and choose settings

```powershell
.venv\Scripts\python train.py             # about 7 minutes
.venv\Scripts\python sanity.py            # optional: is the gain believable?
.venv\Scripts\python train.py --freeze    # only after the pass rule is in settings.json
```

It learns from December 2-15 and compares on December 16-20, which are held back. Days are split whole.
The results are in `results/step2.log` if you add `> results\step2.log`.

- **Gradient-boosted trees** (LightGBM): many small decision trees, each correcting what the earlier ones got wrong.
- **The simple fix** it has to beat: the MTA's time plus the middle (median) miss at that stop, direction and range.
- **Every result is shown twice**, because the feed may say "stopped" 30 seconds before the train really arrives.
- **Freezing** trains once more on all of December 2-20 with the chosen settings. A frozen model is never replaced.

## Step 3: test the frozen model

```powershell
.venv\Scripts\python download.py 2026-12-27 2026-12-31    # once; needs the read-only Cloudflare key in mta-accuracy
.venv\Scripts\python final_test.py first-look             # December 21-31. Not the verdict
.venv\Scripts\python final_test.py january                # the real pass or fail, after 5 AM on January 8, 2027
```

The January run downloads what it needs, takes the first 7 full days, and is scored **once**: running it again only shows
the saved result. It stops if the frozen model or the pass rule in `settings.json` has changed. If it fails, any fix needs new days.

**Pass rule** (agreed January 2, 2027). All must hold on the January days:

1. The model's average miss is smaller than the MTA's.
2. The 95% range of likely differences stays on the model's side. It comes from redrawing whole days at random 10,000 times.
3. Both still hold if every arrival is 30 seconds later, with the model left as it was frozen.
