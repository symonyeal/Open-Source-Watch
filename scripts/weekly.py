"""Condense one week of daily snapshots into a summary per region.

A day is the last accepted preview of that UTC date. Counts are of distinct items
across the week (a story repeated in seven daily snapshots counts once); PIR
status is taken per day, coloured like the dashboard's key measures; crossings are
the latest PortWatch week the last day carried. Rules only: nothing is ranked or
written by a model, so "notable" means the most recent strike reports, verbatim.
"""
from datetime import date
import html
import json
from pathlib import Path

ORDER = ["triggered", "watch", "observed", "inactive", "gap"]  # src/components/shell/KpiStrip.tsx
NOTABLE = 8


def iso_week(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def load_day(site: Path) -> dict:
    """The files of one accepted preview that a summary reads."""
    api = site / "api"
    read = lambda p: json.loads((api / p).read_text(encoding="utf-8")) if (api / p).exists() else None
    manifest = json.loads((api / "snapshot-manifest.json").read_text(encoding="utf-8"))
    regions = sorted({Path(f).stem for f in manifest["required"] if f.startswith("api/context/")})
    return {
        "fetched_at": manifest["fetched_at"],
        "corridors": (read("corridors/global.json") or {}).get("series", []),
        "regions": {r: {k: read(f"{k}/{r}.json") for k in
                        ("news", "strikes", "conflicts", "telegram", "indicators", "sources")}
                    for r in regions},
    }


def pir_status(p: dict) -> str:
    """Worst indicator status, as the key-measure card shows it."""
    s = [i["status"] if i["status"] in ORDER else "gap" for i in p.get("indicators", [])]
    return min(s, key=ORDER.index, default="gap")


def summarize(days: list[tuple[str, dict]], week: str) -> dict:
    """days: (YYYY-MM-DD, load_day(...)) in date order, one per date."""
    names = sorted({r for _, d in days for r in d["regions"]})
    out = {"week": week, "days": [d for d, _ in days],
           "snapshots": [x["fetched_at"] for _, x in days], "regions": {}, "crossings": []}
    for r in names:
        seen = {"news": set(), "strikes": set(), "conflicts": set(), "telegram": set()}
        new = []
        notable = {}
        pirs = {}
        health = []
        failed = {}
        n_sources = 0
        for i, (_, d) in enumerate(days):
            x = d["regions"].get(r)
            if x is None:
                new.append(None)
                health.append(None)
                continue
            before = len(seen["news"])
            seen["news"] |= {n.get("link") or n.get("title") for n in x["news"] or []}
            new.append(len(seen["news"]) - before)
            for s in x["strikes"] or []:
                key = (s.get("url"), s.get("title"))
                seen["strikes"].add(key)
                notable[key] = s
            seen["conflicts"] |= {(c.get("source"), c.get("description")) for c in x["conflicts"] or []}
            seen["telegram"] |= {p.get("url") for p in (x["telegram"] or {}).get("posts", [])}
            for p in x["indicators"] or []:
                row = pirs.setdefault(p["pir"], {"pir": p["pir"], "question": p["question"],
                                                 "by_day": [None] * len(days)})
                row["by_day"][i] = pir_status(p)
            tally = {}
            for s in x["sources"] or []:
                tally[s["health"]] = tally.get(s["health"], 0) + 1
                if s["health"] == "failed":
                    failed[s["id"]] = failed.get(s["id"], 0) + 1
            health.append(tally)
            n_sources = max(n_sources, len(x["sources"] or []))
        for row in pirs.values():
            row["worst"] = min((s for s in row["by_day"] if s), key=ORDER.index, default="gap")
        recent = sorted(notable.values(), key=lambda s: s.get("date") or "", reverse=True)
        out["regions"][r] = {
            "stories": len(seen["news"]), "new_by_day": new,
            "strikes": len(seen["strikes"]), "conflicts": len(seen["conflicts"]),
            "telegram": len(seen["telegram"]),
            "notable": [{k: s.get(k) for k in ("date", "title", "source", "url")} for s in recent[:NOTABLE]],
            "pirs": list(pirs.values()),
            "sources": {"total": n_sources, "by_day": health,
                        "failed": [{"id": k, "days": v} for k, v in sorted(failed.items())]},
        }
    if days:
        for s in days[-1][1]["corridors"]:
            w = s.get("weeks") or []
            out["crossings"].append({
                "code": s["code"], "name": s["name"],
                "week_end": w[-1]["end"] if w else None, "value": w[-1]["value"] if w else None,
                "previous": w[-2]["value"] if len(w) > 1 else None})
    return out


CSS = ("body{font:14px system-ui,sans-serif;background:#0b0f14;color:#d6dde6;margin:0 auto;max-width:72rem;"
       "padding:1.5rem}a{color:#4fc3f7}table{border-collapse:collapse;margin:.5rem 0 1.5rem}"
       "td,th{border-bottom:1px solid #26313d;padding:.25rem .6rem;text-align:left}th{color:#8a97a6;"
       "font-weight:500}.n{text-align:right;font-variant-numeric:tabular-nums}h2{margin-top:2rem}"
       ".triggered{color:#ef5350}.watch{color:#ffb300}.observed{color:#42a5f5}.inactive{color:#66bb6a}"
       ".gap{color:#8a97a6}")
WORD = {"triggered": "Triggered", "watch": "Watch", "observed": "Observed", "inactive": "Inactive",
        "gap": "Collection gap", None: "–"}


def page(title: str, body: str, home: str) -> str:
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" '
            f'content="width=device-width,initial-scale=1"><title>{html.escape(title)}</title>'
            f'<style>{CSS}</style></head><body><p><a href="{home}">Open-Source-Watch</a> · '
            f'<a href="./">Weekly summaries</a></p>{body}</body></html>')


