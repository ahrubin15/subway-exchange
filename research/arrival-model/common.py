"""Shared settings, and the link to the existing accuracy project, whose code is used unchanged."""
import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
SETTINGS = json.loads((HERE / "settings.json").read_text())
ACCURACY = Path(os.environ.get("MTA_ACCURACY_DIR") or HERE / SETTINGS["accuracy_project"]).resolve()
if not ACCURACY.exists() and "MTA_ACCURACY_DIR" not in os.environ:
    ACCURACY = HERE / "accuracy_code"   # a copy of the code only: no feed files, downloader or keys
if not (ACCURACY / "analyze.py").exists():
    raise SystemExit(f"Can't find the accuracy project at {ACCURACY}. Set MTA_ACCURACY_DIR to its folder.")
sys.dont_write_bytecode = True          # leave that folder exactly as it was
sys.path.append(str(ACCURACY))

import analyze as A                     # noqa: E402  follows trains and decides when they arrived
import feed                             # noqa: E402  reads the saved feed files


def days_between(first, last):
    a, b = (datetime.strptime(d, "%Y-%m-%d") for d in (first, last))
    return [(a + timedelta(days=n)).strftime("%Y-%m-%d") for n in range((b - a).days + 1)]


def train_days():
    return days_between(*SETTINGS["train_days"])
