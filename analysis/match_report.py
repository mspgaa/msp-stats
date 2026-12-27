"""After-match report from the app's "Full match data" export.

Usage (from the repo folder):
    python analysis/match_report.py PATH            # PATH = one _match.zip, or a folder of them
    python analysis/match_report.py FOLDER --all    # a report for every match in the folder
    python analysis/match_report.py FOLDER --match 2027-03-20   # pick by date, opposition or match id
    python analysis/match_report.py FOLDER --pdf    # also save a PDF (needs Edge or Chrome installed)

With a folder, the newest match is reported and the other matches in the
folder are used for "season average" comparisons and expected points.
Writes <date>_<opposition>.html (open in any browser; Print > Save as PDF
works too) and a CSV of the player table into --out (default: a
"match-reports" folder next to the exports).
"""
from __future__ import annotations

import argparse
import html
import math
import shutil
import subprocess
from collections import Counter
from dataclasses import replace
from datetime import date as Date
from pathlib import Path

import pandas as pd

import charts
import match_stats as ms
import stats

TEAM = "MSP"
SEASON_METRICS = [("conversion", "Attack conversion"), ("shot_accuracy", "Shot accuracy"),
                  ("ko_kept", f"{TEAM} kickouts kept"), ("their_ko_won", "Their kickouts won")]
MIN_SHOTS_FOR_XP = 60  # expected points need this many season shots to mean anything
MIN_OTHERS = 3  # "season avg" needs this many other matches with the number


def esc(v) -> str:
    return html.escape("" if v is None else str(v))


def pct(v, dp=0) -> str:
    return "–" if v is None or (isinstance(v, float) and math.isnan(v)) else f"{v * 100:.{dp}f}%"


def num(v, dp=1) -> str:
    return "–" if v is None or (isinstance(v, float) and math.isnan(v)) else f"{v:.{dp}f}"


def frac(k, n) -> str:
    return f"{k}/{n}" if n else "–"


def nice_date(s) -> str:
    try:
        d = Date.fromisoformat(str(s)[:10])
        return f"{d:%a} {d.day} {d:%b %Y}"  # no %-d: it fails on Windows
    except ValueError:
        return str(s or "No date")


def short_name(name: str) -> str:
    parts = str(name or "").split()
    return f"{parts[0][0]}. {' '.join(parts[1:])}" if len(parts) > 1 else str(name or "")


# ---------- per-match headline numbers (also used for the season comparison) ----------

def headline(m: ms.Match, for_average: bool = False) -> dict:
    """for_average leaves out what was marked "not confident". The score always counts everything."""
    x = replace(m, events=stats.drop_unreliable(m.events)) if for_average else m
    att = ms.without_flagged(m, "attacks", "shots") if for_average else m  # whole halves, see stats.drop_flagged_halves
    a = ms.attack_numbers(att.events)
    sh = ms.shots(x)
    k = ms.kickouts(x)
    ours, theirs = ms.kickout_summary(k, "ours"), ms.kickout_summary(k, "theirs")
    sc = ms.score_summary(m)
    play = sh[sh["source"] == "play"]
    free = sh[sh["source"] == "free"]
    opp = ms.opp_shots(x)
    return {"match_id": m.header.get("match_id"), "date": m.header.get("date"), "opposition": m.header.get("opposition"),
            "us": sc["us"]["total"], "them": sc["them"]["total"], **a,
            "play_accuracy": ms.ratio(int(play["scored"].sum()), len(play)), "free_accuracy": ms.ratio(int(free["scored"].sum()), len(free)),
            "ko_kept": ours["kept_pct"] if m.is_tracked("kickouts_ours") else math.nan,
            "their_ko_won": theirs["we_won_pct"] if m.is_tracked("kickouts_theirs") else math.nan,
            "opp_accuracy": ms.ratio(int(opp["scored"].sum()), len(opp))}


def season_table(all_matches: list[ms.Match]) -> pd.DataFrame:
    return pd.DataFrame([headline(x, for_average=True) for x in all_matches])


def season_averages(season: pd.DataFrame | None, match_id) -> dict:
    """Average of the OTHER matches, only for numbers at least MIN_OTHERS of them have."""
    if season is None:
        return {}
    others = season[season["match_id"] != match_id].select_dtypes("number")
    return {c: others[c].mean() for c in others if others[c].notna().sum() >= MIN_OTHERS}


# ---------- auto takeaways ----------

