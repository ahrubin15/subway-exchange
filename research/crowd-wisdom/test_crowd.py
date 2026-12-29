"""Tests. They use made-up data only and never open a real export.  Run:  python -m unittest"""
import hashlib
import io
import json
import os
import re
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

import bets as loader
import check_summary
import madeup
import report
import run
import score

HERE = Path(__file__).parent
SETTINGS = json.loads((HERE / "settings.json").read_text())
COLUMNS = ("player,founder,environment,market,line,stop,side,stake,bet_at,engine_yes_at_bet,"
           "lock_at,cutoff_at,cutoff_estimate_at,engine_yes_at_cutoff,result,settled_at")


def made_up(count=1, crowd="knows something", seed=1):
    return madeup.make_bets(crowd, count, seed)


def as_export(bets, environment="p5_beta", exported_at="2030-01-01T00:00:00Z"):
    """Write made-up bets in the export format, to test the loader."""
    def cell(value):
        return value.isoformat() if hasattr(value, "isoformat") else str(value).lower() if isinstance(value, bool) else str(value)
    rows = [",".join(cell({**b, "environment": environment}[c]) for c in COLUMNS.split(",")) for b in bets]
    md5 = hashlib.md5("\n".join(rows).encode()).hexdigest()
    return "\n".join([f"{loader.START}; rows={len(rows)}; md5={md5}; exported_at={exported_at}; "
                      "cutoff_seconds_before_lock=0; unsettled_bets=0", COLUMNS, *rows, loader.END])


def pick(bet, player, side, seconds_before_lock, **changes):
    return {**bet, "player": player, "side": side, "bet_at": bet["lock_at"] - timedelta(seconds=seconds_before_lock), **changes}


class Loading(unittest.TestCase):
    def test_every_way_of_saving_the_export_reads_the_same(self):
        text = as_export(made_up())
        expected = loader.parse(text)
        self.assertEqual(loader.parse('export\r\n"' + text.replace("\n", "\r\n") + '"\r\n'), expected)  # SQL editor CSV
        self.assertEqual(loader.parse('[{"export":"' + text.replace("\n", "\\n") + '"}]'), expected)     # tool result
        self.assertEqual(loader.parse('{\\"export\\":\\"' + text.replace("\n", "\\\\n") + '\\"}'), expected)

    def test_changed_or_cut_files_are_refused(self):
        text = as_export(made_up())
        for broken in (text.replace(",10.0,", ",99.0,", 1), text.replace(loader.END, ""), text.replace("rows=", "rows=1"), "hello"):
            with self.assertRaises(loader.BadData):
                loader.parse(broken)

    def test_made_up_data_is_refused_as_real_data(self):
        self.assertTrue(any("made_up" in p for p in loader.problems(made_up())))

    def test_impossible_bets_are_reported(self):
        good = [{**b, "environment": "p5_beta"} for b in made_up()]
        self.assertEqual(loader.problems(good), [])
        late = timedelta(seconds=1)
        for change in ({"bet_at": good[0]["lock_at"] + late}, {"cutoff_estimate_at": good[0]["cutoff_at"] + late},
                       {"settled_at": good[0]["lock_at"] - late}, {"engine_yes_at_cutoff": 1.2}, {"side": "MAYBE"},
                       {"result": "NO" if good[0]["result"] == "YES" else "YES"}):
            self.assertTrue(loader.problems([{**good[0], **change}, *good[1:]]), change)
        self.assertTrue(loader.problems(good + good[:1]))

    def test_export_query_only_reads(self):
        sql = re.sub(r"--.*", "", (HERE / "export.sql").read_text()).lower()
        sql = re.sub(r"'[^']*'", "''", sql).strip()  # ignore quoted text
        self.assertTrue(sql.startswith("with"))
        self.assertNotIn(";", sql.rstrip(";"))  # one statement
        self.assertNotRegex(sql, r"\b(insert|update|delete|drop|alter|create|grant|truncate|call|do|copy)\b")
        self.assertNotRegex(sql, r"\b(username|email)\b")


