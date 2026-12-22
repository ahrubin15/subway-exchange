# Error logging

Private logs of what breaks on the site. Riders never see them. Nothing is stored in the database.

**Status:** built and tested locally. Not deployed. Alli approves anything that goes live.

## See the last 24 hours

In the Supabase dashboard, open **Explorer**, choose **Run SQL**, set the source to **Logs** and the time range to the last 24 hours, then run:

```sql
select timestamp, event_message
from logs
where source = 'function_logs' and event_message ilike 'sx_event %'
order by timestamp desc
limit 1000;
```

Supabase keeps logs for 1 day on the Free plan and 7 days on Pro.

## What is logged

| `type` | Meaning |
|---|---|
| `error`, `unhandled_rejection` | Something in the page's code failed |
| `request_failed` | A data request failed, timed out or could not connect, or a file did not load |
| `freeze` | The page was blocked for more than 2 seconds |
| `data_stale` | Train data is over 90 seconds old, or the market list has not loaded for 90 seconds |
| `data_missing` | A train feed arrived without a time on it |
| `odds_missing` | The board had no usable odds for over 10 seconds. The normal gap between batches is 2 to 3.5 seconds |

Each event has the time, page, type, message, browser, device type, app version and how many times it repeated. Some also have
`seconds`. `clock_off_seconds` means the rider's clock is wrong, which can make good data look old.

The app version is the `?v=` label on `live-preview.js` in `index.html`.

**Never logged:** emails, names, passwords, tokens, location, or anything after `?` in an address. Messages are cleaned in the
browser and again on the server. The function uses the visitor's IP address in memory to limit abuse and never writes it to these events.

## Health check

`https://jxymdjkzbjntfbbyjdfa.supabase.co/functions/v1/site-log` (works once deployed)

It returns code 200 when all is well and 503 when not. It shows whether the site is up, the age of the oldest train feed and
whether odds are current. The answer is shared for 30 seconds. The pricing engine's own data age is not included, because that
needs a database change.

## Turn it off

- **At once, without changing the site:** set the Supabase function secret `SITE_LOG_ENABLED` to `false`. The health check keeps working.
- **On the site:** in `index.html`, change `data-enabled="true"` to `data-enabled="false"` on the `error-log.js` line.

## Limits

- Repeats are grouped. A visit sends at most 30 events, and 10 in one request.
- The function accepts 30 requests a minute from one address and 80 events every 10 seconds. Supabase may run several copies, each
  with its own count, so this slows abuse but is not a hard limit.
- If sending fails twice, logging stops for that visit.
- If a rider closes the page while it is frozen, that freeze is not recorded. The same goes for problems while offline.
- Freeze timing is exact in Chrome and Edge, and accurate to about half a second in Safari and Firefox.

## Test locally

Needs Node 22.18 or later and no packages.

```bash
node --test tests/*.test.js
node tests/local-site.mjs
```

If port 8000 is busy, set `PORT` to another number first. Open http://localhost:8000/?live=1&test=1&sxlog=1. Events are printed in the terminal. Without `sxlog=1`, logging is off on localhost.

## Deploy (after approval)

1. `supabase functions deploy site-log --project-ref jxymdjkzbjntfbbyjdfa`. `supabase/config.toml` lets it accept reports from signed-out visitors.
2. Open the health check and confirm it answers.
3. Release the site. If the site goes first, reports fail quietly and riders notice nothing.
