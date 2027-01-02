"""STEP 2. Choose the model's settings on held-back days, then (only once the pass rule is agreed) freeze it.

    python train.py             # learn from the earlier days, compare on the held-back days
    python train.py --freeze    # learn from every training day and save the model. Needs "pass_rule" in settings.json

The model is LightGBM: many small decision trees, each one correcting what the trees before it got wrong.
"""
import argparse
import hashlib
import json
import os
import time
from concurrent.futures import ProcessPoolExecutor

import lightgbm as lgb
import numpy as np
import pandas as pd

import common
import scoring as S
from build_table import OK, TABLE
from features import FEATURES

RESULTS, MODELS = common.HERE / "results", common.HERE / "models"
TEXT = ["stop_id", "direction"]
# The count of earlier trains only grows with the date, so later days would always look new to the model.
ALL = [f for f in FEATURES if f != "usual_miss_n"]
LEAN = [f for f in ALL if f not in ("weekday", "usual_miss_s")]
TRIES = {       # leaves = how detailed each tree may get; min_rows = the fewest rows a leaf may rest on; rate = how big each correction is
    "small trees": dict(leaves=31, min_rows=500, rate=0.1, columns="lean"),
    "medium trees": dict(leaves=127, min_rows=500, rate=0.1, columns="lean"),
    "medium, all columns": dict(leaves=127, min_rows=500, rate=0.1, columns="all"),
    "large trees": dict(leaves=400, min_rows=1000, rate=0.1, columns="lean"),
}
MOST_TREES, THREADS = 1500, 3


def load():
    t = pd.read_parquet(TABLE)
    return t[t.arrival_status == OK].reset_index(drop=True)


def split(t):
    first, last = common.SETTINGS["held_back_days"]
    held = t.service_day.between(first, last)
    early, late = t[~held].reset_index(drop=True), t[held].reset_index(drop=True)
    if early.service_day.max() >= first or set(t.service_day) - set(common.train_days()):
        raise SystemExit("The held-back days must be the last of the training days.")
    return early, late


def prepare(t, columns, stops):
    x = t[columns].copy()
    x["stop_id"] = pd.Categorical(x.stop_id, categories=stops)
    x["direction"] = pd.Categorical(x.direction, categories=["N", "S"])
    return x


def fit(x, y, setting, trees, watch=None, threads=THREADS):
    """objective l1 = aim for the smallest average miss, so a few huge delays don't dominate."""
    params = dict(objective="l1", learning_rate=setting["rate"], num_leaves=setting["leaves"], min_data_in_leaf=setting["min_rows"],
                  feature_fraction=0.8, bagging_fraction=0.5, bagging_freq=1, cat_smooth=50, seed=1, deterministic=True,
                  force_row_wise=True, num_threads=threads, verbosity=-1)
    data = lgb.Dataset(x, y)
    if watch is None:
        return lgb.train(params, data, trees)
    return lgb.train(params, data, trees, valid_sets=[lgb.Dataset(*watch, reference=data)], callbacks=[lgb.early_stopping(40, verbose=False)])


def attempt(name):
    """Try one setting: train on the early days, stop adding trees when the held-back days stop improving."""
    began, setting = time.time(), TRIES[name]
    early, late = split(load())
    columns, stops = ALL if setting["columns"] == "all" else LEAN, sorted(early.stop_id.unique())
    x, held = prepare(early, columns, stops), prepare(late, columns, stops)
    m = fit(x, early.miss_s, setting, MOST_TREES, (held, late.miss_s))
    guess = m.predict(held, num_threads=THREADS)
    return dict(name=name, trees=m.best_iteration, held=float(np.abs(late.miss_s - guess).mean()), seconds=round(time.time() - began),
                learned=float(np.abs(early.miss_s - m.predict(x, num_threads=THREADS)).mean()), text=m.model_to_string(num_iteration=m.best_iteration), columns=columns, stops=stops)


