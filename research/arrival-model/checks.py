"""Automatic checks on the training table. `python checks.py` exits with 1 if any check fails.

The main one: cut the real feed files off at a moment, rebuild the rows, and compare with the full run. If any column
used something from after its prediction was made, the two would differ.
"""
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

import build_table as B
import common
from common import A, feed
from features import FEATURES, Watcher

LIVE = [f for f in FEATURES if not f.startswith("usual_")]      # columns worked out from the feed
KEY = ["service_day", "trip_id", "same_id_number", "stop_id", "minutes_away"]
# (day, hour the files start, minutes read, minutes kept in the cut runs): rush hour, midday, midnight
WINDOWS = [(1, 7.5, 50, (20, 35)), (-1, 13, 50, (25, 40)), (4, 23.5, 60, (25, 45))]


def watch(files):
    w = Watcher(common.SETTINGS["line"])
    for f in files:
        w.see(feed.load(f))
    return w.rows


def cut_off(window):
    """Rows from a full run and from cut runs must match on every row made before the cut."""
    which, hour, minutes, cuts = window
    day = common.train_days()[which]
    start = A.day_bounds(day)[0] + hour * 3600
    files = feed.files_between(start, start + minutes * 60)
    full, wrong, compared = watch(files), [], 0
    for cut in cuts:
        part = [f for f in files if feed.file_time(f) < start + cut * 60]
        rows = watch(part)
        last = max(r["made"] for r in rows)
        same = [r for r in full if r["made"] <= last]
        compared += len(rows)
        if same != rows:
            wrong.append(f"{day} {hour}h cut at {cut} min")
    return compared, wrong


def from_raw(rows):
    """Read each sampled row's own feed file with nothing else, and compare what it says."""
    wrong = []
    for r in rows:
        _, _, ts, trips = feed.load(common.ACCURACY / "cache" / r["source_file"])
        said = [a for (d, tid, _), t in trips.items() if d == r["service_day"].replace("-", "") and tid == r["trip_id"]
                for s, a, _ in t["stops"] or () if s == r["stop_id"]]
        if ts != r["made"] or r["predicted"] not in said:
            wrong.append(f"{r['trip_id']} at {r['stop_id']}")
    return wrong


def usual_miss(t):
    """Redo the usual miss by hand for a sample, then scramble a day's arrivals: nothing up to that day may move."""
    wrong = []
    good = t[t.arrival_status == B.OK]
    for r in t.sample(150, random_state=1).itertuples():
        past = good[(good.stop_id == r.stop_id) & (good.minutes_away == r.minutes_away)
                    & (good.arrival_seen < A.day_bounds(r.service_day)[0] - 3600) & (good.service_day < r.service_day)]
        if len(past) != r.usual_miss_n or (len(past) and abs(past.miss_s.mean() - r.usual_miss_s) > 1e-6):
            wrong.append(f"{r.service_day} {r.stop_id}")
    days = sorted(t.service_day.unique())
    day = days[len(days) // 2]
    fake = t.copy()
    fake.loc[fake.service_day >= day, "miss_s"] += 10_000
    cols, upto = ["usual_miss_s", "usual_miss_n"], t.service_day <= day
    if not B.add_usual_miss(fake)[cols][upto.to_numpy()].equals(t[cols][upto].reset_index(drop=True).set_axis(t.index[upto])):
        wrong.append("later arrivals change earlier averages")
    return wrong


def against_project(t, day):
    """Same train, same stop: our arrival time must equal the accuracy project's saved one."""
    p = pd.read_csv(common.ACCURACY / "out" / "predictions" / f"{day}.csv.gz", dtype=str, keep_default_na=False,
                    usecols=["line", "service_date", "trip_id", "same_id_number", "stop_id", "actual_arrival", "group"])
    p = p[(p.line == common.SETTINGS["line"]) & (p.group == A.MATCHED) & (p.service_date == day.replace("-", ""))]
    p = p.drop_duplicates(["trip_id", "same_id_number", "stop_id"])
    mine = t[(t.service_day == day) & (t.outcome == A.MATCHED)].drop_duplicates(["trip_id", "same_id_number", "stop_id"])
    mine = mine.assign(same_id_number=mine.same_id_number.astype(str))
    both = mine.merge(p, on=["trip_id", "same_id_number", "stop_id"])
    ours = pd.to_datetime(both.actual, unit="s", utc=True).dt.tz_convert(A.NY).dt.strftime("%Y-%m-%d %H:%M:%S")
    return len(both), int((ours != both.actual_arrival).sum()), len(mine)


def main():
    t = pd.read_parquet(B.TABLE)
    days = common.train_days()
    results = []
    check = lambda name, ok, note="": results.append((name, bool(ok), note))
    sample = t.sample(200, random_state=2)[["service_day", "trip_id", "stop_id", "made", "predicted", "source_file"]].to_dict("records")
    with ProcessPoolExecutor(8) as pool:
        cuts = [pool.submit(cut_off, w) for w in WINDOWS]
        raws = [pool.submit(from_raw, sample[i::2]) for i in range(2)]
        same = [pool.submit(against_project, t[t.service_day == d], d) for d in (days[1], days[10], days[-2])]
        compared = sum(c.result()[0] for c in cuts)
        bad = [x for c in cuts for x in c.result()[1]]
        check("Cutting off the future changes no column", compared > 1000 and not bad, f"{compared:,} rows rebuilt {bad or ''}")
        bad = [x for r in raws for x in r.result()]
        check("Time and prediction match the raw file", not bad, f"200 rows {bad[:3] or ''}")
        n, off, mine = (sum(x) for x in zip(*(s.result() for s in same)))
        check("Arrival times equal the accuracy project's", off == 0 and n > 0.9 * mine, f"{n:,} of {mine:,} arrivals compared on 3 days, {off} differ")
    bad = usual_miss(t)
    check("Usual miss uses earlier days only", not bad, str(bad[:3] or "150 rows redone by hand, and a scrambled copy"))
    check("One row per prediction", not t.duplicated(KEY).any())
    check("Only the training days are in the table", set(t.service_day) == set(days), f"{days[0]} to {days[-1]}")
    check("Rows are made after the usual-miss cut-off", all(g.made.min() >= B.service_bounds(d)[0] for d, g in t.groupby("service_day")))
    check("Last train's miss was already known", (t.last_train_age_s.dropna() >= 0).all())
    ok = t.arrival_status == B.OK
    check("Miss = actual minus predicted, only when trusted", (t.miss_s[ok] == (t.actual - t.predicted)[ok]).all() and t.miss_s[~ok].isna().all())
    check("Every arrival was seen after its prediction", (t.arrival_seen[ok] > t.made[ok]).all())
    answers = {"actual", "miss_s", "outcome", "detail", "arrival_status", "arrival_seen", "mta_minus_stop_s"}
    check("No answer column is in the model's list", not answers & set(FEATURES))
    strong = t.loc[ok, [f for f in FEATURES if f not in ("stop_id", "direction")]].corrwith(t.miss_s[ok]).abs().max()
    check("No column is suspiciously close to the answer", strong < 0.9, f"strongest link {strong:.2f} out of 1")
    for name, passed, note in results:
        print(f"{'PASS' if passed else 'FAIL'}  {name}  {note}")
    return 0 if all(r[1] for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
