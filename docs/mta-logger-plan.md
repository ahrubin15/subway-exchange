# MTA accuracy logger: build plan

Status: **proposed, not started**. Written December 20, 2026. No logger code or migration exists yet.

Goal: record what the MTA predicted and when each train actually arrived, all day, every day, so the app can say things like "this line's 5-minute estimate is right 82% of the time at this station."

## 1. Summary

| Decision | Recommendation |
|---|---|
| Where it runs | A small always-on worker, separate from the website and from Supabase. Start on a developer's PC, then move to Fly.io (about $3 a month). |
| What it polls | The MTA's public subway feeds, every 30 seconds |
| What counts as "actual" | The time the train itself reports being **stopped at** the station. Use the last prediction only as a fallback. |
| What it keeps | Raw feed files for 48 hours, one compact row per train per stop for 90 days, daily totals long term |
| What goes to Supabase | Only the finished accuracy tags, once a day |
| First step | Log the **L** line end to end. This needs no hosting, migration or sign-off from anyone else. |
| Shortcut | subwaydata.nyc archives the raw feeds back to 2021. Two weeks of it could fill the tags without waiting for our own data. |

Total: about **24 hours of work, or 10 days at 2.5 hours a day**. Data starts building up on day 1.

### The finding that matters most

I recorded all eight feeds every 30 seconds for about 25 minutes and scored the same trains two ways:

| Estimate | Trains | Within 1 minute, "actual" = last prediction | Within 1 minute, "actual" = reported stop time |
|---|---|---|---|
| 2 min | 2,235 | 55% | **84%** |
| 5 min | 1,895 | 51% | **68%** |
| 10 min | 1,356 | 46% | **53%** |
| 15 min | 842 | 45% | **46%** |

The last prediction runs a median of 45 seconds later than the stop time, because a stop usually stays in the feed until the train leaves. Using it as the arrival would make the MTA look much worse than it is.

Two cautions. This is one late Sunday morning, so treat it as a design check and not as real accuracy figures. It also suggests that 82% at 5 minutes may be higher than many stations will score.

## 2. What exists today

### How the app gets MTA data

| Data | Where it runs | How often | Saved? |
|---|---|---|---|
| Train positions | Browser, [live-preview.js](../live-preview.js) (`loadTrainPositions`) | About every 20 s, only while a saved commute is open and the tab is visible | No |
| Service alerts | Browser, [market-context.js](../market-context.js) | While the page is open | No |
| "MTA line history" | Browser, from the state's open data site (data.ny.gov) | When shown | No |

- The browser uses seven feeds: `gtfs` (1–7 and 42 St shuttle), `-ace`, `-bdfm`, `-g`, `-jz`, `-l` and `-nqrw`. An eighth, `-si`, covers Staten Island.
- No API key is used, and none was needed for the test recording.

### Does anything already save predictions?

**Not for this purpose.**

- "MTA line history" isn't in Supabase. It is a monthly, whole-line figure with no trips or stops.
- `internal.train_observations` (migration 0036, `development` branch) does save predicted arrivals per trip and stop. In the repo it is limited to the 6 train at four stop IDs, and saving to it triggers the pricing engine.
- **Recommendation: don't extend it.** Adding every line would put a heavy load on the system that prices markets.

The Python tools on `development` are worth reusing as reference: `mta_collector.py` decodes the feeds, and `arrival_candidates.py` and `arrival_evidence.py` detect arrivals.

### MTA-related objects in Supabase

| Object | Source | Use |
|---|---|---|
| `public.transit_observations` | 0001 | One row per feed snapshot, pointing to a stored file |
| `public.ingest_transit_observation` | 0035 | Adds those rows |
| `internal.train_observations` and its ingest function | 0036, 0041 | Predictions and positions feeding the pricing engine |
| `internal.next_train_*`, `internal.research_*` | 0036–0045 | Older pricing engine, its quotes, outcomes and arrival evidence |
| Saved commutes, guest outcomes | 0053, 0054 | In the repo, not applied live when checked |
| Quote grace period | 0055 | Proposed, not applied. **Not changed by this plan.** |

**Don't touch:** anything named `p5_*`, `lt_*`, `lt0_*`, `multiline_*`, `research_*` or `next_train_*`, the `transit_*` tables above, and the market, quote and settlement functions.

**Scheduled jobs:** no Supabase cron definitions were found in the repo. One edge function, `beta-analytics-ingest`, is referenced on another branch and isn't MTA-related. The live database may have more, so run the checks in section 9. The GitHub Action `mta-archive.yml` is set for every 15 minutes, but its recent runs were a median of 7.9 hours apart. GitHub Actions can't host this logger.

## 3. What to record

**Options**

