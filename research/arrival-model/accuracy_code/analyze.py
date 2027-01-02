"""Turn cached feed files into one row per prediction, each in exactly one group.

Everything here is a pure function of the files, so running it twice gives the same rows.
"""
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from contextlib import nullcontext
from datetime import datetime, timedelta
from statistics import median
from zoneinfo import ZoneInfo

import feed

NY = ZoneInfo("America/New_York")
# minutes-away ranges in seconds: low <= lead < high; the target is the middle
RANGES = [("0-2", 0, 120), ("2-5", 120, 300), ("5-10", 300, 600), ("10-15", 600, 900), ("15-20", 900, 1200)]
BEFORE, AFTER = 3600, 3 * 3600   # extra data read either side of the day
GAP = 90                         # seconds between feed readings that count as a data gap
ID_GAP = 300                     # longest pause allowed between an old trip ID and its replacement
RETIMED = 3                      # minutes a replacement may be planned from the original departure
SHORT_NOTICE = 25                # normal trips are listed 30+ minutes ahead; later than this, a train was added

MATCHED, PASSED, ID_CHANGED = "matched", "passed, time unknown", "trip ID changed"
GHOST, DATA_GAP, OTHER = "possible ghost train", "data gap", "explained, not a ghost"
GROUPS = [MATCHED, PASSED, ID_CHANGED, OTHER, GHOST, DATA_GAP]


def line_of(route):
    """6X (the <6> express) is part of the 6, 7X part of the 7, FX part of the F."""
    return route[:-1] if route in ("6X", "7X", "5X", "FX") else route


def day_bounds(day):
    start = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=NY)
    end = (start + timedelta(days=1)).replace(tzinfo=NY)
    return start.timestamp(), end.timestamp()


class Trip:
    """Everything seen under one trip ID on one service date."""
    __slots__ = ("key", "route", "trains", "first", "last", "stopped", "veh", "lists",
                 "best", "assigned_at", "origin_stop", "last_pred", "absences")

    def __init__(self, key, route, ts):
        self.key, self.route, self.first, self.last = key, route, ts, ts
        self.trains = []        # NYCT train IDs, in order seen
        self.stopped = {}       # stop -> (vehicle time, feed time, file, listed arrival) at the first stopped reading
        self.veh = []           # (feed time, stop, status, vehicle time), only when it changes
        self.lists = []         # [stops still ahead, first feed time, last feed time]
        self.best = {}          # (stop, range) -> the chosen prediction
        self.last_pred = {}     # stop -> (feed time, predicted arrival)
        self.assigned_at = None
        self.origin_stop = None
        self.absences = []      # (last seen, seen again) when the trip left the feed for a while


def same_train(a, b):
    """Train IDs start with a status character that changes along the way. The rest names the train."""
    return a[1:] == b[1:]


def who_is_who(known, entries):
    """Pair this file's entries for one trip ID with the trains already followed under it.

    Usually there is one of each. When two trains share a trip ID, the train ID tells them apart.
    Returns [(entry, Trip or None)]; None means a train not seen before.
    """
    if len(entries) == 1 and len(known) == 1:
        return [(entries[0], known[0])]
    free, out, left = list(known), [], []
    for t in entries:
        match = next((k for k in free if k.trains and same_train(k.trains[-1], t["train"])), None)
        if match:
            free.remove(match); out.append((t, match))
        else:
            left.append(t)
    free.sort(key=lambda k: k.last)
    return out + [(t, free.pop() if free else None) for t in left]


