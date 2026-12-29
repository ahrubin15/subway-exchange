"""Compare the engine alone with the engine plus the crowd. The rules live in settings.json.

"improvement" always means engine Brier minus crowd Brier, so positive means the crowd helped.
"""
from collections import Counter, defaultdict

import numpy as np

from bets import NEW_YORK

NOT_ENOUGH, HELPS, HURTS, NO_DIFFERENCE = "Not enough data", "Crowd helps", "Crowd hurts", "No clear difference"


def build_markets(bets, settings, founder):
    """Turn bets into one entry per market with one vote per player. Also returns what was left out and why."""
    left_out, votes, details = Counter(), defaultdict(dict), {}
    for bet in sorted(bets, key=lambda b: b["bet_at"]):
        if bet["environment"] in settings["exclude_environments"]:
            left_out["bets in the test environment"] += 1
        elif bet["result"] in settings["exclude_results"]:
            left_out["bets on voided markets"] += 1
        elif bet["founder"] and not founder:
            left_out["founder bets"] += 1
        elif bet["bet_at"] > bet["cutoff_at"]:
            left_out["bets after the cutoff"] += 1
        elif bet["engine_yes_at_cutoff"] is None:
            left_out["bets with no engine estimate at the cutoff"] += 1
        elif (bet["cutoff_at"] - bet["cutoff_estimate_at"]).total_seconds() > settings["max_estimate_age_seconds"]:
            left_out["bets where the engine estimate was too old"] += 1
        else:
            if bet["player"] in votes[bet["market"]]:
                left_out["repeat bets by the same player (last pick counts)"] += 1
            # Bets are in time order, so a later pick replaces an earlier one. Stake is ignored.
            votes[bet["market"]][bet["player"]] = 1 if bet["side"] == "YES" else -1
            details[bet["market"]] = bet
    markets = [{"market": m, "engine": details[m]["engine_yes_at_cutoff"], "votes": votes[m],
                "yes": details[m]["result"] == "YES",
                "day": details[m]["lock_at"].astimezone(NEW_YORK).date().isoformat()} for m in details]
    return markets, dict(left_out)


def crowd_forecast(engine, votes, settings):
    """Move the engine's odds toward the side more players picked, and less when few players picked."""
    lean = sum(votes) / (len(votes) + settings["crowd_damping_players"])
    odds = engine / (1 - engine) * settings["full_crowd_odds_multiplier"] ** lean
    return odds / (1 + odds)


def improvements(markets, settings, without=()):
    """Engine Brier minus crowd Brier for each market, optionally ignoring some players' votes."""
    out = []
    for m in markets:
        votes = [v for player, v in m["votes"].items() if player not in without]
        out.append((m["engine"] - m["yes"]) ** 2 - (crowd_forecast(m["engine"], votes, settings) - m["yes"]) ** 2)
    return np.array(out)


def uncertainty(values, days, settings):
    """Range for the average, found by resampling whole days, since trains on the same day share delays."""
    names, index = np.unique(days, return_inverse=True)
    if len(names) < 2:
        return None
    totals, counts = np.bincount(index, values), np.bincount(index)
    rng = np.random.default_rng(settings["random_seed"])
    picks = rng.multinomial(len(names), np.full(len(names), 1 / len(names)), size=settings["resamples"])
    tail = (100 - settings["range_percent"]) / 2
    return [float(x) for x in np.percentile(picks @ totals / (picks @ counts), [tail, 100 - tail])]


def calibration(forecasts, results):
    """When a forecast said about X%, how often was the answer YES?"""
    rows = []
    for low in range(0, 100, 20):
        chosen = [(f, r) for f, r in zip(forecasts, results) if low <= f * 100 < low + 20]
        if chosen:
            rows.append({"from": low, "to": low + 20, "markets": len(chosen),
                         "average_forecast": float(np.mean([f for f, _ in chosen])),
                         "share_yes": float(np.mean([r for _, r in chosen]))})
    gap = sum(r["markets"] * abs(r["average_forecast"] - r["share_yes"]) for r in rows) / len(forecasts)
    return {"average_gap": gap, "bands": rows}