1. Every prediction on every poll. Complete, but about 29 million rows a day.
2. Only predictions that changed. About 2.8 million rows a day.
3. **Recommended:** keep the compressed feed files for 48 hours, and save one row per train per stop holding its prediction at fixed countdown marks.

With option 3, the logger saves the predicted arrival the first time a train's countdown reaches each whole minute from 15 down to 1, plus 20.

- Each train counts once per mark. Otherwise a slow train that sits at "5 min" for three minutes would count six times.
- It answers the exact question a rider has: "it says 5 minutes; is that right?"
- If the rules change, the last 48 hours can be reprocessed from the raw files.

| Asked for | Where it is kept |
|---|---|
| Line, trip ID, stop ID, direction | Columns on each row. Direction is the N or S at the end of the MTA's stop ID. |
| Predicted arrival | One column per countdown mark |
| Time the prediction was made | Exact in the raw files. On the compact row it is the predicted arrival minus the mark, accurate to about one poll (30 s). |
| Minutes away | The mark itself |

Time always comes from the feed's own timestamp, not the logger's clock. In the test, feeds were a median of 6 seconds old and 14 at most.

**Polling interval:** 30 seconds. Every feed had new data on every poll in the test. Polling faster would add load for little gain, since the stop time comes from the train's own timestamp.

## 4. Working out the actual arrival

| Method | Good | Bad |
|---|---|---|
| Last prediction before the stop disappears | Works for nearly every stop | Median 45 s late in the test |
| First poll that shows the train at the stop | Simple | Up to 30 s late, and worse after a gap |
| **Train's reported stop time** (recommended) | Closest to a real arrival. Available for **97%** of stops passed in the test, and 89–100% on each line. | Missing for a few stops |

**Rule:** use the reported stop time. If it's missing, use the last prediction and label the row `estimated`. Tags use only `stopped` rows; the share of `estimated` rows is tracked per line.

### Edge cases

Every row ends with one status.

| Case | How it looks | Status |
|---|---|---|
| Normal arrival | Train reports stopping, or the next stop becomes the first in its list | `arrived` |
| Cancelled trip or ghost train | The whole trip disappears with stops still ahead, and stays gone for 10 minutes | `vanished` |
| Rerouted or skipped stop | The stop is removed but the trip carries on | `skipped` |
| Trip replaced | The trip vanishes, but the same physical train appears under a new trip ID | `replaced`; not a ghost |
| Feed gap | More than 90 seconds without fresh data around the arrival, and no reported stop time | `unknown`; left out of everything |
| Last stop on the line | The trip ends and disappears normally | `arrived` if a stop time was seen, otherwise `unknown` |
| Added stop | A new stop appears mid-trip | Tracked from when it appears |

- **Ghost rate** = `vanished` ÷ (`arrived` + `vanished` + `skipped`), counting only trains that had reached that countdown mark. Skipped stops are reported separately.
- The feed marks some trips as not yet **assigned** to a real train. These are the likeliest ghosts, so each row records whether the trip was assigned at each bucket. In the test, 12 unassigned and 10 assigned trips vanished with stops ahead. That's too few to set a rate.
- The 10-minute wait stops a brief feed glitch from being counted as a ghost.

## 5. Where it runs

| Option | Cost | Verdict |
|---|---|---|
| Supabase cron + edge function | Within the function-call allowance: 30-second polling is about 86,000 calls a month, against 500,000 on Free | Possible, but each run has a 2-second CPU limit and no memory of the last poll. It would have to read and write trip state in the live game database every 30 seconds. |
| Cloudflare Worker | Free tier allows 10 ms of CPU per run, which is too little. Paid is $5 a month. | Workable, but needs extra storage for trip state |
| GitHub Actions | Free | No. Runs arrive hours late. |
| **Small worker on Fly.io** (recommended) | About $2.20 for the machine (256 MB) plus $0.75 for a 5 GB disk: **about $3 a month** | One simple program that keeps its own state and files |
| Render worker | From $7 a month | Fine as a fallback |
| A developer's PC | Free | Good for step 1. Stops whenever the PC sleeps. |

Prices and limits were read from each provider's site on December 20, 2026. The project's current Supabase plan is unknown (section 9). The recommendation doesn't depend on it.

The worker would be a small Python program with a SQLite database file on its disk. Decoding all eight feeds took roughly 0.15 seconds per poll on a laptop.

**Load on the app:** none from logging. It never calls Supabase to log, and the browser never calls the logger. The app would fetch tags only for the stations on screen, once a day per visitor, outside the 5–6 second market refresh.

## 6. Storage

### Volume

Measured late on a Sunday morning: about 10,100 predictions per poll and about 6,800 arrivals per hour. The weekday figures assume 1.5 times Sunday, based on subwaydata.nyc's file sizes.