class Votes(unittest.TestCase):
    def setUp(self):
        self.bet = made_up()[0]

    def votes(self, bets, founder=True):
        markets, left_out = score.build_markets(bets, SETTINGS, founder)
        return (markets[0]["votes"] if markets else {}), left_out

    def test_one_vote_each_and_the_last_pick_counts(self):
        bets = [pick(self.bet, 1, "NO", 5), pick(self.bet, 1, "YES", 50, stake=250.0), pick(self.bet, 2, "YES", 9)]
        self.assertEqual(self.votes(bets)[0], {1: -1, 2: 1})

    def test_picks_after_the_cutoff_are_ignored(self):
        early = self.bet["lock_at"] - timedelta(seconds=30)
        bets = [pick(self.bet, 1, "YES", 40, cutoff_at=early), pick(self.bet, 1, "NO", 10, cutoff_at=early)]
        self.assertEqual(self.votes(bets)[0], {1: 1})

    def test_what_is_left_out(self):
        for change in ({"environment": "test"}, {"result": "VOID"}, {"engine_yes_at_cutoff": None},
                       {"cutoff_estimate_at": self.bet["cutoff_at"] - timedelta(seconds=91)}):
            votes, left_out = self.votes([{**self.bet, **change}])
            self.assertEqual((votes, sum(left_out.values())), ({}, 1), change)
        founder = [{**self.bet, "founder": True}]
        self.assertEqual((len(self.votes(founder, True)[0]), len(self.votes(founder, False)[0])), (1, 0))


class Forecast(unittest.TestCase):
    def test_agreed_worked_example(self):
        for votes, expected in (([1], 0.7186), ([1] * 5 + [-1], 0.7403), ([], 0.7057)):
            self.assertAlmostEqual(score.crowd_forecast(0.705673, votes, SETTINGS), expected, places=4)

    def test_fewer_players_move_it_less_and_both_sides_are_treated_alike(self):
        moves = [score.crowd_forecast(0.5, [1] * n, SETTINGS) for n in (1, 5, 10, 1000)]
        self.assertEqual(moves, sorted(moves))
        self.assertLess(moves[-1], 2 / 3)
        self.assertAlmostEqual(score.crowd_forecast(0.3, [1, 1], SETTINGS), 1 - score.crowd_forecast(0.7, [-1, -1], SETTINGS))

    def test_results_never_change_a_forecast(self):
        bets = made_up(20)
        flipped = [{**b, "result": "NO" if b["result"] == "YES" else "YES"} for b in bets]
        a, b = (score.build_markets(x, SETTINGS, True)[0] for x in (bets, flipped))
        self.assertEqual([(m["engine"], m["votes"]) for m in a], [(m["engine"], m["votes"]) for m in b])

    def test_brier_by_hand(self):
        market = {"engine": 0.6, "votes": {}, "yes": True, "day": "2030-01-01"}
        result = score.score([market, {**market, "engine": 0.2, "yes": False, "day": "2030-01-02"}], SETTINGS)
        self.assertAlmostEqual(result["engine_brier"], (0.16 + 0.04) / 2)
        self.assertAlmostEqual(result["improvement"], 0)
        picks = score.score([{**market, "votes": {1: 1, 2: -1}}], SETTINGS)
        self.assertEqual((picks["picks"], picks["picks_right"]), (2, 1))
        self.assertAlmostEqual(picks["picks_right_predicted_by_odds"], 0.6 + 0.4)