def score(markets, settings):
    """Brier scores, their difference with a range, and calibration for one set of markets."""
    if not markets:
        return {"markets": 0, "days": 0, "players": 0}
    engine = [m["engine"] for m in markets]
    crowd = [crowd_forecast(m["engine"], list(m["votes"].values()), settings) for m in markets]
    results = [m["yes"] for m in markets]
    better = improvements(markets, settings)
    picks = [(vote == 1, m) for m in markets for vote in m["votes"].values()]
    return {
        "markets": len(markets),
        "days": len({m["day"] for m in markets}),
        "players": len({p for m in markets for p in m["votes"]}),
        "picks": len(picks),
        "picks_right": sum(yes == m["yes"] for yes, m in picks),
        "picks_right_predicted_by_odds": float(sum(m["engine"] if yes else 1 - m["engine"] for yes, m in picks)),
        "engine_brier": float(np.mean([(f - r) ** 2 for f, r in zip(engine, results)])),
        "crowd_brier": float(np.mean([(f - r) ** 2 for f, r in zip(crowd, results)])),
        "improvement": float(better.mean()),
        "improvement_range": uncertainty(better, [m["day"] for m in markets], settings),
        "engine_calibration": calibration(engine, results),
        "crowd_calibration": calibration(crowd, results),
    }


def direction(average, limits, settings):
    smallest = settings["smallest_brier_difference_that_matters"]
    if limits and limits[0] > 0 and average >= smallest:
        return HELPS
    if limits and limits[1] < 0 and average <= -smallest:
        return HURTS
    return NO_DIFFERENCE


def judge(markets, settings):
    """The verdict, using only markets with enough players."""
    counted = [m for m in markets if len(m["votes"]) >= settings["verdict_min_players_per_market"]]
    result = score(counted, settings)
    need_markets = max(0, settings["verdict_min_markets"] - result["markets"])
    need_days = max(0, settings["verdict_min_days"] - result["days"])
    out = {"score": result, "more_markets_needed": need_markets, "more_days_needed": need_days, "two_player_check": None}
    if need_markets or need_days:
        return {**out, "verdict": NOT_ENOUGH, "reason": "Too few markets or days with enough players."}

    verdict = direction(result["improvement"], result["improvement_range"], settings)
    if verdict == NO_DIFFERENCE:
        return {**out, "verdict": verdict, "reason": "The difference is too small or too uncertain to call."}

    # Take away the two players who push the result furthest that way. The verdict has to survive on the same markets.
    sign = 1 if verdict == HELPS else -1
    players = sorted({p for m in counted for p in m["votes"]})
    top = sorted(players, key=lambda p: sign * improvements(counted, settings, {p}).mean())[:2]
    left = improvements(counted, settings, set(top))
    limits = uncertainty(left, [m["day"] for m in counted], settings)
    survives = direction(left.mean(), limits, settings) == verdict
    out["two_player_check"] = {"improvement_without_them": float(left.mean()), "range_without_them": limits, "survives": survives}
    if not survives:
        return {**out, "verdict": NO_DIFFERENCE, "reason": f"It looked like '{verdict}', but two players were driving it."}
    return {**out, "verdict": verdict, "reason": "Clear, big enough to matter, and not down to two players."}


def analyse(bets, settings, founder):
    """Everything the report needs, for one choice of including or leaving out the founder."""
    markets, left_out = build_markets(bets, settings, founder)
    groups = []
    for low, high in settings["crowd_size_groups"]:
        chosen = [m for m in markets if len(m["votes"]) >= low and (high is None or len(m["votes"]) <= high)]
        groups.append({"from": low, "to": high, **score(chosen, settings)})
    return {"founder_included": founder, "left_out": left_out, **judge(markets, settings),
            "all_markets": score(markets, settings), "crowd_sizes": groups}
