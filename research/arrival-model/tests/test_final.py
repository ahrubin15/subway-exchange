import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import final_test as F      # noqa: E402


def days(gains):
    return pd.DataFrame(dict(gain=[g * 100 for g in gains], n=100))


def test_range_is_on_the_models_side_only_when_days_agree():
    low, high = F.days_range(days([5, 6, 7, 5, 6, 7, 6]))
    assert 5 <= low < 6 < high <= 7
    assert F.days_range(days([20, -9, -8, 1, -7, 2, 3]))[0] < 0


def test_verdict_on_known_numbers():
    t = pd.DataFrame(dict(service_day=["a", "a", "b", "b"], miss_s=[100.0, -100.0, 100.0, -100.0], model=[90.0, -90.0, 90.0, -90.0]))
    v = F.verdict(t, 0)
    assert (v["mta"], v["model"], v["gain"], v["low"], v["high"], v["ok"]) == (100, 10, 90, 90, 90, True)


def test_a_model_that_only_learned_the_offset_fails_the_rule():
    t = pd.DataFrame(dict(service_day=list("aabbcc"), miss_s=[-30.0] * 6, model=[-30.0] * 6))
    assert F.verdict(t, 0)["ok"] and not F.verdict(t, 30)["ok"]


def test_training_days_and_early_january_are_refused(monkeypatch):
    monkeypatch.setattr(F.time, "time", lambda: F.B.service_bounds("2027-01-06")[1] + 999)
    with pytest.raises(SystemExit, match="Only 6 January days"):
        F.january_days()
    with pytest.raises(SystemExit):
        F.score(["2026-12-20"], False)


def test_a_day_with_a_frozen_feed_is_not_full(monkeypatch, tmp_path):
    (tmp_path / "days").mkdir()
    monkeypatch.setattr(F.B, "DATA", tmp_path)
    for readings, gap, full in ((3600, 60, True), (3058, 16311, False), (3590, 900, False)):
        (tmp_path / "days" / "2026-12-28.json").write_text(f'{{"readings": {readings}, "longest_gap": {gap}}}')
        assert F.B.is_full("2026-12-28") is full
