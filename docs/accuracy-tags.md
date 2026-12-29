# Next trains and MTA accuracy

**Status:** built on the branch `ben-accuracy-tags`. Not live, and nothing has been changed in the live database.

## What players see on a saved commute

Each leg of a saved commute has a column beside its map (above the map on a phone) with the next three trains at the
station where they board:

- **When it comes**: "Arriving now", "Next train 6 min", "2nd train 14 min". A leg that starts at a line's first station
  says "Leaves in". The minutes come from the MTA feed the page already downloads, and count down between downloads.
- **"Not confirmed yet"** when the MTA hasn't assigned a train to the trip and it is close: under 10 minutes away on lines
  1-7, or under 3 minutes at a line's first station and on every lettered line. How often a train with nobody assigned
  was never seen arriving:

  | Minutes away | Lines 1-7 (December 2-26) | Lettered lines (December 15-27) |
  |---|---|---|
  | 5-10 | 34% | 7% |
  | 2-5 | 50% | 9% |
  | 0-2 | 55% | 22% |

  At first stations on lines 1-7 it was only 5-10% at 5-10 minutes away (6 days checked).
- **Accuracy**: a percentage beside each train, under "Right within 2 min". It changes as the train gets closer. One
  sentence per commute explains it: "96% means: when the MTA said the 2 train was under 2 min away from here, it came
  within 2 minutes of that time 96 times out of 100." The last 7 days and the latest day are under "More about these
  percentages". Lines 1-7 are measured from December 2, 2026 and lettered lines from December 15. All of this is hidden
  unless the address has `?tags=1`.

Why 2 minutes: within 1 minute is stricter than riders care about, and within 5 minutes nearly every train passes
(96-99%), so the number would say very little.

The percentages are about the MTA's estimates. They are not the game's odds and don't change them. None of this appears
on market cards or tickets, because it could affect the game's odds.

## What players see on a market page

One extra row in **Line history**, also hidden unless the address has `?tags=1`: "MTA arrival estimates · December 2026", with
the whole line's score for trains 5-10 minutes away and the days it covers. It uses the same month as the MTA numbers above it
when we have that month, otherwise our newest. When months match, "Recent months" gets a column for it too.

- **Whole line only, on purpose.** Some stations are off in the same direction nearly every time, so a station score could hint
  at the winning side.
- **Before showing it to everyone,** check that the odds already allow for stations where trains usually come early or late.
  The code that sets the odds isn't in this repo.
- The shuttles have no score. If the score is missing or slow, the card looks the way it did before.

## How it works

| Part | Job |
|---|---|
| `next-trains.js` | Picks the trains, reads the assigned flag, words the rows. No page or network code |
| `live-preview.js` | Passes it the feed, and asks for the tags once an hour |
| `live-market-ui.js`, `.css` | Draw the list |
| `market-context.js` | Draws Line history, with the monthly score |
| `migrations/0056_accuracy_tags.sql` | One table and three functions. Players read station scores, players and guests read the monthly line scores, and only the server role replaces them |

The feed library drops the MTA's own fields, so `readAssigned` reads the flag from the raw feed. If it can't, no label is
shown. If the tags are missing or slow, the trains show without them.

A station needs 750 matched trains over 5 days, both for "all days" and for the last 7 complete days. A whole line needs
750 on its last complete day, or 750 over 5 days for a month. The database refuses anything below that.

`publish.py` also leaves out a number when fewer than 80% of its predicted trains could be followed to a real arrival.
This mostly affects southbound D trains in the Bronx, which often change ID at Bedford Park Blvd, and the Franklin Av
shuttle, which often runs with no train listed.

It also leaves out a number that the 30-second question below could move by more than 10 points: 145 of the 2,597
all-days station scores on lines 1-7 and the L, and 99 of the weekly ones.

The numbers come from `publish.py` in Ben's separate accuracy project, which measures the saved feed files.

## The 30-second question

On lines 1-7 and the L, the feed says a train has stopped up to 30 seconds before the MTA's own arrival time. We don't know
which one matches the real train. Most 2-minute scores barely change either way, and the ones that would are left out.

**Time about 20 real trains** to settle it. Start with Clark St, Wall St and Nevins St. Afterwards, remove `settled` from
`publish.py`, and shift the measured arrivals if they turn out to be early.

## Going live

1. Run `migrations/0056_accuracy_tags.sql` in Supabase.
2. Put the Supabase address and secret key in the accuracy project's `.env`, never in this repo. Run `publish.py`, check
   the counts, then run `publish.py --send`.
3. Open a saved commute and a market page with `?tags=1` and check the numbers.
4. To show the percentages to everyone, first settle the odds question under "What players see on a market page". Then
   remove the `?tags=1` condition (`showAccuracy`) in `live-preview.js`. This is the team's decision. It doesn't have to
   wait for the timing check, because the scores in doubt are left out.

To undo it, remove the `next-trains.js` line from `index.html` and set `lineScores` to `null` in `live-preview.js`. Both screens
then work as they did before. To remove the data too:

```sql
DROP FUNCTION public.get_accuracy_tags(text[]);
DROP FUNCTION public.get_line_accuracy(text);
DROP FUNCTION public.replace_accuracy_tags(jsonb);
DROP TABLE public.accuracy_tags;
```

## Tests

- `node --test tests/*.test.js`
- `tests/accuracy-tags.sql` checks who can read and write. Run it on a **local** Postgres after the migration.
