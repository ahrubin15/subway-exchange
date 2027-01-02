import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import common           # noqa: E402
import scoring as S     # noqa: E402
import train            # noqa: E402


def test_simple_fix_uses_its_own_stop_and_range():
    t = pd.DataFrame(dict(stop_id=["A", "A", "A", "B"], minutes_away=["0-2"] * 4, miss_s=[1.0, 2.0, 99.0, 50.0]))
    ask = pd.DataFrame(dict(stop_id=["B", "A", "new"], minutes_away=["0-2"] * 3))
    assert list(S.simple_fix(S.usual_table(t), ask)) == [50, 2, 26]


def test_a_model_that_only_learned_the_offset_gains_nothing_when_arrivals_are_later():
    miss = pd.Series([-30.0, -30.0, -30.0])
    offset = dict(model=np.full(3, -30.0))
    assert S.errors(miss, offset).abs().mean().to_dict() == {"mta": 30, "model": 0}
    assert S.errors(miss, offset, 30).abs().mean().to_dict() == {"mta": 0, "model": 0}


def test_days_are_split_whole_and_later_days_are_refused():
    t = pd.DataFrame(dict(service_day=common.train_days() * 3))
    early, late = train.split(t)
    assert early.service_day.max() < late.service_day.min() and len(early) + len(late) == len(t)
    with pytest.raises(SystemExit):
        train.split(pd.DataFrame(dict(service_day=["2026-12-02", "2026-12-21"])))


def test_cannot_freeze_without_an_agreed_rule(monkeypatch):
    monkeypatch.setattr(common, "SETTINGS", {k: v for k, v in common.SETTINGS.items() if k != "pass_rule"})
    with pytest.raises(SystemExit):
        train.freeze()
