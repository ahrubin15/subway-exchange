# Prompt: save commutes to player accounts

## Goal

A signed-in player saves a commute once and sees it on every device. Today commutes live only in one browser
(`commutes.js`, localStorage). Move them to Supabase without breaking anything that works now.

## Follow the existing backend rules

- Browsers never touch tables. They call `SECURITY DEFINER` functions in `public`, with `search_path = pg_catalog, pg_temp`.
- The server works out the player from `auth.uid()`. The client never sends a player ID.
- Revoke everything from `PUBLIC`, `anon` and `authenticated`, then grant `EXECUTE` to `authenticated` only.
- One numbered migration in one transaction. Change no existing table or function: production has newer migrations than this repo.

## Database

Table `public.saved_commutes`: player, commute ID (made by the client, so a retry cannot create a duplicate), name, legs
(JSON, same shape as `commutes.js`), and timestamps. Row level security on, with no policies. Rows go when the player goes.

| Function | Does |
|---|---|
| `get_my_commutes()` | Lists the caller's commutes, oldest first |
| `save_my_commute(p_commute_id, p_name, p_legs)` | Adds or replaces one |
| `delete_my_commute(p_commute_id)` | Removes one; fine if it is already gone |

The server enforces: a signed-in player, 6 commutes (even when two devices save at once), a name of 1 to 24 characters,
1 to 4 trains, and well-formed lines and station IDs. Whether trains really connect stays in `commutes.js`, which checks
every commute it loads, so a schedule update does not need a migration.

## Website

1. Show the browser's copy at once, then load the account's copy. The account wins.
2. First time on a browser, upload the commutes already saved there. Do this once, so one deleted elsewhere stays deleted.
3. Add, edit, switch direction and remove wait for the server. If it fails, say so and keep what the player typed.
4. If the functions do not exist yet, keep saving in the browser as today. The site and the database can then be released in either order.
5. Check again every 5 minutes, and 30 seconds after a failure. Run one operation at a time so an old reply cannot undo a new save.
6. Give local test mode a pretend version. It must never write to the real database.
7. Privacy page: commutes are now account data, because they can hint at where someone lives and works.

## Done when

- The migration runs on a real Postgres on top of the repo's schema, and tests show one player cannot read, change or
  delete another's commutes, signed-out callers are refused, and the limit holds when saves race.
- Unit tests cover first upload, two devices, failures, retries and a missing backend.
- Browser tests pass for the old flow and for two devices on one account.
- Nothing has been run on the production database without the owner's go-ahead.

## Undo

`DROP FUNCTION public.get_my_commutes(), public.save_my_commute(uuid, text, jsonb), public.delete_my_commute(uuid); DROP TABLE public.saved_commutes; DROP FUNCTION internal.valid_commute_legs(jsonb);`
The site then goes back to saving in the browser.
