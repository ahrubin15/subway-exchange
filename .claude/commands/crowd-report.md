---
description: Refresh the bets, run the crowd test and write a half-page summary
allowed-tools: Read, Bash(python research/crowd-wisdom/run.py:*), Bash(python research/crowd-wisdom/check_summary.py:*), PowerShell(python research/crowd-wisdom/run.py:*), PowerShell(python research/crowd-wisdom/check_summary.py:*)
---

Run the crowd-wisdom test and summarize it. Work from the top folder of this repo.

1. Read `research/crowd-wisdom/export.sql` and run it exactly as written with the Supabase SQL tool. It only reads. Run no other SQL. Don't repeat, copy or describe the rows it returns.
   If there is no Supabase connection, skip this step, leave out `--from-claude` in step 2, and tell the user the data wasn't refreshed.
2. Run `python research/crowd-wisdom/run.py --from-claude`. It finds the export by itself, even if the result was saved to a file. If it says STOPPED, show the user the message and stop there. Don't edit the data, settings or code to get past it.
3. Read `results.json` in the folder it printed.
4. Write `summary.md` in that same folder, in plain English for someone who hasn't seen the test. Keep it to half a page: no tables, and at most 130 words above the "Limits" list:
   - Start with the verdict, word for word, as the heading, then the reason.
   - How much data there is and how much more a verdict needs.
   - What the numbers show, with and without the founder. Say "0.0012 better" or "0.0012 worse", not plus or minus: a positive `improvement` means adding picks made the forecast better.
   - What changed since the last run. If `settings_changed` isn't empty, say that the rules changed and which ones.
   - A "Limits" list with every item in `limits`, copied word for word.
5. Run `python research/crowd-wisdom/check_summary.py <that folder>`. If it finds a problem, fix the summary and run it again.
6. Show the user the summary and where `report.html` is.

Rules for the summary:
- Use only numbers that are in `results.json`. Rounding is fine. Don't work out new ones.
- Don't soften, strengthen or explain away the verdict. If it is "Not enough data", don't hint at which way it might go.
- Never include market IDs, player numbers or individual bets.
- Don't commit, push or change any other file.
