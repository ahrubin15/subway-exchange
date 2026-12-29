"""Build report.html from results.json alone, so every number on the page is also in that file."""
import json
import sys
from datetime import date, datetime
from html import escape
from pathlib import Path

from bets import NEW_YORK

STYLE = """
:root{color-scheme:light;--page:#f6f6f6;--surface:#fff;--ink:#191919;--muted:#666;--line:#e2e2e2;--engine:#257de0;--crowd:#f47230}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--page:#101010;--surface:#191919;--ink:#efefef;--muted:#9c9c9c;--line:#333;--engine:#338ced;--crowd:#e76624}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:18px;margin:0;font-weight:600}h2{font-size:20px;margin:0 0 4px}h3{font-size:16px;margin:24px 0 4px}
p{margin:4px 0 12px}.muted{color:var(--muted)}
section{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:24px;margin-top:16px}
.verdict{font-size:48px;line-height:1.1;font-weight:650;margin:12px 0 8px}
.tiles{display:flex;flex-wrap:wrap;gap:12px 40px;margin-top:16px}.tiles b{display:block;font-size:24px}
.flag{border-left:4px solid var(--crowd);padding:4px 0 4px 12px;margin:12px 0}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;margin:12px 0}
th,td{text-align:left;padding:6px 16px 6px 0;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:500}td:first-child{white-space:nowrap}td{font-variant-numeric:tabular-nums}
svg{display:block;width:100%;height:auto;margin:12px 0}svg text{fill:var(--ink);font:13px system-ui,sans-serif}svg .m{fill:var(--muted)}
.grid{stroke:var(--line)}.zero{stroke:var(--muted);stroke-width:1.5;stroke-dasharray:6 4}
.key{display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 6px 0 0}.key+span{margin-right:20px}
li{margin:6px 0}
"""


def when(text):
    """2026-01-31T20:05:00Z becomes 'January 31, 2026, 3:05 PM' in New York time."""
    t = datetime.fromisoformat(text).astimezone(NEW_YORK)
    return f"{t:%B} {t.day}, {t.year}, {t.hour % 12 or 12}:{t:%M %p}"


def day(text):
    d = date.fromisoformat(text)
    return f"{d:%B} {d.day}"


def change(x):
    """0.0012 becomes '0.0012 better'. Better means the forecast improved when picks were added."""
    if x is None:
        return "–"
    return "no change" if abs(x) < 0.00005 else f"{abs(x):.4f} {'better' if x > 0 else 'worse'}"


def span(limits):
    return f"{change(limits[0])} to {change(limits[1])}" if limits else "too few days"


def size_name(group):
    if group["to"] == group["from"]:
        return f"{group['from']} player" + ("s" if group["from"] > 1 else "")
    return f"{group['from']}–{group['to']} players" if group["to"] else f"{group['from']}+ players"


def show(value):
    if value is None:
        return "–"
    return f"{value:.4f}" if isinstance(value, float) else str(value)


def table(head, rows):
    def row(cells, tag):
        return "<tr>" + "".join(f"<{tag}>{escape(str(c))}</{tag}>" for c in cells) + "</tr>"
    return f"<div class='scroll'><table>{row(head, 'th')}{''.join(row(r, 'td') for r in rows)}</table></div>"


def size_chart(groups):
    """Bars: how many markets had each crowd size."""
    most = max([g["markets"] for g in groups] + [1])
    parts = []
    for i, g in enumerate(groups):
        y, width = 8 + i * 36, 520 * g["markets"] / most
        tip = f"<title>{size_name(g)}: {g['markets']} markets</title>"
        bar = (f"<path d='M130 {y}h{max(width - 4, 0):.1f}q4 0 4 4v12q0 4 -4 4h-{max(width - 4, 0):.1f}z' fill='var(--engine)'/>"
               if g["markets"] else "")
        parts.append(f"<g>{tip}<rect x='0' y='{y - 8}' width='760' height='36' fill='transparent'/><text x='0' y='{y + 15}'>{size_name(g)}</text>"
                     f"{bar}<text x='{138 + width:.1f}' y='{y + 15}'>{g['markets']}</text></g>")
    height = 36 * len(groups)
    return (f"<svg viewBox='0 0 760 {height}' role='img' aria-label='Markets by crowd size'>"
            f"<line class='grid' x1='130' x2='130' y1='0' y2='{height}'/>{''.join(parts)}</svg>")