def track(files, lines, workers=12):
    """Read files in time order. Returns (trips, feed times, problems)."""
    trips, times, problems, by_id = {}, [], [], defaultdict(list)
    with ProcessPoolExecutor(workers) if workers else nullcontext() as pool:
        for path, ftime, ts, found in (pool.map(feed.load, files, chunksize=24) if workers else map(feed.load, files)):
            if ts is None:
                problems.append((path, found)); continue
            if times and ts <= times[-1]:
                problems.append((path, "feed time did not move forward")); continue
            times.append(ts)
            here = defaultdict(list)
            for (date, tid, _), t in found.items():
                here[date, tid].append(t)
            pairs = [(key, t, trip) for key, entries in here.items() for t, trip in who_is_who(by_id[key], entries)]
            for key, t, trip in pairs:
                if trip is None:
                    n = len(by_id[key]) + 1
                    key = key if n == 1 else (*key, n)
                    trip = trips[key] = Trip(key, t["route"], ts)
                    by_id[key[:2]].append(trip)
                elif ts - trip.last > GAP:
                    trip.absences.append((trip.last, ts))
                trip.last = ts
                if t["train"] and (not trip.trains or trip.trains[-1] != t["train"]):
                    trip.trains.append(t["train"])
                if t["assigned"] and trip.assigned_at is None:
                    trip.assigned_at = ts
                if t["veh"]:
                    stop, status, vts = t["veh"]
                    if not trip.veh or trip.veh[-1][1:] != (stop, status, vts):
                        trip.veh.append((ts, stop, status, vts))
                    if status == feed.STOPPED and stop and vts and stop not in trip.stopped:
                        listed = next((a for s, a, _ in t["stops"] or () if s == stop), None)
                        trip.stopped[stop] = (vts, ts, path, listed)
                stops = t["stops"]
                if stops is None:
                    continue
                ahead = tuple(s for s, _, rel in stops if rel == 0)
                if trip.lists and trip.lists[-1][0] == ahead:
                    trip.lists[-1][2] = ts
                else:
                    trip.lists.append([ahead, ts, ts])
                if len(trip.lists) == 1 and stops and stops[0][1] is None:
                    trip.origin_stop = stops[0][0]   # the first station has no predicted arrival
                if line_of(t["route"]) not in lines:
                    continue
                for stop, arr, rel in stops:
                    if arr is None or rel != 0 or stop in trip.stopped or stop == trip.origin_stop:
                        continue
                    trip.last_pred[stop] = (ts, arr)
                    lead = arr - ts
                    if not 0 <= lead < 1200:
                        continue
                    for name, lo, hi in RANGES:
                        if lead < hi:
                            break
                    miss = abs(lead - (lo + hi) / 2)
                    old = trip.best.get((stop, name))
                    if old is None or miss < old[0]:     # ties keep the earlier reading
                        trip.best[stop, name] = (miss, ts, arr, 1 if t["assigned"] else 0, path)
    return trips, times, problems


def code(trip):
    """(start date, origin time, route, direction): the part of an NYCT trip ID that survives a path change."""
    date, tid = trip.key[:2]
    head, _, tail = tid.partition("_")
    route, _, path = tail.partition("..")
    return date, head, line_of(route.rstrip(".")), path[:1]


def planned_departure(trip):
    """Planned departure in minutes after midnight, from the trip ID (hundredths of a minute).

    Trips that leave just before midnight are often written with 24 hours added."""
    head = trip.key[1][:6]
    return int(head) / 100 % 1440 if head.isdigit() else None


def notice(trip):
    """Minutes from the first time the feed listed a trip to its planned departure."""
    planned, seen = planned_departure(trip), datetime.fromtimestamp(trip.first, NY)
    if planned is None:
        return None
    return (planned - seen.hour * 60 - seen.minute - seen.second / 60 + 720) % 1440 - 720


def next_stops(trip):
    return trip.lists[-1][0] if trip.lists else ()


def last_move(trip):
    """(feed time, stops from the train's position onward) at its last real move, or (None, ()).

    A trip ID is sometimes handed to a later train, so the position jumps back down the line.
    Anything after such a jump is a different train and is ignored here.
    """
    order = list(dict.fromkeys(s for stops, _, _ in trip.lists for s in stops))
    at, when = -1, None
    for ts, stop, _, _ in trip.veh:
        if stop not in order:
            continue
        i = order.index(stop)
        if i < at - 1:
            break
        at, when = max(at, i), ts
    if when is None:
        return None, ()
    here = next((x for x in reversed(trip.lists) if x[1] <= when), trip.lists[0])[0]
    return when, tuple(s for s in here if order.index(s) >= at)


