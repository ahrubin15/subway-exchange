"""Read cached GTFS-realtime files (with the NYCT extension) from ./cache.

Cache layout: cache/YYYY-MM-DD/HH/<name>.pb.gz for lines 1-7, and cache/lettered/GROUP/YYYY-MM-DD/HH/<name>.pb.gz
for the lettered lines, copied from R2 unchanged. The day and hour folders are in UTC.
"""
import gzip
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

CACHE = Path(__file__).resolve().parent / "cache"
_NAME = re.compile(r"(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z")

# The MTA publishes one feed per group of lines. H and FS are the Rockaway and Franklin Av shuttles.
NUMBERED = "1-7"
GROUPS = {NUMBERED: list("1234567"), "ace": ["A", "C", "E", "H"], "bdfm": ["B", "D", "F", "M", "FS"],
          "nqrw": list("NQRW"), "g": ["G"], "jz": ["J", "Z"], "l": ["L"]}
LETTERED = [g for g in GROUPS if g != NUMBERED]
# These feeds show made-up positions, straight from the schedule, for trips that have no train yet.
PRETENDS = {"ace", "bdfm", "nqrw", "g", "jz"}

STOPPED = 1      # GTFS-realtime VehicleStopStatus.STOPPED_AT
IN_TRANSIT = 2   # the default when the feed sends no status


def pick(names):
    """Feed groups in a fixed order. "lettered" means all six."""
    return [g for g in GROUPS if g in names or ("lettered" in names and g in LETTERED)]


def fields(b):
    """Yield (field number, value) for one protobuf message."""
    i, n = 0, len(b)
    while i < n:
        c = b[i]; i += 1
        tag, s = c & 127, 7
        while c > 127:
            c = b[i]; i += 1
            tag |= (c & 127) << s; s += 7
        w = tag & 7
        if w == 0 or w == 2:
            c = b[i]; i += 1
            v, s = c & 127, 7
            while c > 127:
                c = b[i]; i += 1
                v |= (c & 127) << s; s += 7
            if w == 0:
                yield tag >> 3, v
            else:
                if i + v > n:
                    raise ValueError("truncated message")
                yield tag >> 3, b[i:i + v]
                i += v
        elif w == 1:
            yield tag >> 3, b[i:i + 8]; i += 8
        elif w == 5:
            yield tag >> 3, b[i:i + 4]; i += 4
        else:
            raise ValueError(f"unknown wire type {w}")


def _time(event):
    """time from a StopTimeEvent (field 2)."""
    for f, v in fields(event):
        if f == 2:
            return v
    return None


def _trip(b):
    """(start_date, trip_id, route, train_id, assigned, relationship)"""
    trip = date = route = train = ""
    assigned = rel = 0
    for f, v in fields(b):
        if f == 1: trip = v.decode()
        elif f == 3: date = v.decode()
        elif f == 5: route = v.decode()
        elif f == 4: rel = v
        elif f == 1001:
            for g, x in fields(v):
                if g == 1: train = x.decode()
                elif g == 2: assigned = x
    return date, trip, route, train, assigned, rel


def decode(raw):
    """Return (feed timestamp, trips).

    trips: {(start_date, trip_id, train_id): dict(route, train, assigned, rel, stops, veh)}
      The train ID is part of the key because two trains can carry the same trip ID at once.
      stops: list of (stop_id, predicted arrival or None, schedule_relationship)
      veh:   (stop_id, status, vehicle timestamp) or None
    """
    ts, trips = None, {}
    for f, v in fields(raw):
        if f == 1:
            for g, x in fields(v):
                if g == 3: ts = x
        elif f == 2:
            for g, x in fields(v):
                if g not in (3, 4):
                    continue
                desc, stops, stop, status, vts = None, [], "", IN_TRANSIT, None
                for h, y in fields(x):
                    if h == 1:
                        desc = _trip(y)
                    elif g == 3 and h == 2:
                        sid, arr, rel = "", None, 0
                        for k, z in fields(y):
                            if k == 4: sid = z.decode()
                            elif k == 2: arr = _time(z)
                            elif k == 5: rel = z
                        stops.append((sid, arr or None, rel))
                    elif g == 4:
                        if h == 7: stop = y.decode()
                        elif h == 4: status = y
                        elif h == 5: vts = y
                if not desc or not desc[1]:
                    continue
                t = trips.setdefault((desc[0], desc[1], desc[3]), dict(route=desc[2], train=desc[3], assigned=desc[4],
                                                    rel=desc[5], stops=None, veh=None))
                if g == 3:
                    t["stops"] = stops
                    t["assigned"] = desc[4]
                else:
                    t["veh"] = (stop, status, vts)
    return ts, trips


def like_numbered(trips):
    """Turn a lettered feed into the shape lines 1-7 use, without the made-up parts.

    A trip with no train assigned moves along the line on schedule, so its position is dropped. "In transit" is only
    used for a trip still waiting to start, and the first station's "arrival" is really its departure.
    """
    for t in trips.values():
        if not t["veh"]:
            continue
        stop, status, _ = t["veh"]
        waiting = status == IN_TRANSIT
        if t["stops"] and t["stops"][0][0] == stop and (waiting or not t["assigned"]):
            t["stops"][0] = (stop, None, t["stops"][0][2])
        if waiting or not t["assigned"]:
            t["veh"] = None
    return trips


def cache_folder(group):
    return CACHE if group == NUMBERED else CACHE / "lettered" / group


def file_time(path):
    """When the file was saved. Lettered files are named with it, in milliseconds."""
    name = Path(path).name.partition(".")[0]
    if name.isdigit():
        return int(name) / 1000
    y, mo, d, h, mi, s, ms = map(int, _NAME.search(Path(path).name).groups())
    return datetime(y, mo, d, h, mi, s, ms * 1000, timezone.utc).timestamp()


def load(path):
    """(path, file time, feed time, trips) or (path, file time, None, error text)"""
    try:
        with gzip.open(path) as fh:
            ts, trips = decode(fh.read())
        if not ts:
            raise ValueError("no feed timestamp")
        if Path(path).parents[2].name in PRETENDS:
            trips = like_numbered(trips)
        return str(path), file_time(path), ts, trips
    except Exception as e:  # a damaged file must be reported, never hidden
        return str(path), file_time(path), None, f"{type(e).__name__}: {e}"


def files_between(start, end, group=NUMBERED):
    """Cached files whose name time is in [start, end), in time order."""
    out = []
    t = datetime.fromtimestamp(start, timezone.utc).replace(minute=0, second=0, microsecond=0)
    while t.timestamp() < end:
        folder = cache_folder(group) / t.strftime("%Y-%m-%d") / t.strftime("%H")
        if folder.is_dir():
            out += [p for p in folder.glob("*.pb.gz") if start <= file_time(p) < end]
        t += timedelta(hours=1)
    return sorted(out, key=file_time)