| What | Sunday rate | Weekday estimate |
|---|---|---|
| Every prediction | 29 million rows a day | 44 million |
| Predictions 20 minutes out or less | 6.9 million | 10 million |
| Of those, only changes of 15 s or more | 2.8 million | 4.2 million |
| **Compact rows (one per train per stop)** | **about 120,000** | **about 190,000** |
| Compressed raw feed files | 230 MB | up to 350 MB |

The prediction and file rows assume the late-morning rate all day, so they run high. Plan for **200,000 compact rows a day, or 6 million a month**.

### Tables

**`arrivals`**: one row per train per stop

| Column | Notes |
|---|---|
| `service_date`, `trip_id`, `stop_id` | Primary key. `trip_id` repeats daily, so the date is required. |
| `route`, `direction` | For example `L`, `N` |
| `train_id` | The physical train, used to spot replaced trips |
| `p1` to `p15`, `p20` | Predicted arrival at each countdown mark; empty if never seen |
| `assigned_marks` | Which buckets the trip was assigned to a real train in |
| `actual_at`, `actual_method` | Arrival time; `stopped` or `estimated` |
| `status` | From section 4 |

Index: `(route, stop_id, service_date)`. The primary key covers lookups by day.

**`accuracy_daily`**: one row per day, route, stop, direction and bucket

- Holds counts and sums: trains, within 1 minute, early, late, total error, total absolute error, vanished, skipped, unknown.
- Primary key: `(service_date, route, stop_id, bucket)`.
- Counts and sums can be added across any range of days. Percentages can't, so none are stored.

**`heartbeat`** has one row per feed: last poll, last success, last feed timestamp and rows written. **`errors`** holds time, feed, type and message.

**`accuracy_tags`** is the only table in Supabase. It holds the current tag per route, stop and bucket: percent, average error, ghost rate, sample size and date range. It would be about 7,000 rows, replaced daily. It should allow public reads, and writes only through one narrow function.

### Retention

| Data | Keep | Approximate size |
|---|---|---|
| Raw feed files | 48 hours | Up to 700 MB |
| `arrivals` | 90 days | About 2.7 GB (estimated at 150 bytes a row) |
| `accuracy_daily` | Indefinitely | About 300 MB a year |
| `errors` | 30 days | Very small |
| `accuracy_tags` (Supabase) | Current only | 1–2 MB |

A 5 GB disk covers this for the first year or so. Cleanup runs daily after the totals are saved. If the disk passes 80%, the logger drops raw files first and sends an alert.

If the team would rather keep everything in Postgres, the same tables work. Partition `arrivals` by month, and use a **separate** Supabase project. Ninety days of `arrivals` wouldn't fit the Free plan's 500 MB.

## 7. The daily accuracy job

Runs once a day at about 4:30 AM, for the day before.

1. Compare each `arrived` row's actual time with its prediction at every mark.
2. Add the results to `accuracy_daily` by route, stop, direction and bucket.
3. Combine the last 28 days into tags.
4. Send the tags to Supabase (from step 7 of the build).

| Bucket | Marks used |
|---|---|
| 1–2 min | 1, 2 |
| 3–5 min | 3, 4, 5 |
| 6–10 min | 6 to 10 |
| Over 10 min | 11 to 15, and 20 |

Each tag has:

- **Within 1 minute:** share of arrivals no more than 60 seconds early or late.
- **Average error**, in seconds, plus whether trains tend to be early or late. Early matters more to riders, because an early train is a missed train.
- **Ghost rate**, as defined in section 4.

**Minimum sample:** at least **200 different trains over at least 5 days**. At 200 trains, a percentage is good to roughly ±6 points. Trains on the same day affect each other, so the true margin is somewhat wider. If a station falls short, show the whole line's figure, labelled as such, or nothing.

Wording in the app should say "usually" and give the period, for example "Within 1 minute 68% of the time, last 28 days."

## 8. Build steps

Hours are focused developer time, including review and testing.

| # | Step | Hours | What you can test |
|---|---|---|---|
| 1 | **Log the L line on a PC.** Poll one feed, save raw files, write `arrivals` rows, keep a basic heartbeat. | 2.5 | Leave it running for an hour. Pick an L station and compare a few rows with the MTA app. |
| 2 | **Handle the edge cases.** Statuses, feed gaps, restarts, and automated tests that replay saved feed files. | 3 | Tests pass. Stop and restart the logger, and check there are no duplicate or false arrivals. |
| 3 | **First accuracy report.** The daily job for the L, checked against subwaydata.nyc's arrivals for the same day. | 2.5 | Read real L percentages by station. Check that most trains match the outside source. |
| 4 | **Move it to Fly.io with monitoring.** | 3 | Turn the PC off and data keeps arriving. Stop the logger on purpose and an alert arrives. |
| 5 | **Turn on all lines.** | 2 | All eight feeds show a fresh heartbeat. Row counts are near the estimates above. |
| 6 | **Backfill two weeks** from subwaydata.nyc through the same code. Optional. | 3 | Two weeks of tags appear at once. Backfilled and live results agree for a day that has both. |
| 7 | **Publish tags.** Write migration `0056` for review and the daily upload. | 3 | Test on a separate Supabase project. Nothing is applied live without the owner's approval. |
| 8 | **Show the tags** in the commute screen. | 3 | Tags show on the local site. Stations with too little data show the fallback. |
| 9 | **One-week check.** Cleanup, disk use, backups and weekday volume. | 2 | A backup restores. Disk growth matches the plan. |