def find_links(trips):
    """old trip key -> (new trip key, evidence). Each new ID replaces at most one old ID.

    path     same date, planned departure, line and direction; only the end of the ID changed
    vehicle  a new ID's train first shows up mid-route, just ahead of where the old train went quiet
    retimed  the old trip never left its first station, and a train nobody had listed left the
             same station in the same direction within RETIMED minutes of the planned time
    started later
             the same, but the unlisted train started further along the old trip's route, within
             RETIMED minutes of the time the old listing gave for that station
    replaced the old trip never left its first station, and while it was still listed a train was added
             at SHORT_NOTICE from the same station, in the same direction, within RETIMED minutes
    """
    listed, arrivals, sudden, added = defaultdict(list), [], defaultdict(list), defaultdict(list)
    start = min(t.first for t in trips.values())
    for t in trips.values():
        listed[code(t)].append(t)
        if t.veh and t.veh[0][1]:
            # A normal departure first shows as heading to the second station. That is not mid-route.
            leaving = (t.origin_stop and t.veh[0][2] != feed.STOPPED
                       and t.veh[0][1] in t.lists[0][0][:2]) if t.lists else False
            if t.veh[0][1] != t.origin_stop and not leaving:
                arrivals.append(t)
            if t.origin_stop and t.veh[0][0] - t.first <= 120 and t.first > start + 600:
                sudden[t.key[0], line_of(t.route), t.origin_stop[-1:]].append(t)
            if t.origin_stop and t.first > start + 600 and any(v[1] != t.origin_stop for v in t.veh):
                early = notice(t)
                if early is not None and early < SHORT_NOTICE:
                    added[t.key[0], line_of(t.route), t.origin_stop].append(t)
    options = []
    for a in trips.values():
        ahead = next_stops(a)
        if not ahead:
            continue
        quiet, onward = last_move(a)      # when its train last reported something new, and where
        for b in listed[code(a)]:
            # A listing that shares its trip ID with a real train is a duplicate, whichever came first.
            twin = a.key[1] == b.key[1] and not any(v[1] != a.origin_stop for v in a.veh)
            if b is a or (b.first < a.first and not twin) or b.first > a.last + ID_GAP:
                continue
            if b.veh:
                fits = quiet is None or quiet <= b.veh[0][0] + 60
            else:
                fits = b.last > a.last and b.first >= a.last - 60
            if fits:
                options.append((0, abs(b.first - (quiet or a.last)), a.key, b.key, "path"))
        moved = any(v[1] and v[1] != a.origin_stop for v in a.veh)
        if moved and quiet and len(onward) > 1:
            for b in arrivals:
                if b is not a and 0 < b.veh[0][0] - quiet <= ID_GAP and b.veh[0][1] in onward[:4]:
                    options.append((1, b.veh[0][0] - quiet, a.key, b.key, "vehicle"))
        if not moved and a.origin_stop:
            for b in sudden[a.key[0], line_of(a.route), a.origin_stop[-1:]]:
                if b is a or b.first <= a.first:
                    continue
                if b.origin_stop == a.origin_stop:
                    x, y = planned_departure(a), planned_departure(b)
                    if None not in (x, y) and abs(x - y) <= RETIMED:
                        options.append((2, abs(x - y), a.key, b.key, "retimed"))
                elif b.origin_stop in a.last_pred and a.last > b.first - 1800:
                    off = abs(a.last_pred[b.origin_stop][1] - b.veh[0][0]) / 60
                    if off <= RETIMED:
                        options.append((3, off, a.key, b.key, "started later"))
            for b in added[a.key[0], line_of(a.route), a.origin_stop]:
                x, y = planned_departure(a), planned_departure(b)
                if b is not a and a.first < b.first <= a.last + ID_GAP and None not in (x, y) and abs(x - y) <= RETIMED:
                    options.append((4, abs(x - y), a.key, b.key, "replaced"))
    links, used = {}, set()
    for _, _, a, b, why in sorted(options):
        if a not in links and b not in used and links.get(b, (None,))[0] != a:
            links[a] = (b, why); used.add(b)
    return links