def takeaways(m: ms.Match, hl: dict, avg: dict, sh: pd.DataFrame, k: pd.DataFrame, them: str) -> list[str]:
    """Short lines of counts: what happened, never why or what to do about it."""
    out: list[tuple[int, str]] = []
    L = lambda p, s: out.append((p, s))  # noqa: E731

    # attack conversion vs season
    if hl["attacks"]:
        line = f"Converted <b>{frac(hl['scores'], hl['attacks'])}</b> attacks ({pct(hl['conversion'])})"
        if "conversion" in avg:
            line += f", season avg {pct(avg['conversion'])}"
        line += f"; {hl['n_turnover']} attacks ended in a turnover, {hl['n_wide'] + hl['n_short'] + hl['n_blocked']} in a miss."
        L(10, line)

    # misses
    st = ms.shooting_table(sh).set_index("label").astype(object)  # object: keeps counts as 2, not 2.0
    if len(sh) >= 6:
        short, blk = int((sh["outcome"] == "short").sum()), int((sh["outcome"] == "blocked").sum())
        if short >= 3:
            L(7, f"<b>{short}</b> of {len(sh)} shots dropped short.")
        if blk >= 3:
            L(7, f"<b>{blk}</b> of {len(sh)} shots were blocked.")
    arc = st.loc["Beyond the arc (2-pt)"].to_dict()
    ins = st.loc["Inside the arc"].to_dict()
    if arc["shots"] >= 3 and ins["shots"]:
        L(6, f"2-point attempts: <b>{arc['points']} pts from {arc['shots']}</b> ({num(arc['pts_per_shot'], 2)} per shot); "
             f"inside the arc {ins['points']} pts from {ins['shots']} ({num(ins['pts_per_shot'], 2)} per shot).")
    fp = st.loc["From frees"].to_dict()
    if fp["shots"] >= 3:
        L(8, f"Frees: <b>{frac(fp['scores'], fp['shots'])}</b> scored ({pct(fp['accuracy'])}).")

    # kickouts
    if m.is_tracked("kickouts_ours"):
        ko = ms.kickout_summary(k, "ours")
        dep = ko["by_depth"]
        if ko["total"] >= 5:
            parts = ", ".join(f"{d} {frac(v['kept'], v['n'])}" for d, v in dep.items() if v["n"])
            L(9, f"{TEAM} kickouts: kept <b>{frac(ko['kept'], ko['total'])}</b> ({pct(ko['kept_pct'])}). By length: {parts}.")
    if m.is_tracked("kickouts_theirs"):
        ko = ms.kickout_summary(k, "theirs")
        if ko["total"] >= 5:
            L(8, f"{esc(them)} kickouts: we won <b>{frac(ko['we_won'], ko['total'])}</b> ({pct(ko['we_won_pct'])}); "
                 f"breaking ball {frac(ko['breaks_we_won'], ko['break'])}.")
    ch = ms.kickout_chain_summary(ms.kickout_chains(m))
    lost_own = ch[ch["label"] == "Our kickout, they won it"]
    if len(lost_own) and lost_own.iloc[0]["their_points"] >= 3:
        r = lost_own.iloc[0]
        L(8, f"Between the {r['kickouts']} {TEAM} kickouts we lost and the next kickout, {esc(them)} scored <b>{r['their_points']} pts</b>.")

    # flow
    runs = ms.scoring_runs(m)
    for team in ["them", "us"]:
        r = runs[runs["team"] == team]
        if len(r):
            r = r.iloc[0]
            who = TEAM if team == "us" else esc(them)
            L(7 if team == "them" else 5, f"Best run: {who} scored <b>{r['points']} pts unanswered</b> ({ms.clock_label(m, r['start'])} to {ms.clock_label(m, r['end'])}).")
    dr = ms.droughts(m, "us")
    if dr and dr[0]["minutes"] >= 10:
        g = dr[0]
        L(7, f"Longest {TEAM} spell without scoring: <b>{g['minutes']:.0f} min</b> ({ms.clock_label(m, g['start'])} to {ms.clock_label(m, min(g['end'], m.length_s - 1))}).")
    seg = ms.attacks_by(m, "segment")
    seg["diff"] = seg["points"] - seg["their_points"]
    if len(seg) >= 4:
        worst = seg.sort_values("diff").iloc[0]
        if worst["diff"] <= -3:
            L(6, f"Biggest gap in one spell: <b>{esc(worst['label'])}</b> ({worst['points']} v {worst['their_points']} pts).")
        h2 = seg[seg["label"].str.startswith("2nd")]
        if len(h2) >= 2:
            last = h2.tail(2)
            d = int(last["points"].sum() - last["their_points"].sum())
            if abs(d) >= 3:
                L(6, f"{esc(last.iloc[0]['label'])} to the end: {'+' if d > 0 else ''}{d} pts ({int(last['points'].sum())} v {int(last['their_points'].sum())}).")

    # players
    pt = ms.player_table(m, sh)
    if len(pt):
        top = pt.sort_values("points", ascending=False).iloc[0]
        if top["points"] > 0:
            L(5, f"Top scorer: <b>{esc(short_name(top['name']))}</b> {top['score']} ({top['points_play']} from play, {top['points_free']} from frees).")
        to = pt[pt["attack_turnovers"].fillna(0) >= 3].sort_values("attack_turnovers", ascending=False)
        for r in to.head(2).itertuples():
            L(6, f"{esc(short_name(r.name))} ended <b>{r.attack_turnovers} attacks</b> with a turnover.")
        if "pts_above_xp" in pt and pt["xp"].notna().any():
            best = pt.dropna(subset=["xp"]).sort_values("pts_above_xp")
            w = best.iloc[0]
            if w["pts_above_xp"] <= -2.5 and w["shots"] >= 4:
                L(5, f"{esc(short_name(w['name']))}: {w['points']} pts from {w['shots']} shots, expected {w['xp']:.1f}.")

    # numbers on the pitch
    nt = ms.numbers_table(m)
    for r in nt.itertuples():
        if r.state != "Level numbers" and r.minutes >= 5:
            L(5, f"{r.state} men for {r.minutes:.0f} min: {r.our_points} pts v {r.their_points}.")

    # turnovers
    to = ms.turnover_summary(m)
    if to["tracked"]:
        L(6, f"Turnovers: won <b>{to['won']}</b>, lost <b>{to['lost_total']}</b> ({to['in_attack']} ending an attack), balance {to['balance']:+d}.")

    out.sort(key=lambda x: -x[0])
    return [s for _, s in out[:9]]