def change_chart(rows):
    """Dots with ranges: how much adding picks changed the Brier score. Right of zero is better."""
    rows = [(name, s) for name, s in rows if s["markets"]]
    ends = [abs(v) for _, s in rows for v in [s["improvement"], *(s["improvement_range"] or [])]]
    edge = max(ends + [0.001]) * 1.15

    def x(value):
        return 480 + 260 * value / edge
    height = 40 * len(rows) + 40
    parts = [f"<line class='zero' x1='480' x2='480' y1='0' y2='{height - 36}'/>"]
    for i, (name, s) in enumerate(rows):
        y, low_high = 20 + i * 40, s["improvement_range"]
        line = (f"<line x1='{x(low_high[0]):.1f}' x2='{x(low_high[1]):.1f}' y1='{y}' y2='{y}' stroke='var(--engine)' stroke-width='2' stroke-linecap='round'/>"
                if low_high else "")
        parts.append(f"<g><title>{escape(name)}: {change(s['improvement'])}, range {span(low_high)}</title>"
                     f"<rect x='0' y='{y - 20}' width='760' height='40' fill='transparent'/><text x='0' y='{y + 5}'>{escape(name)}</text>{line}"
                     f"<circle cx='{x(s['improvement']):.1f}' cy='{y}' r='6' fill='var(--engine)' stroke='var(--surface)' stroke-width='2'/></g>")
    base = height - 12
    parts.append(f"<text class='m' x='220' y='{base}'>← {edge:.4f} worse</text><text class='m' x='480' y='{base}' text-anchor='middle'>0</text>"
                 f"<text class='m' x='740' y='{base}' text-anchor='end'>{edge:.4f} better →</text>")
    return f"<svg viewBox='0 0 760 {height}' role='img' aria-label='Change in Brier score from adding picks'>{''.join(parts)}</svg>"


def calibration_chart(s):
    """Dots on the diagonal mean the forecast was honest: 70% forecasts came true 70% of the time."""
    def x(v):
        return 60 + 640 * v

    def y(v):
        return 290 - 270 * v
    parts = []
    for tick in (0, 0.25, 0.5, 0.75, 1):
        parts.append(f"<line class='grid' x1='60' x2='700' y1='{y(tick):.1f}' y2='{y(tick):.1f}'/><text class='m' x='50' y='{y(tick) + 4:.1f}' text-anchor='end'>{tick:.0%}</text>"
                     f"<text class='m' x='{x(tick):.1f}' y='310' text-anchor='middle'>{tick:.0%}</text>")
    parts.append(f"<line class='zero' x1='{x(0)}' y1='{y(0)}' x2='{x(1)}' y2='{y(1)}'/><text class='m' x='690' y='{y(1) + 34:.1f}' text-anchor='end'>perfect</text>")
    # The engine's dots are bigger, so they still show when the two forecasts land on the same spot.
    for name, color, size, result in (("Engine alone", "engine", 9, s["engine_calibration"]), ("Engine plus picks", "crowd", 5, s["crowd_calibration"])):
        for band in result["bands"]:
            cx, cy = x(band["average_forecast"]), y(band["share_yes"])
            tip = f"{name}: forecast {band['average_forecast']:.0%}, happened {band['share_yes']:.0%}, {band['markets']} markets"
            parts.append(f"<g><title>{tip}</title><circle cx='{cx:.1f}' cy='{cy:.1f}' r='14' fill='transparent'/>"
                         f"<circle cx='{cx:.1f}' cy='{cy:.1f}' r='{size}' fill='var(--{color})' stroke='var(--surface)' stroke-width='2'/></g>")
    parts.append("<text class='m' x='380' y='332' text-anchor='middle'>Forecast chance of YES</text>")
    return ("<p><i class='key' style='background:var(--engine)'></i><span>Engine alone</span><i class='key' style='background:var(--crowd)'></i><span>Engine plus picks</span></p>"
            f"<svg viewBox='0 0 760 340' role='img' aria-label='Forecast chance of YES against how often YES happened'>{''.join(parts)}</svg>")


