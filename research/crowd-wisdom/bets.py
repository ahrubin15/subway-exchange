"""Load a saved bet export and check it.

Run on its own to see what a file contains:  python bets.py data/bets-....csv
"""
import csv
import hashlib
import sys
from collections import Counter, defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

START, END = "# crowd-wisdom export v1", "# end"
TIMES = ("bet_at", "lock_at", "cutoff_at", "cutoff_estimate_at", "settled_at")
ESTIMATES = ("engine_yes_at_bet", "engine_yes_at_cutoff")
# These describe the market, so every bet on the same market must agree on them.
MARKET_FIELDS = ("environment", "line", "stop", "lock_at", "cutoff_at",
                 "cutoff_estimate_at", "engine_yes_at_cutoff", "result", "settled_at")
ENVIRONMENTS = {"p5_beta", "lt_beta", "test"}
NEW_YORK = ZoneInfo("America/New_York")


class BadData(Exception):
    """The export can't be trusted. The message says why."""


def parse(raw):
    """Return (header, bets) from the text of an export.

    Accepts the plain text, the CSV the Supabase SQL editor downloads, or a raw tool result where
    line breaks were escaped. The checksum then proves nothing was lost or altered on the way.
    """
    text = raw.replace("\\\\n", "\n").replace("\\n", "\n").replace("\r\n", "\n")
    start = text.find(START)
    end = text.find("\n" + END, start)
    if start < 0 or end < 0:
        raise BadData("This isn't a complete crowd-wisdom export. Run export.sql again and save the whole result.")
    head, columns, *lines = text[start:end].split("\n")
    header = dict(part.strip().split("=", 1) for part in head.split(";")[1:])
    if len(lines) != int(header["rows"]):
        raise BadData(f"The export says it has {header['rows']} bets but the file has {len(lines)}.")
    if hashlib.md5("\n".join(lines).encode()).hexdigest() != header["md5"]:
        raise BadData("The checksum doesn't match, so the file was changed or damaged. Export it again.")
    if not lines:
        raise BadData("The export has no settled bets.")

    names = columns.split(",")
    bets = []
    for number, values in enumerate(csv.reader(lines), 1):
        if len(values) != len(names):
            raise BadData(f"Bet {number} has {len(values)} fields instead of {len(names)}.")
        bet = dict(zip(names, values))
        try:
            for name in TIMES:
                bet[name] = datetime.fromisoformat(bet[name]) if bet[name] else None
            for name in ESTIMATES:
                bet[name] = float(bet[name]) if bet[name] else None
            bet["player"], bet["stake"] = int(bet["player"]), float(bet["stake"])
            bet["founder"] = {"true": True, "false": False}[bet["founder"]]
        except (ValueError, KeyError) as error:
            raise BadData(f"Bet {number} has a value that can't be read: {error}") from None
        bets.append(bet)
    return header, bets


def problems(bets):
    """Everything that should be impossible. An empty list means the data is usable."""
    found = []
    markets, players = defaultdict(set), defaultdict(set)
    for number, bet in enumerate(bets, 1):
        def bad(message):
            found.append(f"Bet {number}: {message}")
        if bet["environment"] not in ENVIRONMENTS:
            bad(f"unknown environment '{bet['environment']}'. Decide whether it counts before scoring.")
        if bet["side"] not in ("YES", "NO"):
            bad(f"side is '{bet['side']}'")
        if bet["result"] not in ("YES", "NO", "VOID"):
            bad(f"result is '{bet['result']}'")
        if bet["stake"] <= 0:
            bad("stake isn't positive")
        for name in ESTIMATES:
            if bet[name] is not None and not 0 < bet[name] < 1:
                bad(f"{name} is {bet[name]}, which isn't a probability")
        if None in (bet["bet_at"], bet["lock_at"], bet["cutoff_at"], bet["settled_at"]):
            bad("a required time is missing")
            continue
        if bet["bet_at"] >= bet["lock_at"]:
            bad("placed after the market locked")
        if bet["cutoff_at"] > bet["lock_at"]:
            bad("cutoff is after the market locked")
        if bet["settled_at"] <= bet["lock_at"]:
            bad("market settled before it locked, so the result may have been known")
        if bet["cutoff_estimate_at"] and bet["cutoff_estimate_at"] > bet["cutoff_at"]:
            bad("engine estimate is from after the cutoff")
        markets[bet["market"]].add(tuple(bet[name] for name in MARKET_FIELDS))
        players[bet["player"]].add(bet["founder"])
    found += [f"Market {m}: its bets disagree about the market's own details" for m, seen in markets.items() if len(seen) > 1]
    found += [f"Player {p}: marked as founder on some bets only" for p, seen in players.items() if len(seen) > 1]
    copies = Counter((b["player"], b["market"], b["side"], b["bet_at"]) for b in bets)
    found += [f"Market {key[1]}: the same bet appears {n} times" for key, n in copies.items() if n > 1]
    return found


def load(path):
    """Read and check a saved export. Raises BadData with a plain message if anything is wrong."""
    with open(path, encoding="utf-8-sig") as file:
        header, bets = parse(file.read())
    found = problems(bets)
    if found:
        more = f"\n  ...and {len(found) - 10} more" if len(found) > 10 else ""
        raise BadData("The data looks wrong:\n  " + "\n  ".join(found[:10]) + more)
    return header, bets


def summary(header, bets):
    """Counts for a first look. Says nothing about whether picks were right."""
    days = sorted(b["bet_at"].astimezone(NEW_YORK).date() for b in bets)
    votes = defaultdict(set)
    for b in bets:
        votes[b["market"]].add(b["player"])
    crowd = Counter(len(p) for p in votes.values())
    lines = [
        f"Exported {header['exported_at']}",
        f"{len(bets)} settled bets, {header['unsettled_bets']} still open",
        f"{days[0]} to {days[-1]} (New York), {len(set(days))} days with bets",
        f"{len({b['player'] for b in bets})} players on {len(votes)} markets",
        f"Bets by result: {dict(Counter(b['result'] for b in bets))}",
        f"Bets by environment: {dict(Counter(b['environment'] for b in bets))}",
        f"Founder bets: {sum(b['founder'] for b in bets)}",
        f"Markets by number of players: {dict(sorted(crowd.items()))}",
        f"Missing: line {sum(not b['line'] for b in bets)}, stop {sum(not b['stop'] for b in bets)}, "
        f"estimate at bet {sum(b['engine_yes_at_bet'] is None for b in bets)}, "
        f"estimate at cutoff {sum(b['engine_yes_at_cutoff'] is None for b in bets)}",
    ]
    return "\n".join(lines)


if __name__ == "__main__":
    try:
        print(summary(*load(sys.argv[1])))
    except BadData as error:
        sys.exit(f"STOPPED: {error}")
