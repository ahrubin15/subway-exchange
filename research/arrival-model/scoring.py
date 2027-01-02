"""The three guesses we compare, and how they are scored. Step 2 and step 3 both use this file."""
import numpy as np
import pandas as pd

import common

PLACE = ["stop_id", "minutes_away"]         # a stop ID includes its direction
LATER = common.SETTINGS["arrivals_later_s"]
NAMES = {"mta": "MTA unchanged", "simple": "MTA + usual miss", "model": "Model"}


def usual_table(t):
    """The simple fix: the middle (median) miss for each stop, direction and range. The median gives the smallest
    average miss, so this is the strongest version of the simple fix."""
    return t.groupby(PLACE).miss_s.median()


def simple_fix(table, t):
    got = table.reindex(pd.MultiIndex.from_frame(t[PLACE])).to_numpy()
    return np.where(np.isnan(got), table.median(), got)


def errors(miss, guesses, later=0):
    """Seconds each guess is off. `later` asks: what if trains really arrive that much later than the feed says?

    The fixes learn from measured arrivals, so learning from later ones would add exactly `later` to both.
    Their own errors stay the same, and only the MTA's change."""
    out = {"mta": miss + later}
    for name, g in guesses.items():
        out[name] = miss - g
    return pd.DataFrame(out)


def table_of(e):
    a = e.abs()
    return pd.DataFrame({"average miss": a.mean(), "median miss": a.median(), "over 2 min, %": 100 * (a > 120).mean()}).rename(index=NAMES)