def calibration_table(s):
    rows = []
    for name, result in (("Engine alone", s["engine_calibration"]), ("Engine plus picks", s["crowd_calibration"])):
        rows += [[name, f"{b['from']}–{b['to']}%", b["markets"], f"{b['average_forecast']:.0%}", f"{b['share_yes']:.0%}"] for b in result["bands"]]
        rows.append([name, "Average gap", "", "", f"{result['average_gap'] * 100:.1f} points"])
    return table(["Forecast", "Band", "Markets", "Average forecast", "Actually YES"], rows)


def side_by_side(results, part):
    """One column for the main result and one for the comparison with or without the founder."""
    main, other = results["main"], results["other"]
    columns = [main, other]
    names = ["With the founder" if r["founder_included"] else "Without the founder" for r in columns]
    names[0] += " (main)"
    scores = [r[part] for r in columns]
    lines = [("Markets", lambda s: s["markets"]), ("Days", lambda s: s["days"]), ("Players", lambda s: s["players"]),
             ("Picks", lambda s: s["picks"]), ("Picks that were right", lambda s: s["picks_right"]),
             ("Right picks the odds predicted", lambda s: f"{s['picks_right_predicted_by_odds']:.1f}"),
             ("Brier, engine alone", lambda s: f"{s['engine_brier']:.4f}"), ("Brier, engine plus picks", lambda s: f"{s['crowd_brier']:.4f}"),
             ("Change from adding picks", lambda s: change(s["improvement"])),
             (f"{results['settings']['range_percent']}% range", lambda s: span(s["improvement_range"]))]
    return table(["", *names], [[label, *(get(s) if s["markets"] else ("0" if label == "Markets" else "–") for s in scores)] for label, get in lines])


def last_run_section(since):
    if not since:
        return "<p>This is the first run, so there's nothing to compare with yet.</p>"
    out = f"<p class='muted'>Compared with {escape(since['previous_run'])}.</p>"
    if since["settings_changed"]:
        out += "<div class='flag'><b>The rules changed since the last run, so the two results aren't directly comparable.</b></div>"
        out += table(["Setting", "Before", "Now"], [[c["name"], json.dumps(c["before"]), json.dumps(c["after"])] for c in since["settings_changed"]])
    else:
        out += "<p>The rules are the same as last time.</p>"
    if since["same_data"]:
        out += "<p>The data is exactly the same as last time.</p>"
    return out + table(["", "Before", "Now"], [[f["name"], *(change(f[k]) if "Brier" in f["name"] else show(f[k]) for k in ("before", "after"))] for f in since["figures"]])