# ---------- HTML ----------

CSS = """
:root{--ink:#141416;--muted:#66666b;--line:#e4e4e0;--fill:#f3f3f1;--green:#2e7d32;--red:#c62828}
*{box-sizing:border-box;border-radius:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:var(--ink);font:13px/1.45 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:820px;margin:0 auto;padding:28px 28px 60px}
header{border-bottom:3px solid var(--ink);padding-bottom:14px;margin-bottom:18px}
.meta{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
h1{font-size:30px;font-weight:800;letter-spacing:-.02em;margin:4px 0 2px}
h1 .v{color:var(--muted);font-weight:400;font-size:20px;margin:0 6px}
.sub{font-size:13px;color:var(--muted)}
.sub b{color:var(--ink)}
h2{font-size:15px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid var(--ink);padding-bottom:4px;margin:30px 0 10px}
h3{font-size:12px;font-weight:700;margin:14px 0 6px;text-transform:uppercase;letter-spacing:.04em}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--line);border-left:1px solid var(--line);margin:14px 0 6px}
.kpi{border-right:1px solid var(--line);border-bottom:1px solid var(--line);padding:8px 10px}
.kpi .k{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.kpi .v{font-size:22px;font-weight:800}
.kpi .s{font-size:11px;color:var(--muted)}
.kpi .s.up{color:var(--ink)}
ul.take{margin:6px 0 0;padding:0;list-style:none}
ul.take li{padding:6px 0 6px 18px;border-bottom:1px solid var(--line);position:relative}
ul.take li:before{content:"";position:absolute;left:2px;top:13px;width:7px;height:2px;background:var(--ink)}
table{border-collapse:collapse;width:100%;margin:6px 0 4px;font-variant-numeric:tabular-nums}
th,td{padding:4px 6px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
th{border-bottom:1px solid var(--ink);font-size:11px;text-transform:uppercase;letter-spacing:.03em;font-weight:700}
th:first-child,td:first-child{text-align:left}
td.l,th.l{text-align:left}
tr.tot td{font-weight:700;border-top:1px solid var(--ink)}
tr.sub td{color:var(--muted)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:start}
.three{display:grid;grid-template-columns:auto auto 1fr;gap:14px;align-items:start}
.chart svg{max-width:100%;height:auto;display:block}
.note{font-size:11px;color:var(--muted);margin:4px 0}
.key{font-size:11px;color:var(--muted);display:flex;gap:14px;flex-wrap:wrap;margin:2px 0 6px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;vertical-align:-1px;margin-right:4px}
.dot.g{background:var(--green)} .dot.r{border:1.5px solid var(--red)} .sq{border-radius:0}
.bar{display:inline-block;height:9px;background:var(--ink);vertical-align:middle}
.bar.f{background:#fff;border:1px solid var(--ink)}
.shotmap{max-width:600px;margin:0 auto}
table.players td:nth-child(2),table.players td:nth-child(5),table.players th:nth-child(2),table.players th:nth-child(5){text-align:left}
.checks li{margin:2px 0}
footer{margin-top:30px;border-top:1px solid var(--ink);padding-top:8px;font-size:11px;color:var(--muted)}
@page{size:A4;margin:12mm}
@media print{main{padding:0;max-width:none} h2,h3{break-after:avoid} .chart,table,.kpis{break-inside:avoid} .pb{break-before:page}}
"""


def kpi(label, value, sub="") -> str:
    return f'<div class="kpi"><div class="k">{esc(label)}</div><div class="v">{value}</div><div class="s">{sub}</div></div>'


def vs_avg(v, avg_v, fmt=pct) -> str:
    if avg_v is None or (isinstance(avg_v, float) and math.isnan(avg_v)):
        return ""
    return f"season avg {fmt(avg_v)}"