class Verdicts(unittest.TestCase):
    def judge(self, crowd, markets=600):
        return score.analyse(made_up(markets, crowd, seed=1), SETTINGS, True)

    def test_right_verdict_for_each_kind_of_crowd(self):
        for crowd in madeup.CROWDS:
            self.assertEqual(self.judge(crowd)["verdict"], madeup.EXPECTED.get(crowd, score.NO_DIFFERENCE), crowd)

    def test_two_insiders_are_caught_by_the_two_player_check(self):
        runs = [score.judge(score.build_markets(made_up(600, "two insiders", seed), SETTINGS, True)[0], SETTINGS)
                for seed in range(30)]
        self.assertGreater(sum("two players" in r["reason"] for r in runs), 15)  # it often looks like "Crowd helps"...
        self.assertLessEqual(sum(r["verdict"] == score.HELPS for r in runs), 1)   # ...but almost never gets that verdict

    def test_too_few_markets_never_gets_a_verdict(self):
        few = self.judge("knows something", SETTINGS["verdict_min_markets"] - 1)
        self.assertEqual((few["verdict"], few["more_markets_needed"]), (score.NOT_ENOUGH, 1))
        small_crowds = [b for b in made_up(600) if b["player"] < 20]
        markets = [m for m in score.build_markets(small_crowds, SETTINGS, True)[0] if len(m["votes"]) < 5]
        self.assertEqual(score.judge(markets, SETTINGS)["verdict"], score.NOT_ENOUGH)

    def test_wrong_verdicts_are_rare(self):
        runs = 100
        seen = madeup.table(400, runs)
        self.assertGreaterEqual(seen["knows something"][score.HELPS], 0.8 * runs)
        self.assertGreaterEqual(seen["is wrong"][score.HURTS], 0.9 * runs)
        for crowd in set(madeup.CROWDS) - set(madeup.EXPECTED):
            self.assertLessEqual(seen[crowd][score.HELPS], 0.05 * runs, crowd)
            self.assertLessEqual(seen[crowd][score.HURTS], 0.15 * runs, crowd)