def build(results):
    main, other, data, settings = results["main"], results["other"], results["data"], results["settings"]
    enough = f"{settings['verdict_min_players_per_market']}+ players"
    counted = main["score"]
    everything = main["all_markets"]
    since = results["since_last_run"]
    warning = ("<div class='flag'><b>The rules changed since the last run.</b> See 'Since the last run' below.</div>"
               if since and since["settings_changed"] else "")

    parts = [f"""<section><h1>Do players' picks beat the engine's odds?</h1><div class='verdict'>{escape(main['verdict'])}</div>
<p>{escape(main['reason'])}</p>{warning}
<div class='tiles'><div><b>{counted['markets']} of {settings['verdict_min_markets']}</b>markets with {enough}</div>
<div><b>{counted['days']} of {settings['verdict_min_days']}</b>days with those markets</div>
<div><b>{main['more_markets_needed']}</b>more markets needed</div></div>
<p class='muted' style='margin:16px 0 0'>{data['settled_bets']} settled bets from {data['players']} players, {day(data['first_bet'])} to {day(data['last_bet'])}, plus {data['open_bets']} still open.
Data: {escape(data['source'])}, exported {when(data['exported_at'])}. Report made {when(results['created_at'])}.</p></section>"""]

    if counted["markets"]:
        check = main["two_player_check"]
        note = (f"<p>Without the two most influential players: {change(check['improvement_without_them'])} ({span(check['range_without_them'])}). "
                f"The result {'holds' if check['survives'] else 'does not hold'}.</p>" if check else "")
        parts.append(f"<section><h2>Markets that count: {enough}</h2>{side_by_side(results, 'score')}{note}"
                     f"<p>Verdict {'with' if other['founder_included'] else 'without'} the founder: {escape(other['verdict'])}. {escape(other['reason'])}</p>"
                     f"<h3>Calibration</h3>{calibration_chart(counted)}{calibration_table(counted)}</section>")

    parts.append("<section><h2>First look: every market, any crowd size</h2>"
                 "<p class='muted'>For interest only. This doesn't count toward the verdict. Brier is the average squared gap between forecast and result, so lower is better.</p>"
                 + side_by_side(results, "all_markets"))
    if everything["markets"]:
        rows = [("All markets" + (", with founder" if r["founder_included"] else ", without founder"), r["all_markets"]) for r in (main, other)]
        parts.append(f"<h3>Did adding picks help?</h3><p class='muted'>Dot: average change. Line: {settings['range_percent']}% range. If the line crosses zero, it could be chance.</p>"
                     + change_chart(rows)
                     + "<h3>Calibration</h3><p class='muted'>When a forecast said 70%, did YES happen 70% of the time? Dots on the dashed line are perfect.</p>"
                     + calibration_chart(everything) + calibration_table(everything))
    parts.append("</section>")

    parts.append(f"<section><h2>Crowd sizes</h2><p class='muted'>Only markets with {enough} count toward the verdict.</p>{size_chart(main['crowd_sizes'])}"
                 + table(["Crowd", "Markets", "Brier, engine alone", "Brier, engine plus picks", "Change from adding picks", "Range"],
                         [[size_name(g), g["markets"], *([f"{g['engine_brier']:.4f}", f"{g['crowd_brier']:.4f}", change(g["improvement"]), span(g["improvement_range"])]
                                                        if g["markets"] else ["–"] * 4)] for g in main["crowd_sizes"]]) + "</section>")
    parts.append("<section><h2>Limits</h2><ul>" + "".join(f"<li>{escape(x)}</li>" for x in results["limits"]) + "</ul></section>")
    parts.append(f"<section><h2>Since the last run</h2>{last_run_section(since)}</section>")
    parts.append("<section><h2>What was left out</h2>" + table(["Main result", "Bets"], [[k.capitalize(), v] for k, v in main["left_out"].items()] or [["Nothing", 0]])
                 + "<h2>Rules used</h2>" + table(["Setting", "Value"], [[k, json.dumps(v)] for k, v in settings.items()]) + "</section>")
    title = f"Crowd test, {datetime.fromisoformat(results['created_at']).date()}"
    return (f"<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
            f"<title>{title}</title><style>{STYLE}</style><main>{''.join(parts)}</main></html>")


if __name__ == "__main__":  # rebuild a report:  python report.py runs/<folder>
    folder = Path(sys.argv[1])
    (folder / "report.html").write_text(build(json.loads((folder / "results.json").read_text(encoding="utf-8"))), encoding="utf-8")