def chain(trips, links, key):
    """Trips that carried on from this one, in order."""
    out, seen = [], {key}
    while key in links and links[key][0] not in seen:
        key = links[key][0]; seen.add(key); out.append(trips[key])
    return out


def seen_past(trip, stop, order, after_ts):
    """First vehicle reading at a station beyond `stop`, or None."""
    for ts, at, status, vts in trip.veh:
        if ts > after_ts and at in order:
            return ts, at, vts
    return None


def dropped_ahead(lists, stop, made):
    """Was `stop` removed while earlier stops were still ahead of the train?

    Returns 'skipped' (later stops kept), 'cut short' (nothing later kept) or None.
    """
    last = None
    for i, (stops, first, end) in enumerate(lists):
        if stop in stops and end >= made:
            last = i
    if last is None or last + 1 >= len(lists):
        return None
    was, now = lists[last][0], lists[last + 1][0]
    i = was.index(stop)
    if not set(was[:i]) & set(now):
        return None
    return "skipped" if set(was[i + 1:]) & set(now) else "cut short"


def classify(trips, links, times):
    """Return one row per (trip ID, stop, range)."""
    big_gaps = [(a, b) for a, b in zip(times, times[1:]) if b - a > GAP]
    data_end = times[-1]
    rows = []
    for key, t in trips.items():
        if not t.best:
            continue
        nxt = chain(trips, links, key)
        family = [t] + nxt
        lists = [x for f in family for x in f.lists]
        beyond = defaultdict(set)
        for stops, _, _ in lists:
            for i, s in enumerate(stops):
                beyond[s].update(stops[i + 1:])
        moved = any(v[1] and v[1] != t.origin_stop for f in family for v in f.veh)
        tail = family[-1]
        for (stop, rng), (_, made, pred, assigned, path) in t.best.items():
            group = detail = ""
            actual = seen = new_id = None
            order = beyond[stop] - {stop}
            hit = t.stopped.get(stop)
            if hit:
                group, detail, actual, seen = MATCHED, "seen stopped", hit[0], hit[1]
            if not group:
                drop = dropped_ahead(lists, stop, made)
                for f in nxt:
                    if stop in f.stopped:
                        hit = f.stopped[stop]
                        group, new_id = ID_CHANGED, f.key[1]
                        detail, actual, seen = "seen stopped under the new ID", hit[0], hit[1]
                        break
            if not group and drop == "skipped":
                group, detail = OTHER, "rerouted: station dropped from the trip"
            if not group and drop == "cut short":
                group, detail = OTHER, "trip cut short before this station"
            if not group:
                past = seen_past(t, stop, order, made)
                if past:
                    group, detail, seen = PASSED, f"next seen at or heading to {past[1]}", past[0]
            if not group and nxt and links[key][1] == "started later" and stop not in nxt[0].lists[0][0]:
                group, detail = OTHER, "train started further along, after this station"
            if not group:
                for f in nxt:
                    past = seen_past(f, stop, order, 0)
                    if past:
                        group, new_id = ID_CHANGED, f.key[1]
                        detail, seen = "passed under the new ID, time unknown", past[0]
                        break
            if not group:
                # The train was never seen at or past the station. Why?
                left = tail.last
                due = tail.last_pred.get(stop, t.last_pred.get(stop, (0, pred)))[1]
                ahead = next_stops(tail)
                # A trip can stay stuck in the feed for hours after it was due. That is not a data gap.
                if data_end < pred + 7200 and (left >= data_end - 60 or due > data_end):
                    group, detail = DATA_GAP, "our files end before the outcome"
                elif any(a <= max(left, due) and b >= left for a, b in big_gaps):
                    group, detail = DATA_GAP, "no files around the time it left the feed"
                elif moved and ahead and ahead[-1] == stop and len(ahead) <= 2:
                    group, detail = OTHER, "last stop: trip left the feed on the final approach"
                elif moved:
                    group, detail = OTHER, "trip ended or was lost mid-route"
                elif any(f.veh for f in family):
                    group, detail = GHOST, "train assigned but never left its first station"
                elif any(f.assigned_at for f in family):
                    group, detail = GHOST, "train assigned but never appeared on the tracks"
                else:
                    group, detail = GHOST, "never assigned a train"
                seen = left
            rows.append(dict(
                start_date=key[0], trip_id=key[1], same_id_number=key[2] if len(key) > 2 else 1, train_id=t.trains[-1] if t.trains else "",
                route=t.route, line=line_of(t.route), stop_id=stop, direction=stop[-1:], minutes_away=rng,
                made=made, predicted=pred, lead=pred - made, assigned=assigned, group=group, detail=detail,
                actual=actual, error=None if actual is None else actual - pred, evidence_time=seen,
                new_trip_id=new_id or "", link=links[key][1] if key in links and new_id else "",
                source_file=path.replace("\\", "/").rsplit("/cache/", 1)[-1]))
    return rows