def importance(m, x, miss, groups):
    """How much worse the average miss gets when one column (or group) is shuffled, which hides what it says."""
    rng, base, out = np.random.default_rng(1), np.abs(miss - m.predict(x)).mean(), {}
    for name, cols in groups.items():
        y = x.copy()
        order = rng.permutation(len(y))
        for c in cols:
            y[c] = y[c].iloc[order].to_numpy() if c not in TEXT else pd.Categorical(y[c].iloc[order], categories=y[c].cat.categories)
        out[name] = np.abs(miss - m.predict(y)).mean() - base
    return pd.Series(out).sort_values(ascending=False)


def choose():
    with ProcessPoolExecutor(4) as pool:
        tried = list(pool.map(attempt, TRIES))
    print("Settings tried, average miss in seconds:")
    print(pd.DataFrame(tried)[["name", "trees", "learned", "held", "seconds"]].rename(columns=dict(learned="on days it learned from", held="on held-back days")).round(1).to_string(index=False))
    best = min(tried, key=lambda r: r["held"])
    early, late = split(load())
    m = lgb.Booster(model_str=best["text"])
    x = prepare(late, best["columns"], best["stops"])
    guess = dict(simple=S.simple_fix(S.usual_table(early), late), model=m.predict(x))
    print(f"\nChosen: {best['name']}, {best['trees']} trees\nHeld-back days: {late.service_day.min()} to {late.service_day.max()}, {len(late):,} predictions")
    for later in (0, S.LATER):
        print(f"\nIf trains arrive {'when the feed first says stopped' if not later else f'{later} s later than that'}:\n", S.table_of(S.errors(late.miss_s, guess, later)).round(1).to_string())
    asis = (late.miss_s + S.LATER - guess["model"]).abs().mean()
    print(f"  (this model left as it is, without relearning: {asis:.1f})")
    e0, e30 = S.errors(late.miss_s, guess).abs(), S.errors(late.miss_s, guess, S.LATER).abs()
    a = e0.assign(mta_30_s_later=e30.mta)[["mta", "mta_30_s_later", "simple", "model"]]
    for by in ("service_day", "minutes_away", "assigned"):
        print(f"\nAverage miss by {by}:\n", a.groupby(late[by]).mean().assign(rows=late.groupby(by).size()).round(1).to_string())
    pick = np.random.default_rng(1).choice(len(x), 20_000, replace=False)
    changes = [c for c in best["columns"] if c.startswith("change_")]
    groups = {c: [c] for c in best["columns"] if c not in changes and c not in ("direction", "last_train_age_s", "last_train_miss_s", "stop_id")}
    groups |= {"recent change in the prediction (3 columns)": changes, "last train's miss (2 columns)": ["last_train_miss_s", "last_train_age_s"], "stop and direction": TEXT}
    matter = importance(m, x.iloc[pick].reset_index(drop=True), late.miss_s.to_numpy()[pick], groups)
    print("\nSeconds worse when a column is hidden:\n", matter.round(1).to_string())
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / "chosen.json").write_text(json.dumps(dict(name=best["name"], **TRIES[best["name"]], trees=best["trees"], held_back_average_miss=best["held"]), indent=2))


def freeze():
    if "pass_rule" not in common.SETTINGS:
        raise SystemExit('Agree the pass rule first, and save it in settings.json as "pass_rule".')
    path = MODELS / "frozen.txt"
    if path.exists():
        raise SystemExit("A frozen model already exists. It is never replaced, because January must be a fair test of it.")
    chosen, t = json.loads((RESULTS / "chosen.json").read_text()), load()
    if set(t.service_day) != set(common.train_days()):
        raise SystemExit("The table must hold the training days and nothing else.")
    columns, stops = ALL if chosen["columns"] == "all" else LEAN, sorted(t.stop_id.unique())
    m = fit(prepare(t, columns, stops), t.miss_s, chosen, chosen["trees"], threads=12)
    MODELS.mkdir(exist_ok=True)
    m.save_model(path)
    S.usual_table(t).to_frame().to_parquet(MODELS / "simple_fix.parquet")
    (MODELS / "frozen.json").write_text(json.dumps(dict(chosen, column_list=columns, stops=stops, days=common.SETTINGS["train_days"],
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(), pass_rule=common.SETTINGS["pass_rule"]), indent=2))
    print(f"Frozen: {path}")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--freeze", action="store_true")
    freeze() if p.parse_args().freeze else choose()