def table(headers: list[str], rows: list[list], cls: list[str] | None = None) -> str:
    th = "".join(f"<th>{h}</th>" for h in headers)
    body = ""
    for i, r in enumerate(rows):
        c = f' class="{cls[i]}"' if cls and cls[i] else ""
        body += f"<tr{c}>" + "".join(f"<td>{v}</td>" for v in r) + "</tr>"
    return f"<table><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table>"


SHOT_KEY = '''<div class="key"><span><i class="dot g"></i>score</span><span><i class="dot r"></i>miss</span><span>circle = from play, square = free</span><span>big black ring = goal</span><span>orange centre = 2-pointer</span><span>small number = shirt</span></div>'''


def shooting_tables(sh: pd.DataFrame) -> str:
    """Shots by type and by distance, for either team's shots."""
    st_rows = [[esc(r.label), r.shots, r.scores, pct(r.accuracy), r.points, num(r.pts_per_shot, 2), r.wide, r.short, r.blocked]
               for r in ms.shooting_table(sh).itertuples()]
    zt_rows = [[esc(r.band), r.source, frac(r.scores, r.shots), pct(r.accuracy), r.points] for r in ms.zone_table(sh).itertuples()]
    by_distance = '<p class="note">No shot spots.</p>'
    if zt_rows:
        by_distance = table(["Distance", "Source", "Scored", "Acc.", "Pts"], zt_rows).replace("<th>Source</th>", '<th class="l">Source</th>')
        for src in ["play", "free"]:
            by_distance = by_distance.replace(f"<td>{src}</td>", f'<td class="l">{src}</td>')
    return f"""{table(["", "Shots", "Scores", "Acc.", "Pts", "Pts/shot", "Wide", "Short", "Blk"], st_rows, [""] * (len(st_rows) - 1) + ["tot"])}
<h3>By distance from goal</h3>
<div>{by_distance}</div>"""


def opp_shooting_section(m: ms.Match, them: str, avg_accuracy: float | None) -> str:
    """Where they shot from and how it went. Empty if their shots weren't logged."""
    sh = ms.opp_shots(m)
    if sh.empty:
        return ""
    L, W = m.pitch
    arc_m = m.header.get("two_point_arc_m") or 40
    scored = int(sh["scored"].sum())
    avg = f" ({vs_avg(0, avg_accuracy)})" if vs_avg(0, avg_accuracy) else ""
    buttons = int((m.events["event_type"] == "opp_score").sum())
    extra = " Some of their scores were added with the +/− buttons, so they aren't in this section." if buttons else ""
    key = SHOT_KEY.replace("<span>small number = shirt</span>", "")
    return f"""<section class="pb"><h2>{esc(them)} shooting</h2>
<p>{esc(them)} scored <b>{frac(scored, len(sh))}</b> shots, {pct(ms.ratio(scored, len(sh)))}{avg}. <b>{int((sh['source'] == 'free').sum())}</b> of the {len(sh)} were from frees.</p>
<div class="chart shotmap">{charts.shot_map(sh, L, W, arc_m)}</div>
{key}
{shooting_tables(sh)}
<p class="note">{TEAM}'s goal at the top, drawn as they attacked it.{extra}</p>
</section>"""


def turnover_section(m: ms.Match) -> str:
    """How the ball was lost and won, per half."""
    tracked = m.is_tracked("turnovers")
    out = ""
    for side, title in [("lost", f"How {TEAM} lost the ball"), ("won", f"How {TEAM} won it back")]:
        t = ms.turnover_how(m, side)
        total = int(t["total"].sum())
        if not total:
            continue
        if t.loc[t["how"] != stats.NOT_RECORDED, "total"].sum() == 0:
            body = f'<p class="note">{total} logged, but none has a reason recorded.</p>'
        else:
            t = t[(t["how"] != stats.NOT_RECORDED) | (t["total"] > 0)]
            rows = [[esc(r.how), *r.halves, r.total, pct(r.total / total)] for r in t.itertuples()]
            sums = [sum(r[i + 1] for r in rows) for i in range(len(m.halves))]
            body = table(["", *[ms.HALF_SHORT[h] for h in m.halves], "Total", "%"], [*rows, ["All", *sums, total, ""]], [""] * len(rows) + ["tot"])
        out += f"<div><h3>{title}</h3>{body}</div>"
    if not out:
        return ""
    note = "Lost = attacks that ended in a turnover, plus balls lost before an attack started." if tracked else \
        "Turnovers weren't tracked, so this only counts attacks that ended in one."
    return f'<section><h2>Turnovers</h2><div class="two">{out}</div><p class="note">{note} The reason is an optional tap in the app.</p></section>'