def stop_timing(trips, start, end):
    """Per line: how far the MTA's own arrival time is from the first stopped time."""
    seen = defaultdict(list)
    for t in trips.values():
        for vts, _, _, listed in t.stopped.values():
            if listed and start <= vts < end:
                seen[line_of(t.route)].append(listed - vts)
    return {k: dict(stops=len(v), median_seconds=median(v), pct_exactly_30=round(100 * sum(x in (29, 30, 31) for x in v) / len(v), 1))
            for k, v in sorted(seen.items())}


def trains_run(trips, links, day):
    """Per line: trains that really ran on this service date (an ID change is still one train), and
    how many of them were extra: added at short notice without replacing a listed trip."""
    out = defaultdict(lambda: [0, 0])
    start = min((t.first for t in trips.values()), default=0)
    replaced = {b: a for a, (b, _) in links.items()}
    ran = {k for k, t in trips.items() if k[0] == day.replace("-", "") and any(v[1] and v[1] != t.origin_stop for v in t.veh)}
    for k in ran:
        t = trips[k]
        if replaced.get(k) in ran:
            continue
        out[line_of(t.route)][0] += 1
        early = notice(t)
        out[line_of(t.route)][1] += k not in replaced and t.first > start + 600 and early is not None and early < SHORT_NOTICE
    return {line: dict(ran=n, extra=m) for line, (n, m) in sorted(out.items())}


def run_day(day, lines, workers=12, group=feed.NUMBERED):
    """Rows for predictions made on one New York calendar day, plus what was read."""
    start, end = day_bounds(day)
    files = feed.files_between(start - BEFORE, end + AFTER, group)
    if not files:
        raise SystemExit(f"{day}, {group}: no cached files")
    trips, times, problems = track(files, lines, workers)
    links = find_links(trips)
    rows = [dict(day=day, **r) for r in classify(trips, links, times) if start <= r["made"] < end]
    # Gaps are measured over the day itself, plus the hours after it that decide late outcomes.
    marks = [start] + [t for t in times if start <= t < end + AFTER - 60] + [end + AFTER]
    gaps = [(a, b - a) for a, b in zip(marks, marks[1:]) if b - a > GAP]
    info = dict(day=day, files=len(files), readings=sum(start <= t < end for t in times), unreadable=len(problems), gaps=gaps,
                shared_ids=dict(Counter(line_of(t.route) for k, t in trips.items() if len(k) > 2 and start <= t.first < end)),
                timing=stop_timing(trips, start, end), trains=trains_run(trips, links, day))
    return rows, info
