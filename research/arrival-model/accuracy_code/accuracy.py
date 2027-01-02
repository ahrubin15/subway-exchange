"""Measure MTA arrival predictions, one New York day at a time.

    python accuracy.py --days 2026-12-08 2026-12-12
    python accuracy.py --days 2026-12-22 --groups ace bdfm nqrw g jz l     # lettered lines, or --groups lettered

Reads only ./cache. Each day gets its own files, which are replaced (never added to) if the day is run again:
    out/predictions/DAY.csv.gz   one row per prediction
    out/daily/DAY.csv            counts and sums for that day
    out/daily/DAY.json           what was read, and whether the day is complete
Then the accuracy tags are rebuilt from every complete day. Lettered lines go in out/lettered/, one folder per feed.
"""
import argparse
import gzip
import json
import os
from concurrent.futures import ProcessPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

import analyze as A
import feed
from feed import NUMBERED

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
LINES = list("1234567")
MIN_SAMPLE = 750                 # matched trains a tag needs before it shows a number
MIN_DAYS = 5                     # different days it needs as well
NOT_ENOUGH = "not enough data"
UNKNOWN = "unknown station"
HOLIDAYS = {date(2026, 12, 24), date(2026, 12, 25), date(2026, 12, 31), date(2027, 1, 1)}
PERIODS = [("overnight", 0, 6), ("morning rush", 6, 10), ("midday", 10, 16),
           ("evening rush", 16, 20), ("evening", 20, 24)]
RANGE_NAMES = [r[0] for r in A.RANGES]
TAG_KEYS = ["line", "station", "stop_id", "direction", "minutes_away"]
PREDICTION = ["service_date", "trip_id", "same_id_number", "stop_id", "minutes_away"]      # identifies one prediction
GROUP_COLUMN = {A.MATCHED: "matched", A.PASSED: "passed", A.ID_CHANGED: "id_changed", A.OTHER: "explained",
                A.GHOST: "ghost", A.DATA_GAP: "data_gap"}
WITHIN = (1, 2)                  # minutes. The website shows 2; 1 is kept to compare with the first reports
SUMS = [*GROUP_COLUMN.values(), *(f"within_{m}{x}" for m in WITHIN for x in ("", "_if_30s_later")), "sum_error", "sum_abs_error"]


def folder(group=NUMBERED):
    return OUT if group == NUMBERED else OUT / "lettered" / group


def day_type(day):
    d = datetime.strptime(day, "%Y-%m-%d").date()
    return "holiday" if d in HOLIDAYS else "weekend" if d.weekday() >= 5 else "weekday"


def shift(day, n):
    return (datetime.strptime(day, "%Y-%m-%d") + timedelta(days=n)).strftime("%Y-%m-%d")


def period(hour):
    return next(name for name, lo, hi in PERIODS if lo <= hour < hi)


def clock(column):
    """Epoch seconds to New York time text. Each different second is converted once."""
    text = {v: datetime.fromtimestamp(v, A.NY).strftime("%Y-%m-%d %H:%M:%S") for v in column.dropna().unique()}
    return column.map(text).fillna("")


def to_table(rows):
    """Readable table, all times in New York time."""
    r = pd.DataFrame(rows)
    names = pd.read_csv(HERE / "stations.csv", dtype=str).set_index("station_id").name
    made = clock(r.made)
    t = pd.DataFrame(dict(
        day=r.day, day_type=r.day.map({d: day_type(d) for d in r.day.unique()}),
        time_of_day=made.str[11:13].astype(int).map({h: period(h) for h in range(24)}), line=r.line, route=r.route,
        station=r.stop_id.str[:-1].map(names).fillna(UNKNOWN), stop_id=r.stop_id,
        direction=r.direction.map({"N": "northbound", "S": "southbound"}).fillna(r.direction),
        minutes_away=r.minutes_away, prediction_made=made, predicted_arrival=clock(r.predicted),
        actual_arrival=clock(r.actual), error_seconds=r.error.astype("Int64"), group=r.group, detail=r.detail,
        train_assigned=np.where(r.assigned == 1, "yes", "no"), service_date=r.start_date, trip_id=r.trip_id,
        same_id_number=r.same_id_number,       # 2 or more when another train had the same trip ID that day
        train_id=r.train_id, new_trip_id=r.new_trip_id, id_change_evidence=r.link,
        outcome_seen=clock(r.evidence_time), source_file=r.source_file))
    t["_r"] = t.minutes_away.map({n: i for i, n in enumerate(RANGE_NAMES)})
    t = t.sort_values(["prediction_made", "line", "service_date", "trip_id", "same_id_number", "stop_id", "_r"], kind="stable")
    return t.drop(columns="_r").reset_index(drop=True)


