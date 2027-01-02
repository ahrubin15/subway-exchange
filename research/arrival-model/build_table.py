"""STEP 1. Build the training table from the saved feed files.

    python build_table.py             # the training days in settings.json
    python build_table.py --rebuild   # the same, ignoring days already built

A day here is the MTA's service day: the date a trip belongs to, even after midnight. A train is never split in two.
Each finished day is kept in data/days/, so a stopped run picks up where it left off. Then the checks run.
"""
import argparse
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

import common
from common import A, DATA, feed
from features import FEATURES, Watcher

TABLE = DATA / "table.parquet"
BEFORE = 3600           # files start at 11 PM the night before ...
AFTER = 5 * 3600        # ... and go on to 5 AM the morning after, for trips that cross midnight
OK, MISSING = "ok", "missing"


def service_bounds(day):
    start, end = A.day_bounds(day)
    return start - BEFORE, end + AFTER


def doubt(row, trip, times):
    """Why a measured arrival shouldn't be trusted, or ''."""
    if row["group"] == A.ID_CHANGED:
        return "trip ID changed on the way"
    vts, seen = trip.stopped[row["stop_id"]][:2]
    if vts < row["made"] - 30:
        return "stop time is before the prediction"
    if seen - vts > 120:
        return "stop time was already old when first shown"
    i = np.searchsorted(times, seen)
    if i and times[i] - times[i - 1] > A.GAP:
        return "no feed files just before it stopped"
    order = list(dict.fromkeys(s for stops, _, _ in trip.lists for s in stops))
    if row["stop_id"] in order:
        at = order.index(row["stop_id"])
        here = [(order.index(s), x[0]) for s, x in trip.stopped.items() if s in order]
        if any((i < at and v > vts) or (i > at and v < vts) for i, v in here):
            return "stations reported out of order"
    return ""


def build_day(day):
    """One service day, as a table without the usual-miss columns."""
    line = common.SETTINGS["line"]
    watcher, load = Watcher(line), feed.load

    def load_and_watch(path):       # A.track reads every file once; the watcher looks at the same file as it goes by
        loaded = load(path)
        watcher.see(loaded)
        return loaded

    files = feed.files_between(*service_bounds(day))
    if not files:
        raise RuntimeError(f"{day}: no saved feed files")
    feed.load = load_and_watch
    try:
        trips, times, problems = A.track(files, {line}, workers=0)
    finally:
        feed.load = load
    links = A.find_links(trips)
    # Ask the accuracy project what happened to OUR predictions, by its own rules.
    for t in trips.values():
        t.best = {}
    for r in watcher.rows:
        trips[r["key"]].best[r["stop_id"], r["minutes_away"]] = (0, r["made"], r["predicted"], r["assigned"], r["source_file"])
    found = {}
    for o in A.classify(trips, links, times):
        key = (o["start_date"], o["trip_id"]) + ((o["same_id_number"],) if o["same_id_number"] > 1 else ())
        found[key, o["stop_id"], o["minutes_away"]] = o
    rows = []
    for r in watcher.rows:
        if r["key"][0] != day.replace("-", ""):
            continue
        o = found[r["key"], r["stop_id"], r["minutes_away"]]
        why = "" if o["actual"] is None else doubt(dict(o, made=r["made"]), trips[r["key"]], times)
        status = MISSING if o["actual"] is None else why or OK
        rows.append(dict(service_day=day, trip_id=o["trip_id"], same_id_number=o["same_id_number"], train_id=o["train_id"],
                         **{k: v for k, v in r.items() if k not in ("key", "source_file")},
                         outcome=o["group"], detail=o["detail"], arrival_status=status, actual=o["actual"],
                         miss_s=o["error"] if status == OK else None, arrival_seen=o["evidence_time"],
                         # how much later the MTA's own arrival time was than the first "stopped" report
                         mta_minus_stop_s=mta_gap(trips[r["key"]], r["stop_id"]), source_file=o["source_file"]))
    t = pd.DataFrame(rows)
    numbers = [c for c in FEATURES if c in t and c not in ("stop_id", "direction")]
    t[[*numbers, "actual", "miss_s", "mta_minus_stop_s"]] = t[[*numbers, "actual", "miss_s", "mta_minus_stop_s"]].astype(float)
    info = dict(day=day, files=len(files), unreadable=len(problems), gaps=int((np.diff(times) > A.GAP).sum()),
                longest_gap=int(np.diff([service_bounds(day)[0], *times, service_bounds(day)[1]]).max()), readings=len(times))
    return t, info


def mta_gap(trip, stop):
    hit = trip.stopped.get(stop)
    return hit[3] - hit[0] if hit and hit[3] else None


def save_day(day):
    t, info = build_day(day)
    path = DATA / "days" / f"{day}.parquet"
    part = path.with_suffix(f".{os.getpid()}.part")
    t.to_parquet(part)
    path.with_suffix(".json").write_text(json.dumps(info))
    part.replace(path)
    return info


def is_full(day):
    """At least 99% of the half-minute readings, and no pause over 10 minutes, as in the accuracy project.
    Readings are counted by the feed's own clock: a frozen feed still gets saved every 30 seconds."""
    start, end = service_bounds(day)
    info = json.loads((DATA / "days" / f"{day}.json").read_text())
    return info["readings"] >= 0.99 * (end - start) / 30 and info["longest_gap"] <= 600


def add_usual_miss(t):
    """Average miss at the same stop and range on earlier days only.

    Cut-off: trains that had arrived by 11 PM the night before. The day's first predictions come after that."""
    t = t.drop(columns=["usual_miss_s", "usual_miss_n"], errors="ignore").reset_index(drop=True)
    t["usual_miss_s"], t["usual_miss_n"] = np.nan, 0.0
    good = t[t.arrival_status == OK]
    for day, rows in t.groupby("service_day"):
        past = good[good.arrival_seen < service_bounds(day)[0]]
        usual = past.groupby(["stop_id", "minutes_away"]).miss_s.agg(["mean", "size"])
        mine = usual.reindex(pd.MultiIndex.from_frame(rows[["stop_id", "minutes_away"]]))
        t.loc[rows.index, "usual_miss_s"] = mine["mean"].to_numpy()
        t.loc[rows.index, "usual_miss_n"] = mine["size"].fillna(0).to_numpy()
    return t


def build(days, rebuild=False, table=TABLE):
    (DATA / "days").mkdir(parents=True, exist_ok=True)
    todo = [d for d in days if rebuild or not (DATA / "days" / f"{d}.parquet").exists()]
    workers = max(1, min(len(todo), (os.cpu_count() or 4) - 4, 11))
    print(f"{len(todo)} days to build, {workers} at a time", flush=True)
    if todo:
        with ProcessPoolExecutor(workers) as pool:
            for info in pool.map(save_day, todo):
                print(info, flush=True)
    t = pd.concat([pd.read_parquet(DATA / "days" / f"{d}.parquet") for d in days], ignore_index=True)
    t = add_usual_miss(t).sort_values(["made", "trip_id", "stop_id"], ignore_index=True)
    t.to_parquet(table)
    print(f"{table.name}: {len(t):,} rows", flush=True)
    return t


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--rebuild", action="store_true")
    start = time.time()
    build(common.train_days(), p.parse_args().rebuild)
    print(f"built in {time.time() - start:.0f} s", flush=True)
    import checks
    import summary
    summary.main()
    sys.exit(checks.main())
