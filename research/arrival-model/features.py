"""Everything known about a prediction at the moment it was made.

Watcher reads feed files one at a time, in time order, and writes each row straight away. It never sees a later
file, so a row can't contain anything from the future. tests/ and checks.py prove that on made-up and real files.
"""
from collections import defaultdict
from datetime import datetime, timedelta

from common import A, feed

# One row per train, stop and range: the first reading at or below the middle of the range (1, 3.5, 7.5, 12.5 and
# 17.5 minutes). The accuracy project takes the reading CLOSEST to the middle, which can only be known afterwards.
MARKS = [(name, lo, (lo + hi) / 2) for name, lo, hi in A.RANGES]
LOOKBACK = (60, 120, 300)       # seconds, for how the prediction has been changing
RECENT = 3600                   # the last train's miss is forgotten after an hour


class Seen:
    """What the feed has shown so far about one train. `trains` and `last` are what A.who_is_who needs."""

    def __init__(self, key, ts):
        self.key, self.first, self.last, self.trains = key, ts, ts, []
        self.stopped, self.picked = {}, {}
        self.first_arrival, self.changes = {}, defaultdict(list)
        self.origin = self.ahead = self.veh = None
        self.lists = 0
        self.left_origin = False


def planned_departure(key, near):
    """Planned departure as epoch seconds, from the trip ID. IDs may be 24 hours off, so take the closest to `near`."""
    head = key[1][:6]
    if not head.isdigit():
        return None
    midnight = datetime.strptime(key[0], "%Y%m%d").replace(tzinfo=A.NY)
    options = [(midnight + timedelta(days=d)).timestamp() + int(head) * 0.6 for d in (-1, 0, 1)]
    return min(options, key=lambda t: abs(t - near))


def value_at(changes, when):
    """The prediction on show at a past moment, from [(time, predicted arrival)] kept whenever it changed."""
    return next((arr for ts, arr in reversed(changes) if ts <= when), None)


class Watcher:
    def __init__(self, line):
        self.line, self.by_id, self.rows, self.ts = line, defaultdict(list), [], None
        self.last_stop = {}         # stop -> when any train was last seen stopping there
        self.last_miss = {}         # (stop, range) -> (when we learned it, miss) for the latest train of this line

    def see(self, loaded):
        path, _, ts, found = loaded
        if ts is None or (self.ts is not None and ts <= self.ts):
            return                  # damaged or repeated file: A.track skips the same ones
        self.ts = ts
        here = defaultdict(list)
        for (date, tid, _), t in found.items():
            here[date, tid].append(t)
        pairs = [(key, t, s) for key, entries in here.items() for t, s in A.who_is_who(self.by_id[key], entries)]
        now = []
        for key, t, s in pairs:     # first what every train is doing in this file ...
            if s is None:
                n = len(self.by_id[key]) + 1
                s = Seen(key if n == 1 else (*key, n), ts)
                self.by_id[key].append(s)
            self.update(s, t, ts)
            now.append((t, s))
        arrivals = None
        for t, s in now:            # ... then the predictions
            if A.line_of(t["route"]) != self.line or not t["stops"]:
                continue
            for stop, arr, name in self.new_picks(s, t, ts):
                if arrivals is None:
                    arrivals = defaultdict(list)
                    for t2, s2 in now:
                        for stop2, arr2, rel2 in t2["stops"] or ():
                            if arr2 and rel2 == 0 and t2["assigned"]:
                                arrivals[stop2].append((arr2, s2.key))
                self.rows.append(self.row(s, t, ts, stop, arr, name, arrivals[stop], path))

    def update(self, s, t, ts):
        s.last = ts
        if t["train"] and (not s.trains or s.trains[-1] != t["train"]):
            s.trains.append(t["train"])
        if t["veh"]:
            stop, status, vts = t["veh"]
            s.veh = t["veh"]
            if s.origin and stop and stop != s.origin:
                s.left_origin = True
            if status == feed.STOPPED and stop and vts and stop not in s.stopped:
                s.stopped[stop] = vts
                self.last_stop[stop] = max(vts, self.last_stop.get(stop, 0))
                for name, _, _ in MARKS:
                    if (stop, name) in s.picked:
                        self.last_miss[stop, name] = (ts, vts - s.picked[stop, name])
        if t["stops"] is None:
            return
        ahead = tuple(x for x, _, rel in t["stops"] if rel == 0)
        if ahead != s.ahead:
            s.ahead, s.lists = ahead, s.lists + 1
        if s.lists == 1 and t["stops"] and t["stops"][0][1] is None:
            s.origin = t["stops"][0][0]         # the first station has no predicted arrival

    def new_picks(self, s, t, ts):
        for stop, arr, rel in t["stops"]:
            if arr is None or rel != 0 or stop in s.stopped or stop == s.origin:
                continue
            s.first_arrival.setdefault(stop, arr)
            if not s.changes[stop] or s.changes[stop][-1][1] != arr:
                s.changes[stop].append((ts, arr))
            for name, lo, mark in MARKS:
                if lo <= arr - ts <= mark and (stop, name) not in s.picked:
                    s.picked[stop, name] = arr
                    yield stop, arr, name

    def row(self, s, t, ts, stop, arr, name, arrivals, path):
        local = datetime.fromtimestamp(ts, A.NY)
        before = [a for a, key in arrivals if a < arr and key != s.key]
        left = self.last_stop.get(stop)
        ahead = max(before) if before else left
        learned, miss = self.last_miss.get((stop, name), (None, None))
        fresh = learned is not None and ts - learned <= RECENT
        planned = planned_departure(s.key, s.first)
        stop_, status, vts = s.veh or (None, None, None)
        out = dict(
            key=s.key, stop_id=stop, minutes_away=name, made=ts, predicted=arr, source_file=path,
            lead_s=arr - ts, hour=local.hour + local.minute / 60, weekday=local.weekday(), weekend=int(local.weekday() >= 5),
            direction=stop[-1:], assigned=int(bool(t["assigned"])),
            stops_away=s.ahead.index(stop), left_origin=int(s.left_origin),
            stopped_now=None if status is None else int(status == feed.STOPPED),
            since_position_s=None if not vts else ts - vts,
            since_planned_departure_s=None if planned is None else ts - planned,
            # only when we saw the train listed before it set off: the first listing is the timetable's time
            late_s=arr - s.first_arrival[stop] if s.origin else None,
            gap_ahead_s=None if ahead is None else arr - ahead, ahead_already_left=int(not before),
            last_train_miss_s=miss if fresh else None, last_train_age_s=ts - learned if fresh else None)
        for n in LOOKBACK:
            old = value_at(s.changes[stop], ts - n)
            out[f"change_{n}s"] = None if old is None else arr - old
        return out


FEATURES = ["lead_s", "hour", "weekday", "weekend", "stop_id", "direction", "assigned", "stops_away", "left_origin",
            "stopped_now", "since_position_s", "since_planned_departure_s", "late_s", "gap_ahead_s", "ahead_already_left",
            "last_train_miss_s", "last_train_age_s", *(f"change_{n}s" for n in LOOKBACK), "usual_miss_s", "usual_miss_n"]
