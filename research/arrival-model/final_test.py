"""STEP 3. Score the frozen model against the MTA, on exactly the same predictions.

    python final_test.py first-look     # December 21-31: a first look, not the verdict
    python final_test.py january        # the first 7 full January days: the real pass or fail. Scored once.
"""
import argparse
import contextlib
import hashlib
import io
import json
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime

import lightgbm as lgb
import numpy as np
import pandas as pd

import common
import accuracy             # the accuracy project's holiday list, day types and station names
import build_table as B
import scoring as S
from common import A, feed
from train import MODELS, RESULTS, prepare

RULE = common.SETTINGS.get("pass_rule", {})
TRAIN = ["service_day", "trip_id", "same_id_number"]


def build_missing(days):
    todo = [d for d in days if not (B.DATA / "days" / f"{d}.json").exists()]
    if todo:
        with ProcessPoolExecutor(min(len(todo), 11)) as pool:
            list(pool.map(B.save_day, todo))


def january_days():
    first, need = common.SETTINGS["january_first_day"], common.SETTINGS["january_full_days"]
    days = common.days_between(first, "2027-01-31")
    ready = [d for d in days if B.service_bounds(d)[1] + 120 < time.time()]
    if len(ready) < need:
        raise SystemExit(f"Only {len(ready)} January days are finished. {need} are needed: try again after 5 AM on {days[need]}.")
    import download
    with contextlib.redirect_stdout(io.StringIO()):
        after = A.AFTER
        download.main(ready[0], ready[min(len(ready), need + 3) - 1])
        A.AFTER = after
    build_missing(ready[:need + 3])
    full = [d for d in ready[:need + 3] if B.is_full(d)][:need]
    if len(full) < need:
        raise SystemExit(f"Only {len(full)} full January days so far: {full}")
    return full


def days_range(per_day):
    """Resample whole days: draw the same number of days at random, with repeats, many times over.
    Returns the range that holds 95% of the results for (MTA's average miss minus the model's)."""
    rng = np.random.default_rng(1)
    draws = rng.integers(0, len(per_day), (RULE["resamples_of_whole_days"], len(per_day)))
    gain, n = per_day.gain.to_numpy()[draws].sum(1), per_day.n.to_numpy()[draws].sum(1)
    tail = (100 - RULE["range_percent"]) / 2
    return np.percentile(gain / n, [tail, 100 - tail])


def verdict(t, later):
    """The pass rule, for arrivals `later` seconds after the feed's. The model is left exactly as it was frozen."""
    mta, model = (t.miss_s + later).abs(), (t.miss_s + later - t.model).abs()
    low, high = days_range(pd.DataFrame(dict(gain=mta - model, n=1)).groupby(t.service_day).sum())
    return dict(mta=mta.mean(), model=model.mean(), gain=mta.mean() - model.mean(), low=low, high=high, ok=bool(model.mean() < mta.mean() and low > 0))


def show_verdict(t, title):
    both = {later: verdict(t, later) for later in (0, RULE["must_also_hold_if_arrivals_are_later_by_s"])}
    print(f"\n{title}: {t.service_day.nunique()} days, {len(t):,} predictions, {len(t[TRAIN].drop_duplicates()):,} trains")
    for later, v in both.items():
        print(f"  arrivals {later:>2} s later: MTA {v['mta']:.1f} s, model {v['model']:.1f} s, better by {v['gain']:.1f} s (range {v['low']:.1f} to {v['high']:.1f})  {'holds' if v['ok'] else 'FAILS'}")
    return both


def compare(t, by, smallest=0):
    a = pd.DataFrame(dict(mta=t.miss_s.abs(), model=(t.miss_s - t.model).abs()))
    a["mta over 2 min %"], a["model over 2 min %"] = 100 * (a.mta > 120), 100 * (a.model > 120)
    a["mta 30 s later"], a["model 30 s later"] = (t.miss_s + 30).abs(), (t.miss_s + 30 - t.model).abs()
    g = a.groupby(by)
    out = g.mean().assign(rows=g.size())
    return out[out.rows >= smallest].round(1)


