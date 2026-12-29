# Setting up MTA accuracy for real

Follow these steps to put the accuracy scores on the live site. **Nothing here has been done yet.** What the feature does
and why is in [accuracy-tags.md](accuracy-tags.md).

| Step | Who | Reversible? |
|---|---|---|
| 1. Create the table | Alli, in Supabase | Yes |
| 2. Make a key for the uploads | Alli, then Ben | Yes |
| 3. Catch up on missing days | Ben | Yes |
| 4. Send the scores | Ben | Yes |
| 5. Check on your own computer | Ben | Nothing changes |
| 6. Put the branch live | Alli | Yes |
| 7. Refresh every night | Ben | Yes |
| 8. Show the percentages to everyone | The team | Yes |

Go in order. Players see nothing new until step 6.

## Before you start

Agree on these first:

- [ ] **The odds.** Do they already allow for stations where trains usually come early or late? The code that sets them is in
      Cloudflare, not in this repo. If they don't, the percentages could help players pick. **Don't do step 8 until this is answered.**
- [ ] **What players see at step 6.** The next three trains and the "Not confirmed yet" label show to everyone as soon as the
      branch is live. Only the percentages stay hidden.
- [ ] **Where the nightly refresh runs.** This guide uses Ben's computer. It costs nothing, but the computer has to be on.
- [ ] **Lettered lines.** Their recording stops on January 18, 2027 at 7 PM New York time, and Cloudflare deletes each file after 30
      days. If the date isn't extended, their scores stop updating.

Steps 2, 3, 4 and 7 use the `mta-accuracy` folder on Ben's computer, which isn't in this repo. **Open PowerShell in that folder** for
every command in steps 3, 4 and 7.

## Step 1. Create the table (Alli)

In Supabase, open the **SQL Editor**.

1. Check that the table isn't there yet. This should say `NULL`:

   ```sql
   SELECT to_regclass('public.accuracy_tags') AS already_there;
   ```

2. Paste in all of [`migrations/0056_accuracy_tags.sql`](../migrations/0056_accuracy_tags.sql) and run it. It adds one table and
   three functions, and changes nothing that exists. It doesn't need 0053, 0054 or 0055.

3. Check who can do what:

   ```sql
   SELECT has_table_privilege('anon', 'public.accuracy_tags', 'SELECT') AS guests_read_table,
          has_table_privilege('authenticated', 'public.accuracy_tags', 'SELECT') AS players_read_table,
          has_function_privilege('anon', 'public.replace_accuracy_tags(jsonb)', 'EXECUTE') AS guests_replace,
          has_function_privilege('authenticated', 'public.replace_accuracy_tags(jsonb)', 'EXECUTE') AS players_replace,
          has_function_privilege('anon', 'public.get_line_accuracy(text)', 'EXECUTE') AS guests_read_lines,
          has_function_privilege('authenticated', 'public.get_accuracy_tags(text[])', 'EXECUTE') AS players_read_stations;
   ```

   **The first four must be `false` and the last two `true`.** If not, stop and undo step 1 (see the end).

## Step 2. Make a key for the uploads (Alli, then Ben)

**This key can read and change the whole database.** Never put it in this repo, the website, a chat or an email.

1. **Alli:** in Supabase, open **Settings > API Keys > Publishable and secret API keys** and create a new **secret** key called
   `accuracy_upload`. With its own key, the uploads can be cut off later without breaking anything else.
2. **Alli:** send it to Ben through a password manager.
3. **Ben:** add these two lines to the `.env` file in the `mta-accuracy` folder, below the two that are there:

   ```
   SUPABASE_URL=https://jxymdjkzbjntfbbyjdfa.supabase.co
   SUPABASE_SECRET_KEY=the key from Alli
   ```

## Step 3. Catch up on missing days (Ben)

```powershell
.venv\Scripts\python publish.py
```

This only prints what would be sent, with the dates covered. Then run each missing day, oldest first:

```powershell
.venv\Scripts\python daily.py --groups 1-7 lettered --day 2026-12-28
```

- It only reads from Cloudflare. One day of every line is about 23,000 files and takes 5 to 6 minutes.
- As of December 29, 2026, lines 1-7 are measured through December 26 and the lettered lines through December 27.
- **"NOT COMPLETE" isn't an error.** That day had a gap of over 10 minutes, so it's left out of the scores on purpose. Expect it
  for December 27 and 28 on lines 1-7: the saved feed was stuck from 1:36 to 6:08 AM on December 28. Our files kept
  arriving on time, so the cause is most likely on the MTA's side.

## Step 4. Send the scores (Ben)

```powershell
.venv\Scripts\python publish.py
.venv\Scripts\python publish.py --send
```

The first line is the preview. Expect about 10,000 scores. The second one should end with `sent ... tags`.

**Check it** in the Supabase SQL Editor. There should be four rows, and the counts should match the preview:

```sql
SELECT scope, count(*) AS scores, max(last_day) AS newest_day, max(updated_at) AS sent_at
FROM public.accuracy_tags GROUP BY scope ORDER BY scope;
```

Sending replaces every score at once. If anything is wrong with the upload, the old scores stay.

## Step 5. Check on your own computer (Ben)

In the folder with this branch:

```powershell
node tests/local-site.mjs
```

It needs a recent version of Node. Version 24 works.

Open **http://localhost:8000/?live=1&tags=1**. Without `test=1` in the address, this uses the **real** site data, so don't place
picks you don't mean.

- [ ] **Market page, signed out:** open a market. Line history has a row called "MTA arrival estimates".
- [ ] **Saved commute, signed in:** each leg lists the next trains with a percentage. Sign in with email, because Google sign-in may
      not return to a local address.
