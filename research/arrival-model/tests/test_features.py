"""Made-up trains with known answers."""
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_table as B                                     # noqa: E402
from common import A, feed                                  # noqa: E402
from features import Watcher, planned_departure             # noqa: E402

T0 = int(datetime(2026, 12, 8, 12, 0, tzinfo=A.NY).timestamp())


def train(stops, veh=None, tid="072000_2..S01R", train_id="02 1200 A/B", date="20261208", assigned=1):
    return {(date, tid, train_id): dict(route="2", train=train_id, assigned=assigned, rel=0, stops=[(s, a, 0) for s, a in stops], veh=veh)}


def run(readings):
    w = Watcher("2")
    for ts, trips in readings:
        w.see(("f", ts, ts, trips))
    return w


def test_takes_the_first_reading_at_or_below_the_mark():
    arrive = T0 + 1200
    w = run([(ts, train([("S0S", None), ("S1S", arrive)])) for ts in range(T0, arrive, 30)])
    assert [(r["minutes_away"], r["lead_s"]) for r in w.rows] == [("15-20", 1050), ("10-15", 750), ("5-10", 450), ("2-5", 210), ("0-2", 60)]


def test_change_and_lateness():
    w = run([(T0, train([("S0S", None), ("S1S", T0 + 540)])), (T0 + 60, train([("S0S", None), ("S1S", T0 + 540)])),
             (T0 + 120, train([("S0S", None), ("S1S", T0 + 570)]))])
    r = w.rows[-1]
    assert (r["lead_s"], r["change_60s"], r["change_120s"], r["change_300s"], r["late_s"]) == (450, 30, 30, None, 30)


def test_gap_to_a_train_still_coming_and_one_already_gone():
    both = lambda ts, a: {**train([("S1S", a)], tid="071000_2..S01R", train_id="02 1150 A/B"), **train([("S0S", None), ("S1S", T0 + 400)])}
    r = run([(T0, both(T0, T0 + 100))]).rows
    mine = next(x for x in r if x["key"][1].startswith("072000"))
    assert (mine["gap_ahead_s"], mine["ahead_already_left"]) == (300, 0)
    gone = train([("S1S", T0 + 10)], veh=("S1S", feed.STOPPED, T0), tid="071000_2..S01R", train_id="02 1150 A/B")
    w = run([(T0, gone), (T0 + 30, train([("S0S", None), ("S1S", T0 + 400)]))])
    assert (w.rows[-1]["gap_ahead_s"], w.rows[-1]["ahead_already_left"]) == (400, 1)


def test_last_trains_miss_is_used_only_once_it_is_known():
    first = lambda a, veh=None: train([("S1S", a)], veh, tid="071000_2..S01R", train_id="02 1150 A/B")
    second = lambda a: train([("S0S", None), ("S1S", a)])
    early = run([(T0, first(T0 + 50)), (T0 + 30, {**first(T0 + 50), **second(T0 + 90)})])
    assert early.rows[-1]["last_train_miss_s"] is None
    later = run([(T0, first(T0 + 50)), (T0 + 90, {**first(T0 + 90, ("S1S", feed.STOPPED, T0 + 80)), **second(T0 + 150)})])
    assert (later.rows[-1]["last_train_miss_s"], later.rows[-1]["last_train_age_s"]) == (30, 0)


def test_trips_around_midnight():
    midnight = int(datetime(2026, 12, 9, tzinfo=A.NY).timestamp())
    assert planned_departure(("20261209", "000050_2..S01R"), midnight - 600) == midnight + 30
    assert planned_departure(("20261208", "143950_2..S01R"), midnight - 600) == midnight - 30
    late = run([(midnight + 600, train([("S0S", None), ("S1S", midnight + 800)], tid="143950_2..S01R"))]).rows[-1]
    assert late["key"][0] == "20261208" and abs(late["hour"] - 1 / 6) < 1e-9 and late["weekday"] == 2


def test_usual_miss_ignores_the_same_day_and_trains_after_the_cutoff():
    noon = {d: datetime(2026, 12, d, 12, tzinfo=A.NY).timestamp() for d in (7, 8, 9)}
    after_midnight = datetime(2026, 12, 9, 0, 30, tzinfo=A.NY).timestamp()
    t = pd.DataFrame([("2026-12-07", noon[7], 10.0), ("2026-12-08", noon[8], 30.0), ("2026-12-08", after_midnight, 999.0), ("2026-12-09", noon[9], 5.0)],
                     columns=["service_day", "arrival_seen", "miss_s"]).assign(stop_id="S1S", minutes_away="2-5", arrival_status="ok")
    out = B.add_usual_miss(t)
    assert np.isnan(out.usual_miss_s[0]) and list(out.usual_miss_s[1:]) == [10, 10, 20] and list(out.usual_miss_n) == [0, 1, 1, 2]
