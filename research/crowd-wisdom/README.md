# Do players' picks beat the engine's odds?

People say prediction markets are accurate because the crowd sets the price. Here the engine sets the odds, so this test asks whether players' picks know something the odds don't. Rerun it as more people play.

## Run it

You need Python 3.11 or newer. The first time: `pip install numpy tzdata`

**With Claude Code (easiest):** open this repo and type `/crowd-report`. It gets fresh data, runs the test and writes a half-page summary. It needs a Supabase connection in Claude Code.

**Without Claude Code:**

1. In Supabase, open the SQL editor, paste in [export.sql](export.sql) and run it. It only reads.
2. Download the result as a CSV file.
3. From the top folder of the repo, run:

```
python research/crowd-wisdom/run.py --input path/to/download.csv
```

After that, plain `python research/crowd-wisdom/run.py` reuses the newest saved data.

Each run makes a dated folder in `research/crowd-wisdom/runs` with `report.html` (open this one), `results.json` (every number in the report) and the settings used. If the data looks wrong, the run stops, says why and saves nothing.

## What the verdict means

| Verdict | Meaning |
|---|---|
| Not enough data | Too few markets or days with 5 or more players. |
| Crowd helps | Adding picks made the forecast better, by enough to matter. |
| Crowd hurts | Adding picks made the forecast worse. It doesn't mean players are bad at predicting. |
| No clear difference | Too small or too uncertain to call. It doesn't prove players know nothing. |

"First look" in the report covers markets of every crowd size. It never counts toward the verdict.

## The rules

They were agreed before any scoring and live in [settings.json](settings.json). If you change one, the next report says so.

- **Votes:** one per player per market, whatever they staked. If someone bets both sides, their last pick counts.
- **Cutoff:** the moment the market locks. Picks are compared with the engine's last price before that. If that price is over 90 seconds old, the market is skipped.
- **Left out:** voided markets and the test environment.
- **Founder:** included in the main result for now. The report always shows both versions.
- **Formula:** lean = (YES votes − NO votes) ÷ (players + 10), then new odds = engine odds × 2^lean. Few players move it a little, many move it more.
- **Score:** Brier score, the average squared gap between forecast and result. Lower is better.
- **Verdict:** needs 250 markets with 5 or more players, over at least 20 days. The 95% range must be all on one side of zero and the average change at least 0.0025.
- **Range:** made by resampling whole days, because trains on the same day share delays.
- **Two-player check:** if removing the two most influential players changes the verdict, it becomes "No clear difference".

**Why 250 markets?** On made-up crowds where 7 in 10 players pick the better side, 250 markets were enough to say "Crowd helps" about two times in three. 350 markets raise that to about 84%. Run `python madeup.py` in this folder to see it for yourself.

## Keep the data private

This repo is public. Git ignores everything in this folder unless [.gitignore](.gitignore) lists it, so exports, reports and keys stay on your computer. Don't paste results, player counts or bets into docs, commits or issues.

The export has no names, emails or user IDs. Players get random numbers that change with every export.

## Optional: refresh without Claude

`run.py` can fetch the data itself with a read-only Supabase token. Check with whoever runs the database first, because the token can read every table, including emails. In Supabase, go to Account > Access tokens and make a token for this project only, with just **Database: Read only**. Then create `research/crowd-wisdom/.env`, which git ignores:

```
SUPABASE_PROJECT_REF=the project's ID
SUPABASE_READ_ONLY_TOKEN=the token
```

Never use the database password or a secret key here. Those can change data.

## Files

| File | What it does |
|---|---|
| `run.py` | The command |
| `export.sql` | The read-only query |
| `bets.py` | Loads an export and checks it |
| `score.py` | Votes, forecasts, scores and the verdict |
| `report.py` | Builds the report page |
| `check_summary.py` | Checks that a `/crowd-report` summary only uses numbers from `results.json` |
| `madeup.py` | Made-up crowds for testing. The loader refuses them as real data |
| `test_crowd.py` | Tests. Run `python -m unittest` in this folder |