- [ ] **Compare one number** with the database. For the 1 line:

  ```sql
  SELECT * FROM public.get_line_accuracy('1');
  ```

- [ ] **Remove `&tags=1`** and reload. The percentages should be gone.

Press **Ctrl+C** in PowerShell to stop the local site.

## Step 6. Put the branch live (Alli)

1. Open a pull request from `ben-accuracy-tags` into `claude/dev-ready`, review it and merge it.
2. The feature goes live when `claude/dev-ready` is merged into `main`, because the live site is published from `main`. **That also
   releases the whole redesign**, which was 28 commits ahead of `main` on December 29.
3. A few minutes later, repeat the step 5 checks at **https://subwayexchange.com/?live=1&tags=1**.

## Step 7. Refresh every night (Ben)

**First, run the nightly command once by hand** and read what it wrote:

```powershell
cmd /c "(.venv\Scripts\python.exe daily.py --groups 1-7 lettered & .venv\Scripts\python.exe publish.py --send) > out\refresh.log 2>&1"
Get-Content out\refresh.log
```

The last line should be `sent ... tags`. Then schedule it for 5 AM. Yesterday's data isn't ready before 3:02 AM New York time.

```powershell
$folder = (Get-Location).Path      # must be the mta-accuracy folder
$run = '/c "(.venv\Scripts\python.exe daily.py --groups 1-7 lettered & .venv\Scripts\python.exe publish.py --send) > out\refresh.log 2>&1"'
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $run -WorkingDirectory $folder
$time = New-ScheduledTaskTrigger -Daily -At 5am
$rules = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName "MTA accuracy refresh" -Action $action -Trigger $time -Settings $rules
```

**Try it now,** wait for it to finish, then check the result. `0` means the scores were sent, and `267009`
means it's still running:

```powershell
Start-ScheduledTask -TaskName "MTA accuracy refresh"
Get-ScheduledTaskInfo -TaskName "MTA accuracy refresh" | Select-Object LastRunTime, LastTaskResult, NextRunTime
```

- Ben has to be signed in to Windows. A locked screen is fine. A black window appears while it runs.
- If the computer is off at 5 AM, it runs when the computer is next on. It only measures **yesterday**, so after more than one day
  off, do step 3 for the missed days.
- `0` doesn't prove that yesterday was added, only that scores were sent. **So once a week, check how fresh each line is:**

  ```sql
  SELECT last_day, string_agg(DISTINCT line, ' ' ORDER BY line) AS lines
  FROM public.accuracy_tags WHERE scope = 'YESTERDAY' GROUP BY last_day ORDER BY last_day;
  ```

  Every line should be from the last few days. A line can be a day or two behind after a "NOT COMPLETE" day. If one is further
  behind, `out\refresh.log` says why.

## Step 8. Show the percentages to everyone (the team)

**Only after the odds question is settled.**

1. In `live-preview.js`, change

   ```js
   const showAccuracy=new URLSearchParams(location.search).get('tags')==='1';
   ```

   to

   ```js
   const showAccuracy=true;
   ```

2. In `index.html`, change the number at the end of `live-preview.js?v=next-trains-2`, for example to `next-trains-3`. Otherwise
   returning players may keep the old file for a while.
3. Run `node --test tests/*.test.js`, then release it like step 6.

## If something goes wrong

| What you see | What to do |
|---|---|
| `relation "accuracy_tags" already exists` | Step 1 was already done. Nothing changed. Go to the step 1 check |
| `nothing sent: put SUPABASE_URL and SUPABASE_SECRET_KEY in .env` | Step 2 isn't finished |
| `the database refused the upload (401)` or `(403)` | Wrong key. It must be the **secret** key, not the publishable one |
| `the database refused the upload (404)` | Step 1 hasn't been done in this database |
| `no clear answer from the database` | Run it again. It's safe to repeat |
| `the key in .env can't read the bucket` | The Cloudflare key expired or was removed. The README in `mta-accuracy` says how to make a new one |
| `isn't finished yet` | Too early. Run it after the time it shows |
| `NOT COMPLETE` | That day has a gap and is left out. Nothing to fix |
| No percentages on the site | Check for `&tags=1`, then run the step 4 check. Quiet stations and the shuttles have fewer scores or none |
| **The key leaked** | Alli deletes `accuracy_upload` in Supabase straight away and makes a new one. Nothing else uses it |

## Undo

Take back only what you need, in this order:

1. **Hide the percentages:** reverse the step 8 change.
2. **Stop the nightly refresh:** `Unregister-ScheduledTask -TaskName "MTA accuracy refresh"`
3. **Remove it from the site:** in `index.html`, delete the `next-trains.js` line. In `live-preview.js`, set `lineScores` to `null`. Both
   screens then work as they did before.
4. **Remove the data.** The site keeps working without it:

   ```sql
   BEGIN;
   DROP FUNCTION public.get_accuracy_tags(text[]);
   DROP FUNCTION public.get_line_accuracy(text);
   DROP FUNCTION public.replace_accuracy_tags(jsonb);
   DROP TABLE public.accuracy_tags;
   COMMIT;
   ```

5. **Delete the key** `accuracy_upload` in Supabase.

## What was tested

On December 29, 2026:

- **Really run, in a separate copy:** the step 3 commands for December 27 and 28 with real files from Cloudflare, and the exact nightly
  command from step 7, sending to a stand-in database. A failed upload was reported as a failure.
- **On a local test database:** every SQL command here, including running step 1 twice, the undo, and step 1 again afterwards.
- **On copies of the site:** the step 8 change, with all 59 tests passing and the score showing without `?tags=1`, and undo step 3.
- **Built but not switched on:** the step 7 schedule.
- **Not tested:** anything in the real Supabase project, and the live site.