def build_html(m: ms.Match, season: pd.DataFrame | None = None, rates: pd.DataFrame | None = None) -> str:
    h = m.header
    them = h.get("opposition") or "Opposition"
    L, W = m.pitch
    sc = ms.score_summary(m)
    sh = ms.expected_points(ms.shots(m), rates)
    k = ms.kickouts(m)
    hl = headline(m)
    avg = season_averages(season, hl["match_id"])
    a = lambda key: avg.get(key)  # noqa: E731

    parts = []
    # --- header ---
    halves = " · ".join(f"{ms.HALF_LABEL[x['half']]} {x['us']['text'].split(' ')[0]} v {x['them']['text'].split(' ')[0]}" for x in sc["halves"])
    parts.append(f"""<header>
<div class="meta">{esc(h.get('competition') or '')} · {esc(nice_date(h.get('date')))} · {esc(h.get('venue') or '')}</div>
<h1>{TEAM} {esc(sc['us']['text'])}<span class="v">v</span>{esc(them)} {esc(sc['them']['text'])}</h1>
<div class="sub"><b>{sc['result']}{f" by {sc['margin']}" if sc['margin'] else ''}</b> · {esc(halves)} ·
{TEAM} from play {sc['us_play']['text'].split(' ')[0]}, from frees {sc['us_free']['text'].split(' ')[0]}</div>
</header>""")

    # --- KPIs ---
    ours_ko, theirs_ko = ms.kickout_summary(k, "ours"), ms.kickout_summary(k, "theirs")
    to = ms.turnover_summary(m)
    tiles = [
        kpi("Attacks", hl["attacks"], f"{hl['shots']} shots · {hl['scores']} scores"),
        kpi("Attack conversion", pct(hl["conversion"]), vs_avg(hl["conversion"], a("conversion"))),
        kpi("Points per attack", num(hl["pts_per_attack"], 2), vs_avg(hl["pts_per_attack"], a("pts_per_attack"), lambda v: num(v, 2))),
        kpi("Shot accuracy", pct(hl["shot_accuracy"]), f"play {pct(hl['play_accuracy'])} · frees {pct(hl['free_accuracy'])}"),
        kpi(f"{TEAM} kickouts kept", pct(ours_ko["kept_pct"]) if m.is_tracked("kickouts_ours") else "not tracked",
            f"{frac(ours_ko['kept'], ours_ko['total'])}{' · ' + vs_avg(0, a('ko_kept')) if a('ko_kept') is not None else ''}" if m.is_tracked("kickouts_ours") else ""),
        kpi(f"{them} kickouts won", pct(theirs_ko["we_won_pct"]) if m.is_tracked("kickouts_theirs") else "not tracked",
            f"{frac(theirs_ko['we_won'], theirs_ko['total'])}{' · ' + vs_avg(0, a('their_ko_won')) if a('their_ko_won') is not None else ''}" if m.is_tracked("kickouts_theirs") else ""),
        kpi("Attacks lost (turnover)", hl["n_turnover"], f"{pct(ms.ratio(hl['n_turnover'], hl['attacks']))} of attacks"),
        kpi("Turnover balance", f"{to['balance']:+d}" if to["tracked"] else "not tracked",
            f"won {to['won']} · lost {to['lost_total']}" if to["tracked"] else ""),
    ]
    parts.append(f'<div class="kpis">{"".join(tiles)}</div>')

    # --- takeaways ---
    tk = takeaways(m, hl, avg, sh, k, them)
    parts.append("<section><h2>Takeaways</h2><ul class='take'>" + "".join(f"<li>{t}</li>" for t in tk) + "</ul>"
                 "<p class='note'>Counts picked from the tables below. They say what happened, not why.</p></section>")

    # --- flow ---
    runs = ms.scoring_runs(m)
    run_txt = "; ".join(f"{TEAM if r.team == 'us' else esc(them)} {r.points} pts ({ms.clock_label(m, r.start)}–{ms.clock_label(m, r.end)})" for r in runs.head(4).itertuples()) or "none of 3+ pts"
    dr_us, dr_them = ms.droughts(m, "us")[0], ms.droughts(m, "them")[0]
    seg = ms.attacks_by(m, "segment")
    parts.append(f"""<section><h2>How the match went</h2>
<div class="chart">{charts.score_worm(m, TEAM, them)}</div>
<div class="key"><span>Solid = {TEAM}, dashed = {esc(them)}, ring = goal, grey band = a team down a man.</span>
<span>Kickout strip: <i class="dot g"></i>we won the ball <i class="dot r"></i>we lost it</span></div>
<p><b>Unanswered runs (3+ pts):</b> {run_txt}.<br>
<b>Longest without scoring:</b> {TEAM} {dr_us['minutes']:.0f} min ({ms.clock_label(m, dr_us['start'])}–{ms.clock_label(m, min(dr_us['end'], m.length_s - 1))}),
{esc(them)} {dr_them['minutes']:.0f} min ({ms.clock_label(m, dr_them['start'])}–{ms.clock_label(m, min(dr_them['end'], m.length_s - 1))}).</p>
<h3>Points in each 10 minutes</h3>
<div class="chart">{charts.spell_bars(seg)}</div>
<p class="note">Number above each pair = our points minus theirs in that spell. 30'+ includes added time.</p>
</section>""")

    # --- attacks ---
    hb = ms.attacks_by(m, "half")
    tot = ms.attack_numbers(m.events)
    rows, cls = [], []
    def att_row(label, r, their):
        return [esc(label), r["attacks"], r["shots"], r["scores"], r["points"], pct(r["conversion"]), pct(r["shot_accuracy"]),
                num(r["pts_per_attack"], 2), r["n_turnover"], r["n_wide"] + r["n_short"] + r["n_blocked"], their]
    for r in hb.to_dict("records"):
        rows.append(att_row(r["label"], r, r["their_points"])); cls.append("")
    rows.append(att_row("Match", tot, sc["them"]["total"])); cls.append("tot")
    seg_rows = [att_row(r["label"], r, r["their_points"]) for r in seg.to_dict("records")]
    nt = ms.numbers_table(m)
    nt_html = ""
    if len(nt) > 1:
        nt_html = "<h3>By numbers on the pitch</h3>" + table(
            ["", "Minutes", "Attacks", f"{TEAM} pts", f"{esc(them)} pts", "Net per 10 min"],
            [[esc(r.state), num(r.minutes, 0), r.attacks, r.our_points, r.their_points, f"{r.diff_per_10:+.1f}"] for r in nt.itertuples()])
    hdr = ["", "Attacks", "Shots", "Scores", "Pts", "Conv.", "Shot acc.", "Pts/att.", "T/O", "Missed", f"{esc(them)} pts"]
    parts.append(f"""<section><h2>Attacks</h2>
{table(hdr, rows, cls)}
<h3>By 10-minute spell</h3>
{table(hdr, seg_rows)}
<p class="note">Conversion = scores ÷ attacks. Shot acc. = scores ÷ shots. T/O = attack ended in a turnover. Missed = wide, short or blocked.</p>
{nt_html}</section>""")

    # --- shooting ---
    xp_note = ""
    if sh["xp"].notna().any():
        xp = sh["xp"].sum()
        xp_note = (f"<p><b>Expected points:</b> these shots were worth <b>{xp:.1f} pts</b> at the season's normal rate from the same zones; "
                   f"we got <b>{int(sh['points'].sum())}</b> ({int(sh['points'].sum()) - xp:+.1f}). Above 0 = finished better than usual.</p>")
    arc_m = h.get("two_point_arc_m") or 40
    parts.append(f"""<section><h2>Shooting</h2>
<div class="chart shotmap">{charts.shot_map(sh, L, W, arc_m)}</div>
{SHOT_KEY}
{shooting_tables(sh)}
{xp_note}
<p class="note">Their goal at the top. Dashed arc = 2-point line ({arc_m:g} m). Points per shot counts a goal as 3 and a 2-pointer as 2, so it's the fairest way to compare shot types.</p>
</section>""")

    parts.append(opp_shooting_section(m, them, a("opp_accuracy")))

    # --- kickouts ---
    ko_html = ""
    if m.is_tracked("kickouts_ours") or m.is_tracked("kickouts_theirs"):
        maps = ""
        for team, title, on in [("ours", f"{TEAM} kickouts", m.is_tracked("kickouts_ours")), ("theirs", f"{them} kickouts", m.is_tracked("kickouts_theirs"))]:
            maps += f'<div class="chart">{charts.kickout_map(k, team, L, W, title) if on else "<p class=note>Not tracked.</p>"}</div>'
        def ko_rows(s, team):
            lbl = f"{TEAM} kickouts" if team == "ours" else f"{esc(them)} kickouts"
            dep = s["by_depth"]
            won = s["kept"] if team == "ours" else s["we_won"]
            return [lbl, s["total"], f"{frac(won, s['total'])} ({pct(ms.ratio(won, s['total']))})", s["clean"], f"{frac(s['breaks_we_won'], s['break'])}", s["out"],
                    *[f"{frac(dep[d]['kept'] if team == 'ours' else dep[d]['n'] - dep[d]['kept'], dep[d]['n'])}" for d in ["short", "mid", "long"]]]
        kr = []
        if m.is_tracked("kickouts_ours"):
            kr.append(ko_rows(ours_ko, "ours"))
        if m.is_tracked("kickouts_theirs"):
            kr.append(ko_rows(theirs_ko, "theirs"))
        ch = ms.kickout_chain_summary(ms.kickout_chains(m))
        ch_rows = [[esc(r.label.replace("Our", TEAM).replace("Their", them)), r.kickouts, r.our_points, r.their_points, f"{r.net_per_ko:+.2f}"] for r in ch.itertuples()]
        after = f"""<h3>What came of each kickout</h3>
{table(["", "Kickouts", f"{TEAM} pts after", f"{esc(them)} pts after", "Net per kickout"], ch_rows)}
<p class="note">Points scored between that kickout and the next one (a kickout follows every score and wide). An estimate: a turnover in between also counts.</p>""" if ch_rows else ""
        ko_html = f"""<section class="pb"><h2>Kickouts</h2>
<div class="three">{maps}<div>
<div class="key"><span><i class="dot g"></i>we won the ball</span><span><i class="dot r"></i>we lost it</span><span>× out of play</span></div>
<p class="note">Drawn as the kicker sees it: their own goal at the bottom. Zone numbers = won by {TEAM} / kicked. Lines: 20 m, 45 m, halfway; thirds across.</p></div></div>
{table(["", "Kicked", "Won by " + TEAM, "Clean", "Breaks won by " + TEAM, "Out", "Short", "Mid", "Long"], kr)}
<p class="note">Short / Mid / Long = won by {TEAM} / kicked, for each length (short = up to 45 m, mid = to halfway, long = past halfway, from the kicker's goal).</p>
{after}
</section>"""
    parts.append(ko_html)
    parts.append(turnover_section(m))

    # --- players ---
    pt = ms.player_table(m, sh)
    if len(pt):
        maxp = max(int(pt["points"].max()), 1)
        prow, pcls = [], []
        for r in pt.itertuples():
            bar = (f'<span class="bar" style="width:{r.points_play / maxp * 60:.0f}px"></span>'
                   f'<span class="bar f" style="width:{r.points_free / maxp * 60:.0f}px"></span>') if r.points else ""
            xp_cell = f"{r.pts_above_xp:+.1f}" if not math.isnan(r.xp) and r.shots else ""
            to_cells = [r.to_won, r.to_lost] if to["tracked"] else []
            prow.append([esc(r.number if r.number is not None else ""), esc(short_name(r.name)), r.minutes,
                         esc(r.score), bar, frac(r.scores_play, r.shots_play), frac(r.scores_free, r.shots_free), r.wides + r.short + r.blocked,
                         xp_cell, "–" if pd.isna(r.attack_turnovers) else r.attack_turnovers, *to_cells, esc(r.cards)])
            pcls.append("" if r.started else "sub")
        ph = ["#", "Player", "Min", "Score", "Pts (play ■ free □)", "Play", "Frees", "Missed", "v xP", "Att. T/O"] + (["T/O won", "T/O lost"] if to["tracked"] else []) + ["Cards"]
        tbl = table(ph, prow, pcls).replace("<table>", '<table class="players">', 1).replace("<th>Player</th>", '<th class="l">Player</th>').replace("<th>Pts (play ■ free □)</th>", '<th class="l">Pts (play ■ free □)</th>')
        parts.append(f"""<section class="pb"><h2>Players</h2>{tbl}
<p class="note">Grey rows = came on as a sub. Minutes from the team list, subs and cards (sin-bin time taken off). Play / Frees = scored/shots.
v xP = points minus expected points from the same zones (season rates; blank until there are enough season shots). Att. T/O = attacks this player ended with a turnover.</p></section>""")

    # --- subs and cards ---
    e = m.events
    subs = e[e["event_type"] == "sub"]
    cards = e[e["event_type"] == "card"]
    lineup = {p["playerId"]: p for p in (h.get("lineup") or [])}
    nm = lambda pid, n: short_name(lineup.get(pid, {}).get("name")) if isinstance(pid, str) and pid in lineup else (f"#{int(n)}" if pd.notna(n) else "?")  # noqa: E731
    lines = [f"{ms.clock_label(m, r.t)} {esc(nm(r.player_id, r.player))} on for {esc(nm(r.player_off_id, r.player_off))}{' (blood)' if r.outcome == 'blood' else ''}" for r in subs.itertuples()]
    clines = [f"{ms.clock_label(m, r.t)} {r.outcome} card: {TEAM + ' ' + esc(nm(r.player_id, r.player)) if r.team == 'ours' else esc(them) + (f' #{int(r.player)}' if pd.notna(r.player) else '')}" for r in cards.itertuples()]
    parts.append(f"""<section><h2>Subs and cards</h2><div class="two"><div><h3>Subs</h3>{'<br>'.join(lines) or '<span class=note>None logged.</span>'}</div>
<div><h3>Cards</h3>{'<br>'.join(clines) or '<span class=note>None logged.</span>'}</div></div></section>""")

    # --- season context ---
    mets = [(c, lbl) for c, lbl in SEASON_METRICS if c in avg]
    if mets:
        shown = season.copy()  # this match's own dot = the numbers at the top of the page
        for c, _ in mets:
            shown.loc[shown["match_id"] == hl["match_id"], c] = hl[c]
        parts.append(f"""<section><h2>Against the other matches</h2>
<div class="chart">{charts.season_strip(shown, hl['match_id'], mets)}</div>
<p class="note">Each dot is a match in date order; black = this match; dotted line = average of the others ({len(season) - 1} matches; no dot = not tracked). Data marked "not confident" is left out of the other matches.</p></section>""")

    # --- data checks + footer ---
    checks = ms.data_checks(m)
    parts.append("<section><h2>Data checks</h2>" + ("<ul class='checks'>" + "".join(f"<li>{esc(c)}</li>" for c in checks) + "</ul>" if checks else "<p class='note'>Nothing missing.</p>") + "</section>")
    parts.append(f"""<footer>Logged with the MSP stats app {esc(h.get('app_version') or '')} · data format v{esc(h.get('data_format_version'))} ·
match {esc(h.get('match_id'))} · camera {esc(h.get('camera_position') or '–')} · report made {nice_date(Date.today().isoformat())}.
Attacks start when we carry the ball past our {esc(h.get('attack_start_line_m') or 45)} m line.</footer>""")

    title = f"{TEAM} v {them} · {h.get('date') or 'no date'}"
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(title)}</title><style>{CSS}</style></head><body><main>{''.join(parts)}</main></body></html>"""


# ---------- PDF via Edge / Chrome (optional) ----------

def find_browser() -> str | None:
    for name in ["msedge", "chrome", "google-chrome", "chromium", "chromium-browser"]:
        if p := shutil.which(name):
            return p
    for p in [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
              r"C:\Program Files\Google\Chrome\Application\chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
              "/opt/pw-browsers/chromium"]:
        if Path(p).exists():
            return p
    return None


def html_to_pdf(html_path: Path) -> Path | None:
    browser = find_browser()
    if not browser:
        print("No Edge/Chrome found for --pdf: open the .html and use Print > Save as PDF.")
        return None
    pdf = html_path.with_suffix(".pdf")
    pdf.unlink(missing_ok=True)  # or an old one still open would look like the new one
    subprocess.run([browser, "--headless", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer",
                    f"--print-to-pdf={pdf}", html_path.resolve().as_uri()], check=False, capture_output=True, timeout=120)
    return pdf if pdf.exists() else None


# ---------- main ----------

def pick(all_matches: list[ms.Match], key: str | None) -> list[ms.Match]:
    if not key:
        return [all_matches[-1]]
    key = key.lower()
    hits = [x for x in all_matches if key in " ".join(str(x.header.get(f, "")) for f in ["match_id", "date", "opposition"]).lower()]
    return hits


def file_names(all_matches: list[ms.Match]) -> dict[str, str]:
    """match_id -> file name without its ending. Two matches that would get the same name both get their id added."""
    names = {x.header["match_id"]: f"{stats.slug(x.header.get('date')) or 'no-date'}_{stats.slug(x.header.get('opposition')) or 'match'}" for x in all_matches}
    twice = {n for n, c in Counter(names.values()).items() if c > 1}
    return {i: f"{n}_{stats.slug(i)}" if n in twice else n for i, n in names.items()}


def main(argv=None) -> int:
    try:
        return run(argv)
    except PermissionError as err:
        print(stats.cant_write(err))
        return 1


def run(argv) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("path", help="a *_match.zip, or a folder of them")
    ap.add_argument("--match", help="which match (part of its date, opposition or id); default the newest")
    ap.add_argument("--all", action="store_true", help="a report for every match")
    ap.add_argument("--out", help="output folder (default: match-reports next to the exports)")
    ap.add_argument("--pdf", action="store_true", help="also save a PDF using Edge or Chrome")
    args = ap.parse_args(argv)

    path = Path(args.path)
    m_all, ev_all, problems = stats.load_folder(path)
    for p in problems:
        print("WARNING:", p)
    if m_all.empty:
        print("No matches found."); return 1
    all_matches = ms.build_matches(m_all, ev_all)
    # season context: the other matches, with "not confident" data left out
    season = season_table(all_matches)
    season_shots = stats.shots_table(stats.drop_unreliable(ev_all), m_all)
    rates = stats.zone_rates(season_shots) if len(season_shots) >= MIN_SHOTS_FOR_XP else None

    targets = all_matches if args.all else pick(all_matches, args.match)
    if not targets:
        print(f"No match matches '{args.match}'."); return 1
    out = Path(args.out) if args.out else (path if path.is_dir() else path.parent) / "match-reports"
    out.mkdir(parents=True, exist_ok=True)
    names = file_names(all_matches)
    for m in targets:
        name = names[m.header["match_id"]]
        page = out / f"{name}.html"
        page.write_text(build_html(m, season, rates), encoding="utf-8")
        stats.write_csv(ms.player_table(m, ms.expected_points(ms.shots(m), rates)), out / f"{name}_players.csv")
        sc = ms.score_summary(m)
        print(f"{TEAM} {sc['us']['text']} v {m.header.get('opposition') or 'Opposition'} {sc['them']['text']}  ->  {page}")
        if args.pdf and (pdf := html_to_pdf(page)):
            print(f"   PDF: {pdf}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