def score(days, real):
    if set(days) & set(common.train_days()):
        raise SystemExit("These days were used for training.")
    if not (MODELS / "frozen.json").exists():
        raise SystemExit("The frozen model isn't on this computer. Copy the models folder here; don't train a new one.")
    frozen = json.loads((MODELS / "frozen.json").read_text())
    if hashlib.sha256((MODELS / "frozen.txt").read_bytes()).hexdigest() != frozen["sha256"] or frozen["pass_rule"] != RULE:
        raise SystemExit("The frozen model or the pass rule has changed since it was frozen. Stopping.")
    everything = pd.concat([pd.read_parquet(B.DATA / "days" / f"{d}.parquet") for d in days], ignore_index=True)
    t = everything[everything.arrival_status == B.OK].reset_index(drop=True)
    m = lgb.Booster(model_file=MODELS / "frozen.txt")
    t["model"] = m.predict(prepare(t, frozen["column_list"], frozen["stops"]))
    t["simple"] = S.simple_fix(pd.read_parquet(MODELS / "simple_fix.parquet").miss_s, t)

    print(f"{'JANUARY TEST' if real else 'FIRST LOOK, not the verdict'}: {days[0]} to {days[-1]}")
    print(f"{len(everything):,} predictions, {100 * len(t) / len(everything):.1f}% with a trusted arrival. Both are scored on those only.")
    both = show_verdict(t, "Main result")
    kind = t.service_day.map(accuracy.day_type)
    show_verdict(t[kind != "holiday"], "Without holidays")
    for later in (0, S.LATER):
        e = pd.DataFrame(dict(mta=t.miss_s + later, simple=t.miss_s + later - t.simple, model=t.miss_s + later - t.model))
        print(f"\nAll three, arrivals {later} s later, both fixes left as they were frozen:\n", S.table_of(e).round(1).to_string())
    local = pd.to_datetime(t.made, unit="s", utc=True).dt.tz_convert(A.NY)
    period = local.dt.hour.map(accuracy.period).where(local.dt.day_of_week < 5, "weekend").where(kind != "holiday", "holiday")
    print("\nBy day:\n", compare(t, [t.service_day, kind.rename("kind")]).to_string())
    print("\nBy minutes away:\n", compare(t, t.minutes_away).to_string())
    print("\nBy time of day, ordinary weekdays split up:\n", compare(t, period.rename("time")).to_string())
    names = pd.read_csv(common.ACCURACY / "stations.csv", dtype=str).set_index("station_id").name
    stops = compare(t, [t.stop_id.str[:-1].map(names).rename("station"), t.stop_id], 300)
    stops["gain"] = stops.mta - stops.model
    print(f"\nBy stop: the model is better at {(stops.gain > 0).sum()} of {len(stops)} stops. Smallest gains:\n", stops.nsmallest(8, "gain").round(1).to_string())
    size = pd.cut(t.miss_s, [-1e9, -120, -60, 0, 60, 120, 300, 1e9], labels=["2+ min early", "1-2 early", "0-1 early", "0-1 late", "1-2 late", "2-5 late", "5+ min late"])
    print("\nBy what really happened:\n", compare(t, size.rename("train came")).to_string())
    worse = (t.miss_s - t.model).abs() > t.miss_s.abs()
    print(f"\nThe model was further off than the MTA on {100 * worse.mean():.1f}% of predictions, and by over a minute on {100 * (((t.miss_s - t.model).abs() - t.miss_s.abs()) > 60).mean():.1f}%")
    passed = all(v["ok"] for v in both.values())
    print(f"\n{('PASS' if passed else 'FAIL') if real else 'If this were the test: ' + ('pass' if passed else 'fail')}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("which", choices=["first-look", "january"])
    which = p.parse_args().which
    saved = RESULTS / f"{which}.txt"
    if which == "january" and saved.exists():
        print(saved.read_text(encoding="utf-8"), "\n(Already scored. This is the saved result; January is only scored once.)")
        return
    days = january_days() if which == "january" else common.days_between(*common.SETTINGS["first_look_days"])
    left_out = []
    if which == "first-look":
        build_missing(days)
        left_out = [d for d in days if not B.is_full(d)]
        days = [d for d in days if d not in left_out]
    text = io.StringIO()
    with contextlib.redirect_stdout(text):
        score(days, which == "january")
        print(f"\nLeft out because the recording wasn't full: {left_out or 'none'}\nScored {datetime.now(A.NY):%B %d, %Y %I:%M %p} New York time")
    RESULTS.mkdir(exist_ok=True)
    saved.write_text(text.getvalue(), encoding="utf-8")
    print(text.getvalue())


if __name__ == "__main__":
    pd.set_option("display.width", 200, "display.max_columns", 30)
    main()
