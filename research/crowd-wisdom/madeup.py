"""MADE-UP DATA, used only to check that the scoring reaches the right verdict. Never real results.

Every bet is marked with the environment "made_up", which the real loader refuses.
Run it to see how often each kind of crowd gets each verdict:  python madeup.py
"""
import json
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

import score

SETTINGS = json.loads((Path(__file__).parent / "settings.json").read_text())
CROWDS = {
    "knows something": "7 in 10 players pick the better side",
    "knows nothing: random": "coin flips",
    "knows nothing: likes YES": "3 in 4 pick YES whatever the odds",
    "knows nothing: copies the odds": "2 in 3 pick the engine's favorite",
    "is wrong": "7 in 10 players pick the worse side",
    "two insiders": "two players always pick the better side, everyone else flips a coin",
}
EXPECTED = {"knows something": score.HELPS, "is wrong": score.HURTS}  # everything else: no clear difference


def make_bets(crowd, markets, seed, markets_per_day=8, players=60):
    """Made-up bets where we know the truth: the engine is a bit off, and more off on some days than others."""
    rng = np.random.default_rng(seed)
    bets = []
    for i in range(markets):
        if i % markets_per_day == 0:
            lock = datetime(2030, 1, 1, 17, tzinfo=timezone.utc) + timedelta(days=i // markets_per_day)
            day_error = rng.normal(0, 0.3)
        engine = rng.uniform(0.1, 0.9)
        odds = engine / (1 - engine) * np.exp(rng.normal(0, 0.8) + day_error)
        truth = odds / (1 + odds)
        result = "YES" if rng.random() < truth else "NO"
        better_yes = truth > engine
        chance_yes = {"knows something": 0.7 if better_yes else 0.3, "is wrong": 0.3 if better_yes else 0.7,
                      "knows nothing: likes YES": 0.75,
                      "knows nothing: copies the odds": 2 / 3 if engine > 0.5 else 1 / 3}.get(crowd, 0.5)
        size = 4 + rng.geometric(0.3)
        chosen = [int(p) for p in rng.choice(np.arange(2, players), size, replace=False)]
        if crowd == "two insiders":
            chosen[:2] = [0, 1]
        for player in chosen:
            yes = better_yes if crowd == "two insiders" and player < 2 else rng.random() < chance_yes
            bets.append({"player": player, "founder": False, "environment": "made_up", "market": f"made-up-{i}",
                         "line": "X", "stop": "MADEUP", "side": "YES" if yes else "NO", "stake": 10.0,
                         "bet_at": lock - timedelta(seconds=float(rng.uniform(1, 60))), "engine_yes_at_bet": engine,
                         "lock_at": lock, "cutoff_at": lock, "cutoff_estimate_at": lock - timedelta(seconds=20),
                         "engine_yes_at_cutoff": engine, "result": result, "settled_at": lock + timedelta(minutes=6)})
    return bets


def verdicts(crowd, markets, runs, first_seed=0):
    """How often this crowd gets each verdict over many made-up histories."""
    settings = {**SETTINGS, "resamples": 1000}
    return Counter(score.judge(score.build_markets(make_bets(crowd, markets, first_seed + s), settings, True)[0],
                               settings)["verdict"] for s in range(runs))


def table(markets, runs):
    with ProcessPoolExecutor(4) as pool:
        jobs = {crowd: pool.submit(verdicts, crowd, markets, runs) for crowd in CROWDS}
        return {crowd: job.result() for crowd, job in jobs.items()}


if __name__ == "__main__":
    runs, size = 200, SETTINGS["verdict_min_markets"]
    print(f"MADE-UP DATA: {runs} invented histories of {size} markets for each kind of crowd\n")
    for crowd, seen in table(size, runs).items():
        shares = ", ".join(f"{v} {n / runs:.0%}" for v, n in seen.most_common())
        print(f"{crowd} ({CROWDS[crowd]})\n    {shares}")