def aggregate(t):
    """Counts and sums that can be added up across days."""
    e = t.error_seconds.where(t.group == A.MATCHED).astype(float)
    x = t[["day", "day_type", "time_of_day", *TAG_KEYS]].copy()
    for group, name in GROUP_COLUMN.items():
        x[name] = (t.group == group).astype(int)
    for m in WITHIN:
        x[f"within_{m}"] = (e.abs() <= 60 * m).astype(int)
        x[f"within_{m}_if_30s_later"] = ((e + 30).abs() <= 60 * m).astype(int)
    x["sum_error"], x["sum_abs_error"] = e.fillna(0).astype(int), e.abs().fillna(0).astype(int)
    return x.groupby(["day", "day_type", "time_of_day", *TAG_KEYS], sort=True)[SUMS].sum().reset_index()


def summary(s):
    """Accuracy numbers from added-up counts (a row or a table's column sums)."""
    total = s[list(GROUP_COLUMN.values())].sum(axis=1) if isinstance(s, pd.DataFrame) else sum(s[g] for g in GROUP_COLUMN.values())
    n, checked = s["matched"], total - s["data_gap"]
    with np.errstate(divide="ignore", invalid="ignore"):
        return dict(matched=n, predictions=total, within_1_min=100 * s["within_1"] / n, within_2_min=100 * s["within_2"] / n,
                    avg_error=s["sum_error"] / n, avg_miss=s["sum_abs_error"] / n, ghost=100 * s["ghost"] / checked, match_rate=100 * n / checked,
                    **{f"within_{m}_if_30s_later": 100 * s[f"within_{m}_if_30s_later"] / n for m in WITHIN})


def tags(daily, extra=()):
    """One row per line, station, direction and minutes-away range."""
    g = daily.groupby([*extra, *TAG_KEYS], sort=False)
    s = g[SUMS].sum()
    v = summary(s)
    days = g.day.nunique()
    enough = (v["matched"] >= MIN_SAMPLE) & (days >= MIN_DAYS)
    show = lambda x, nd: x.round(nd).astype(object if nd else "Int64").astype(object).where(enough, NOT_ENOUGH)
    out = pd.DataFrame(dict(
        pct_within_2_min=show(v["within_2_min"].fillna(0), 1), pct_within_2_min_if_30s_later=show(v["within_2_if_30s_later"].fillna(0), 1),
        pct_within_1_min=show(v["within_1_min"].fillna(0), 1), avg_error_seconds=show(v["avg_error"].fillna(0), 0),
        avg_abs_error_seconds=show(v["avg_miss"].fillna(0), 0), ghost_pct=show(v["ghost"].fillna(0), 1),
        matched_trains=v["matched"], all_predictions=v["predictions"], days=days, first_day=g.day.min(), last_day=g.day.max()))
    out["enough_to_publish"] = np.where(enough, "yes", "no")
    out = out.reset_index()
    out["_r"] = out.minutes_away.map({n: i for i, n in enumerate(RANGE_NAMES)})
    return out.sort_values([*extra, "line", "direction", "stop_id", "_r"]).drop(columns="_r").reset_index(drop=True)


def write(path, data):
    """Write under a temporary name first, so a stopped run never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    if isinstance(data, str):
        tmp.write_text(data, encoding="utf-8")
    else:
        text = data.to_csv(index=False, lineterminator="\n").encode("utf-8")     # gzip adds no name or time, so reruns are identical
        tmp.write_bytes(gzip.compress(text, 5, mtime=0) if path.suffix == ".gz" else text)
    tmp.replace(path)


def read_predictions(day, columns=None, group=NUMBERED):
    kinds = {c: str for c in ("line", "route", "service_date", "train_id")} | {"error_seconds": "Int64"}
    return pd.read_csv(folder(group) / "predictions" / f"{day}.csv.gz", dtype=kinds,
                       keep_default_na=False, na_values={"error_seconds": [""]}, usecols=columns)


def is_complete(info):
    """At least 99% of the 2,880 half-minute readings, and no pause over 10 minutes."""
    return info["readings"] >= 2851 and all(seconds <= 600 for _, seconds in info["gaps"])


def save_day(t, info, group=NUMBERED):
    """Write one day's three files. The .json goes last and marks the day as finished."""
    day, out = info["day"], folder(group)
    # A stalled train can have a prediction in the same range before and after midnight. The earlier day keeps it.
    if (out / "daily" / f"{shift(day, -1)}.json").exists():
        keys = pd.MultiIndex.from_frame(read_predictions(shift(day, -1), PREDICTION, group)[PREDICTION])
        repeat = pd.MultiIndex.from_frame(t[PREDICTION]).isin(keys)
        t, info = t[~repeat], dict(info, counted_the_day_before=int(repeat.sum()) + info.get("counted_the_day_before", 0))
    if t.duplicated(PREDICTION).any():
        raise SystemExit(f"{day}: the same prediction was counted twice; nothing was written")
    detail = t.detail.where(t.group != A.PASSED, "seen beyond the station, never stopped at it")
    counts = t.groupby([t.line, t.group, detail]).size()
    ghosts = t[t.group == A.GHOST].drop_duplicates(["service_date", "trip_id"]).line.value_counts()
    info = dict(info, details=[[*k, int(n)] for k, n in counts.items()], ghost_trips={k: int(n) for k, n in sorted(ghosts.items())})
    (out / "daily" / f"{day}.json").unlink(missing_ok=True)
    write(out / "predictions" / f"{day}.csv.gz", t)
    write(out / "daily" / f"{day}.csv", aggregate(t))
    write(out / "daily" / f"{day}.json", json.dumps(info, indent=1))
    return t