class Command(unittest.TestCase):
    """The whole command, in a temporary folder."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.write("settings.json", json.dumps(SETTINGS))
        self.write("export.sql", "select 1")
        for name, value in (("HERE", self.folder), ("DATA", self.folder / "data"), ("RUNS", self.folder / "runs")):
            patch = mock.patch.object(run, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def write(self, name, text):
        (self.folder / name).write_text(text, encoding="utf-8")
        return str(self.folder / name)

    def run_it(self, *args):
        """Run the command and return the newest results. Each run gets its own second, as in real use."""
        self.clock = getattr(self, "clock", datetime(2030, 2, 1, tzinfo=timezone.utc)) + timedelta(minutes=1)
        with mock.patch("sys.argv", ["run.py", *args]), mock.patch("sys.stdout", io.StringIO()), mock.patch.object(run, "datetime", wraps=datetime) as clock:
            clock.now.side_effect = lambda tz=None: self.clock if tz is None else datetime.now(tz)
            run.main()
        self.latest = sorted((self.folder / "runs").iterdir())[-1]
        return json.loads((self.latest / "results.json").read_text(encoding="utf-8"))

    def test_saves_a_dated_folder_and_reuses_the_saved_data(self):
        first = self.run_it("--input", self.write("a.csv", as_export(made_up(30))))
        self.assertEqual({f.name for f in self.latest.iterdir()}, {"report.html", "results.json", "settings.json"})
        self.assertEqual((first["main"]["verdict"], first["since_last_run"]), (score.NOT_ENOUGH, None))
        second = self.run_it()
        self.assertEqual(second["main"], first["main"])
        self.assertTrue(second["since_last_run"]["same_data"])
        self.assertEqual(second["since_last_run"]["settings_changed"], [])
        self.assertEqual((self.latest / "report.html").read_text(encoding="utf-8"), report.build(second))

    def test_same_bets_count_as_the_same_data_when_player_numbers_are_reshuffled(self):
        bets = made_up(30)
        self.run_it("--input", self.write("a.csv", as_export(bets)))
        shuffled = [{**b, "player": 100 - b["player"]} for b in bets]
        self.assertTrue(self.run_it("--input", self.write("b.csv", as_export(shuffled)))["since_last_run"]["same_data"])
        more = bets + [{**b, "market": "new-" + b["market"]} for b in bets]
        self.assertFalse(self.run_it("--input", self.write("c.csv", as_export(more)))["since_last_run"]["same_data"])

    def test_says_when_the_rules_changed(self):
        self.run_it("--input", self.write("a.csv", as_export(made_up(30))))
        self.write("settings.json", json.dumps({**SETTINGS, "verdict_min_markets": 350}))
        changed = self.run_it()["since_last_run"]["settings_changed"]
        self.assertEqual(changed, [{"name": "verdict_min_markets", "before": 250, "after": 350}])
        self.assertIn("The rules changed since the last run", (self.latest / "report.html").read_text(encoding="utf-8"))

    def test_stops_and_saves_nothing_when_the_data_looks_wrong(self):
        good = made_up(30)
        self.run_it("--input", self.write("a.csv", as_export(good)))
        runs = len(list((self.folder / "runs").iterdir()))
        late = [{**good[0], "bet_at": good[0]["lock_at"] + timedelta(seconds=1)}, *good[1:]]
        for text, message in ((as_export(late), "after the market locked"), ("rubbish", "complete"),
                              (as_export(good, "made_up"), "unknown environment"),
                              (as_export(good).replace("before_lock=0", "before_lock=30"), "different cutoff"),
                              (as_export(good[:50], exported_at="2030-01-02T00:00:00Z"), "shouldn't disappear")):
            with self.assertRaises(SystemExit) as stop:
                self.run_it("--input", self.write("b.csv", text))
            self.assertIn(message, str(stop.exception))
        self.assertEqual(len(list((self.folder / "runs").iterdir())), runs)

    def test_refresh_with_a_token_uses_the_read_only_endpoint_and_never_shows_it(self):
        self.write(".env", "SUPABASE_PROJECT_REF=abc\nSUPABASE_READ_ONLY_TOKEN=made-up-token\n")
        reply = io.BytesIO(json.dumps([{"export": as_export(made_up(30))}]).encode())
        with mock.patch("urllib.request.urlopen", return_value=reply) as ask:
            self.run_it()
        self.assertTrue(ask.call_args[0][0].full_url.endswith("/abc/database/query/read-only"))
        refused = urllib.error.HTTPError("", 401, "", None, None)
        with mock.patch("urllib.request.urlopen", side_effect=refused), self.assertRaises(SystemExit) as stop:
            self.run_it()
        self.assertIn("401", str(stop.exception))
        saved = "".join(f.read_text(encoding="utf-8") for f in self.folder.rglob("*") if f.is_file() and f.name != ".env")
        self.assertNotIn("made-up-token", saved + str(stop.exception))

    def test_finds_the_export_claude_just_ran(self):
        now = datetime.now(timezone.utc)
        session = self.folder / "projects" / "p"
        session.mkdir(parents=True)
        for name, age, count in (("old", 2, 10), ("new", 0, 30)):
            text = as_export(made_up(count), exported_at=f"{now - timedelta(hours=age):%Y-%m-%dT%H:%M:%SZ}")
            (session / f"{name}.jsonl").write_text(json.dumps({"result": json.dumps([{"export": text}])}), encoding="utf-8")
        with mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": str(self.folder)}):
            self.assertEqual(self.run_it("--from-claude")["data"]["settled_bets"], len(made_up(30)))
            (session / "new.jsonl").unlink()
            with self.assertRaises(SystemExit):
                self.run_it("--from-claude")


class Summary(unittest.TestCase):
    def test_only_accepts_the_real_verdict_limits_and_numbers(self):
        results = {"main": {"verdict": "Not enough data", "improvement": -0.00185, "share": 0.752, "markets": 1234},
                   "limits": ["It needs 250 markets."], "last_bet": "2030-01-27"}
        good = "# Not enough data\n\n1,234 markets to January 27. 75% said YES, and it got 0.0019 worse.\n\n- It needs\n  250 markets.\n"
        self.assertEqual(check_summary.problems(good, results), [])
        for old, new in (("Not enough data", "Crowd helps"), ("0.0019", "0.0021"), ("1,234", "1,235"), ("It needs", "It only needs")):
            self.assertEqual(len(check_summary.problems(good.replace(old, new), results)), 1, new)


if __name__ == "__main__":
    unittest.main()