def render(s: dict, home: str) -> str:
    e = html.escape
    num = lambda v: "–" if v is None else f"{v:g}" if isinstance(v, float) else str(v)
    days = s["days"]
    b = [f"<h1>Week {e(s['week'])}</h1><p>{len(days)} daily snapshot{"" if len(days) == 1 else "s"}, {e(days[0] if days else '')} to "
         f"{e(days[-1] if days else '')}. Counts are distinct items across the week. Each item is a "
         f"source's claim; a grade does not establish its truth.</p>",
         "<table><tr><th>Region</th><th class=n>Stories</th><th class=n>Strike reports</th>"
         "<th class=n>Conflict reports</th><th class=n>Telegram posts</th><th>Worst PIR</th></tr>"]
    for r, x in s["regions"].items():
        w = min((p["worst"] for p in x["pirs"]), key=ORDER.index, default="gap")
        b.append(f'<tr><td><a href="#{e(r)}">{e(r)}</a></td><td class=n>{x["stories"]}</td>'
                 f'<td class=n>{x["strikes"]}</td><td class=n>{x["conflicts"]}</td>'
                 f'<td class=n>{x["telegram"]}</td><td class="{w}">{WORD[w]}</td></tr>')
    b.append("</table>")
    if s["crossings"]:
        b.append("<h2>Crossings</h2><p>PortWatch transits per week, both directions; not cargo volume.</p>"
                 "<table><tr><th>Passage</th><th>Week ending</th><th class=n>Transits</th>"
                 "<th class=n>Week before</th></tr>")
        for c in s["crossings"]:
            b.append(f"<tr><td>{e(c['name'])}</td><td>{e(c['week_end'] or '–')}</td>"
                     f"<td class=n>{num(c['value'])}</td><td class=n>{num(c['previous'])}</td></tr>")
        b.append("</table>")
    head = "".join(f"<th>{e(d[5:])}</th>" for d in days)
    for r, x in s["regions"].items():
        b.append(f'<h2 id="{e(r)}">{e(r)}</h2><table><tr><th>New stories by day</th>'
                 + "".join(f"<td class=n>{num(v)}</td>" for v in x["new_by_day"]) + "</tr></table>")
        if x["pirs"]:
            b.append(f"<table><tr><th>PIR</th><th>Question</th>{head}</tr>")
            for p in x["pirs"]:
                b.append(f"<tr><td>{e(p['pir'])}</td><td>{e(p['question'])}</td>"
                         + "".join(f'<td class="{v or ""}">{WORD[v]}</td>' for v in p["by_day"]) + "</tr>")
            b.append("</table>")
        src = x["sources"]
        ok = [d.get("ok", 0) if d else None for d in src["by_day"]]
        b.append(f"<p>Sources: {src['total']}. Reporting ok by day: {', '.join(num(v) for v in ok)}."
                 + (" Failed on at least one day: " + ", ".join(f"{e(f['id'])} ({f['days']})" for f in src["failed"])
                    + "." if src["failed"] else "") + "</p>")
        if x["notable"]:
            b.append("<p>Latest strike reports:</p><ul>" + "".join(
                f'<li>{e(n["date"] or "")} · <a href="{e(n["url"] or "#")}">{e(n["title"] or "")}</a> '
                f'({e(n["source"] or "")})</li>' for n in x["notable"]) + "</ul>")
    return page(f"Week {s['week']} · Open-Source-Watch", "".join(b), home)


def index(weeks: list[dict], home: str) -> str:
    rows = "".join(f'<li><a href="{html.escape(w["week"])}.html">{html.escape(w["week"])}</a> '
                   f'({len(w["days"])} days; <a href="{html.escape(w["week"])}.json">JSON</a>)</li>'
                   for w in sorted(weeks, key=lambda w: w["week"], reverse=True))
    body = ("<h1>Weekly summaries</h1><p>The dashboard updates daily. Each Monday (UTC) the past "
            "week's daily snapshots are condensed here and the live store starts empty.</p>"
            + (f"<ul>{rows}</ul>" if rows else "<p>No week has closed yet.</p>"))
    return page("Weekly summaries · Open-Source-Watch", body, home)