def process(day, group=NUMBERED, workers=12):
    """Measure one day of one feed from the cache and save it."""
    lines = feed.GROUPS[group]
    rows, info = A.run_day(day, set(lines), workers, group)
    t = to_table(rows)
    if group != NUMBERED:           # these feeds also list places where trains stop but passengers can't get on
        t = t[t.station != UNKNOWN].reset_index(drop=True)
    info = dict(info, day_type=day_type(day), lines=lines, complete=is_complete(info), counted_the_day_before=0,
                gaps=[[datetime.fromtimestamp(a, A.NY).strftime("%Y-%m-%d %H:%M:%S"), b] for a, b in info["gaps"]])
    save_day(t, info, group)
    after = folder(group) / "daily" / f"{shift(day, 1)}.json"
    if after.exists():          # the next day was done first: take out anything this day now owns
        save_day(read_predictions(shift(day, 1), group=group), json.loads(after.read_text()), group)
    return info


def finished_days(complete_only=True, group=NUMBERED):
    infos = [json.loads(p.read_text()) for p in sorted((folder(group) / "daily").glob("*.json"))]
    return [i for i in infos if i["complete"] or not complete_only]


def load_daily(group=NUMBERED):
    """Every complete day of one feed, or None if there isn't one yet."""
    files = [folder(group) / "daily" / f"{i['day']}.csv" for i in finished_days(group=group)]
    return pd.concat([pd.read_csv(f, dtype={"line": str}) for f in files], ignore_index=True) if files else None


def combine():
    """Rebuild the tags from scratch, from every complete day. Returns {group: its days}."""
    found = {g: d for g in feed.GROUPS if (d := load_daily(g)) is not None}
    lettered = [found[g] for g in feed.LETTERED if g in found]
    for out, daily in ((OUT, found.get(NUMBERED)), (OUT / "lettered", pd.concat(lettered) if lettered else None)):
        if daily is not None:
            write(out / "accuracy_tags.csv", tags(daily))
            write(out / "accuracy_tags_by_day_type.csv", tags(daily, ("day_type",)))
    return found


def describe(i):
    return (f"{i['day']} ({i['day_type']}), lines {' '.join(i['lines'])}: {i['readings']:,} readings, {i['unreadable']} unreadable, {len(i['gaps'])} gaps"
            + ("" if i["complete"] else "  ** NOT COMPLETE: saved, but left out of the tags **"))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--days", nargs="+", required=True, metavar="YYYY-MM-DD", help="New York calendar days")
    p.add_argument("--groups", nargs="+", default=[NUMBERED], choices=[*feed.GROUPS, "lettered"], metavar="GROUP",
                   help="which feeds: 1-7 (default), ace, bdfm, nqrw, g, jz, l, or lettered for all six")
    a = p.parse_args()
    days = sorted(set(a.days))
    groups = feed.pick(a.groups)
    # A day also touches the files of the day before and after, so days run at the same time are 3 apart.
    with ProcessPoolExecutor(3) as pool:
        for part in (days[::3], days[1::3], days[2::3]):
            jobs = [(d, g) for d in part for g in groups]
            for info in pool.map(process, *zip(*jobs), [5] * len(jobs)) if jobs else ():
                print(describe(info), flush=True)
    for group, daily in combine().items():
        if group in groups:
            print(f"{group}: {int(summary(daily[SUMS].sum())['predictions']):,} predictions over {daily.day.nunique()} complete days")


if __name__ == "__main__":
    main()
