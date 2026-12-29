"""Run the crowd test: get the bets, check them, score them, save a dated report.

python run.py                  refresh with a read-only token if .env has one, otherwise use the newest saved export
python run.py --input FILE     use this export
python run.py --from-claude    use the export Claude Code just ran (this is what /crowd-report does)
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bets as loader
import report
import score
from bets import BadData

HERE = Path(__file__).resolve().parent
DATA, RUNS = HERE / "data", HERE / "runs"


def read_env():
    file = HERE / ".env"
    lines = file.read_text(encoding="utf-8").splitlines() if file.exists() else []
    return dict(line.strip().split("=", 1) for line in lines if "=" in line and not line.startswith("#"))


def from_supabase(project, token):
    """Run export.sql through Supabase's read-only endpoint, which can't change anything."""
    request = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{project}/database/query/read-only",
        data=json.dumps({"query": (HERE / "export.sql").read_text(encoding="utf-8")}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "crowd-wisdom"})
    try:
        with urllib.request.urlopen(request, timeout=60) as reply:
            return json.load(reply)[0]["export"]
    except urllib.error.HTTPError as error:
        raise BadData(f"Supabase refused the refresh (error {error.code}). The token in .env may have expired.") from None
    except (urllib.error.URLError, TimeoutError):
        raise BadData("Couldn't reach Supabase. Check your connection, or use --input with a saved export.") from None


def from_claude():
    """Find the export Claude Code ran in the last hour, in its own saved session on this computer.

    Reading it from there avoids Claude retyping the data. The checksum still has to match.
    """
    folder = Path(os.environ.get("CLAUDE_CONFIG_DIR", Path.home() / ".claude")) / "projects"
    now, newest = datetime.now(timezone.utc), None
    for file in [*folder.rglob("*.jsonl"), *folder.rglob("tool-results/*.txt")]:
        if time.time() - file.stat().st_mtime > 3600:
            continue
        text = file.read_text(encoding="utf-8", errors="ignore")
        for match in re.finditer(re.escape(loader.START) + r"; rows=\d+; md5=\w+; exported_at=([\dT:Z-]+)", text):
            exported = datetime.fromisoformat(match[1])
            if now - timedelta(hours=1) < exported < now + timedelta(minutes=5) and (not newest or exported > newest[0]):
                newest = exported, text[match.start():text.find(loader.END, match.start()) + len(loader.END)]
    if not newest:
        raise BadData("No export from Claude in the last hour. Ask Claude to run export.sql first, or use --input.")
    return newest[1]


def get_export(args):
    """Return the export text and where it came from."""
    env = read_env()
    if args.input:
        return Path(args.input).read_text(encoding="utf-8-sig"), "a file you chose"
    if args.from_claude:
        return from_claude(), "a fresh export run by Claude"
    if env.get("SUPABASE_READ_ONLY_TOKEN"):
        return from_supabase(env["SUPABASE_PROJECT_REF"], env["SUPABASE_READ_ONLY_TOKEN"]), "a fresh export from Supabase"
    saved = sorted(DATA.glob("bets-*.csv"))
    if not saved:
        raise BadData("There's no saved export yet. The README says how to get one.")
    return saved[-1].read_text(encoding="utf-8"), "the newest saved export (not refreshed)"


def load_and_save(text, settings):
    """Check the export, then keep a clean copy so the next run can use it."""
    header, bets = loader.parse(text)
    loader.stop_if_wrong(bets)
    if int(header["cutoff_seconds_before_lock"]) != settings["cutoff_seconds_before_lock"]:
        raise BadData("The export used a different cutoff from settings.json. Change both, then export again.")
    copy = DATA / f"bets-{header['exported_at'].replace(':', '')}.csv"
    if not copy.exists():
        DATA.mkdir(exist_ok=True)
        clean = re.sub(r"\\+n", "\n", text).replace("\r\n", "\n")
        copy.write_text(clean[clean.find(loader.START):clean.find("\n" + loader.END)] + "\n" + loader.END + "\n",
                        encoding="utf-8", newline="\n")
    return header, bets


def last_run():
    saved = sorted(RUNS.glob("*/results.json"))
    return (saved[-1].parent.name, json.loads(saved[-1].read_text(encoding="utf-8"))) if saved else (None, None)


def compare(now, before, name):
    """What changed since the last run, including the rules."""
    if not before:
        return None
    if now["data"]["exported_at"] > before["data"]["exported_at"] and now["data"]["settled_bets"] < before["data"]["settled_bets"]:
        raise BadData(f"This newer export has {now['data']['settled_bets']} settled bets, but the last run had "
                      f"{before['data']['settled_bets']}. Settled bets shouldn't disappear.")
    figures = {
        "Verdict": lambda r: r["main"]["verdict"],
        "Settled bets": lambda r: r["data"]["settled_bets"],
        "Players": lambda r: r["data"]["players"],
        "Markets counted, any crowd size": lambda r: r["main"]["all_markets"]["markets"],
        "Markets that count toward the verdict": lambda r: r["main"]["score"]["markets"],
        "Brier change from adding picks, any crowd size": lambda r: r["main"]["all_markets"].get("improvement"),
        "Brier change from adding picks, verdict markets": lambda r: r["main"]["score"].get("improvement"),
    }
    old, new = before["settings"], now["settings"]
    return {
        "previous_run": name,
        "same_data": now["data"]["fingerprint"] == before["data"].get("fingerprint"),
        "settings_changed": [{"name": k, "before": old.get(k), "after": new.get(k)}
                             for k in sorted({*old, *new}) if old.get(k) != new.get(k)],
        "figures": [{"name": k, "before": get(before), "after": get(now)} for k, get in figures.items()],
    }


def limits(main, settings):
    """What the reader should keep in mind. These go into every report and summary."""
    players, markets = settings["verdict_min_players_per_market"], settings["verdict_min_markets"]
    notes = []
    if main["verdict"] == score.NOT_ENOUGH:
        notes.append(f"There isn't enough data for a verdict. It needs {markets} markets with {players}+ players over "
                     f"{settings['verdict_min_days']} days, and so far there are {main['score']['markets']} over {main['score']['days']}.")
        notes.append("Everything under 'First look' is too small to trust and doesn't count toward the verdict.")
    sizes = [g for g in main["crowd_sizes"] if g["markets"]]
    if sizes and all(g["to"] == 1 for g in sizes):
        notes.append("Every market so far has one player, so the first look shows individual picks, not a crowd.")
    if main["founder_included"]:
        notes.append("The main result includes the founder account, who may know things ordinary players don't.")
    notes.append("'Crowd hurts' would mean that adding picks made the forecast worse, not that players are bad at predicting.")
    notes.append("In made-up tests with 250 markets, the test missed a crowd that really knew something about 1 time in 3. "
                 "So 'No clear difference' doesn't prove that players know nothing.")
    notes.append("Each rerun is another chance of a false alarm, so be wary of a verdict that appears once and then goes away.")
    return notes


def fingerprint(bets):
    """The same bets always give the same value, even though every export reshuffles the player numbers."""
    rows = sorted(repr((b["market"], b["side"], b["stake"], b["bet_at"], b["result"])) for b in bets)
    return hashlib.md5("\n".join(rows).encode()).hexdigest()


def analyse(text, source, settings, now):
    header, bets = load_and_save(text, settings)
    days = sorted(b["bet_at"].astimezone(loader.NEW_YORK).date().isoformat() for b in bets)
    founder = settings["founder_in_main_result"]
    main = score.analyse(bets, settings, founder)
    results = {
        "created_at": now.isoformat(timespec="seconds"),
        "data": {"source": source, "exported_at": header["exported_at"], "fingerprint": fingerprint(bets),
                 "settled_bets": len(bets), "open_bets": int(header["unsettled_bets"]),
                 "players": len({b["player"] for b in bets}), "first_bet": days[0], "last_bet": days[-1]},
        "main": main,
        "other": score.analyse(bets, settings, not founder),
        "limits": limits(main, settings),
        "settings": settings,
    }
    name, before = last_run()
    results["since_last_run"] = compare(results, before, name)
    return results


def main():
    parser = argparse.ArgumentParser(description="Do players' picks beat the engine's odds?")
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument("--input", help="use this saved export")
    choice.add_argument("--from-claude", action="store_true", help="use the export Claude Code just ran")
    args = parser.parse_args()
    now = datetime.now().astimezone()
    try:
        settings = json.loads((HERE / "settings.json").read_text(encoding="utf-8"))
        text, source = get_export(args)
        results = analyse(text, source, settings, now)
    except (BadData, OSError) as error:
        sys.exit(f"STOPPED, nothing was saved to runs.\n{error}")
    folder = RUNS / now.strftime("%Y-%m-%d_%H%M%S")
    folder.mkdir(parents=True)
    (folder / "results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    (folder / "settings.json").write_text(json.dumps(settings, indent=2), encoding="utf-8")
    (folder / "report.html").write_text(report.build(results), encoding="utf-8")
    main_result = results["main"]
    print(f"{main_result['verdict']}. {main_result['reason']}")
    print(f"Data: {source}, exported {results['data']['exported_at']}, {results['data']['settled_bets']} settled bets.")
    print(f"Still needed: {main_result['more_markets_needed']} markets and {main_result['more_days_needed']} days with enough players.")
    print(f"Report: {folder / 'report.html'}")


if __name__ == "__main__":
    main()