Steps 1–5 (13 hours, about 5 days) give a complete 24/7 logger. Only steps 7 and 8 need the repo owner. Without step 6, the first tags need about a week of data.

Why the L first: it has its own small feed (12 KB), a single route, and a reported stop time for all 95 stops passed in the test. Its trains run on a different signal system from most lines, so step 5 should recheck every line.

## 9. Monitoring

| Problem | How it is caught |
|---|---|
| Logger stopped, or the host is down | The logger pings an outside check-in service every minute. If the pings stop for 5 minutes, that service emails you. A dead logger can't report itself, so this has to live elsewhere. |
| One feed is broken or frozen | Heartbeat shows no new feed timestamp for 5 minutes |
| Feed works but the data is wrong | Arrivals in the last hour are under half the usual number for that hour |
| Stop times disappear | Share of `estimated` rows goes over 20% on any line |
| Daily job failed | It has its own check-in, due by 6 AM |
| Disk filling up | Alert at 80% |

Errors go to the `errors` table. Repeated failures back off, up to 2 minutes between tries, so the logger doesn't hammer the MTA.

### Checks to run in Supabase first

These are read-only. Run them separately in the SQL editor. If the first says `cron.job` doesn't exist, there are no Supabase cron jobs.

```sql
select jobname, schedule, active from cron.job order by jobname;
```

```sql
select n.nspname as schema, c.relname as table_name,
       pg_size_pretty(pg_total_relation_size(c.oid)) as size,
       c.reltuples::bigint as approx_rows,
       pg_size_pretty(pg_database_size(current_database())) as whole_database
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname in ('public', 'internal')
order by pg_total_relation_size(c.oid) desc
limit 30;
```

The plan (Free or Pro) is shown in the Supabase dashboard under Billing. Edge functions are listed under Edge Functions.

## 10. The subwaydata.nyc shortcut

subwaydata.nyc saves the raw MTA feeds every 5 seconds and publishes each day's archive the next morning, back to April 2021. The archives are about 40 MB for a weekend day and 55–68 MB for a weekday.

| Approach | Good | Bad |
|---|---|---|
| Only use the archive | No server to run | Relies on one person's free project. Always a day behind. |
| Only run our own logger | Full control | A week or more before the first tags |
| **Both** (recommended) | Tags sooner, a way to check our numbers, and a way to fill our gaps | A little more work |

- Use the **raw** archive. Its ready-made arrival times come from the last prediction, which section 1 shows runs late.
- The site asks to be cited. I found no stated licence, so ask the maintainer before using it in a public product.
- No archive has been downloaded yet. Step 6 should first confirm on one day that the files contain the reported stop times.

## 11. Open questions

### For you

1. Is about $3 a month for Fly.io OK, and whose account and card should it use?
2. Should tags measure "within 1 minute" both ways, or should early trains count as worse?
3. Which email should get the alerts?
4. Is it OK to download subwaydata.nyc archives (about 1 GB for two weeks)?
5. What do the two checks in section 9 show, and which Supabase plan is the project on?

### For the repo owner

1. Is something already collecting all lines outside this repo? The raw files may already exist.
2. Can the logger live in this repo, which is public, or should it have its own?
3. Can a new `accuracy_tags` table go in the live project? Who reviews and applies migration `0056`?
4. Has the team checked the MTA's developer terms for how the app fetches feeds and describes accuracy? They call for serving data from our own server, and they don't allow implying that the MTA's data is guaranteed accurate.

### For the pricing system owner

1. Does pricing already calculate arrival times we should match, so the app never shows two answers for one train?
2. Would public accuracy tags give players an edge in the markets? Is that fine?
3. Are there plans to widen `train_observations` to all lines?

## Sources

- Feed recording: 50 polls of 8 feeds, December 20, 2026, about 11:17–11:42 AM. No B, W or Z trains appeared, so those lines are untested.
- MTA developer terms: https://www.mta.info/developers/terms-and-conditions
- Supabase: https://supabase.com/pricing and https://supabase.com/docs/guides/functions/limits
- Cloudflare Workers: https://developers.cloudflare.com/workers/platform/limits/
- Fly.io: https://docs.fly.io/about/pricing
- subwaydata.nyc: https://subwaydata.nyc/how-it-works
