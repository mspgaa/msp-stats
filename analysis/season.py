"""Season report from the app's "Full match data" exports.

Usage (from the repo folder):
    python analysis/season.py PATH/TO/EXPORTS
    python analysis/season.py PATH/TO/EXPORTS --competition League --from 2027-03-01

Writes season_report.pdf and a tables/ folder of CSVs into --out
(default: a "season-report" folder next to the exports).
"""
from __future__ import annotations

import argparse
import math
from datetime import date as Date
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.patches import Rectangle, Wedge
import numpy as np
import pandas as pd

import match_stats as ms
import stats

GREEN, RED, GREY, INK = "#2e7d32", "#c62828", "#757575", "#212121"
LOW_N = 8  # cells with fewer than this are greyed out: too few to judge
plt.rcParams.update({"font.size": 9, "axes.edgecolor": "#757575", "axes.labelcolor": INK,
                     "xtick.color": INK, "ytick.color": INK, "font.family": "DejaVu Sans"})


def pct(v):
    return "–" if v is None or (isinstance(v, float) and math.isnan(v)) else f"{v * 100:.0f}%"


def day(d) -> str:
    return "No date" if pd.isna(d) else f"{d:%d %b}"


def labels_for(df, notes=None) -> list[str]:
    return [f"{day(d)}\n{o}{chr(10) + n if n else ''}" for d, o, n in zip(df["date"], df["opposition"], notes if notes is not None else [""] * len(df))]


def count(n: int, word: str) -> str:
    return f"{n} {word}{'s' if n != 1 else ''}"


def from_matches(n: int, total: int) -> str:
    """Says how much a page rests on: "from 5 of 12 matches"."""
    return f"from {n} of {total} match{'es' if total != 1 else ''}"


def green_cmap():
    return matplotlib.colors.LinearSegmentedColormap.from_list("g", ["#e0e0e0", "#a5d6a7", GREEN])


def red_cmap():
    return matplotlib.colors.LinearSegmentedColormap.from_list("r", ["#e0e0e0", "#ef9a9a", RED])


# ---------- page 1: attack funnel ----------

def page_funnel(pdf, funnel, title):
    fig, axes = plt.subplots(2, 1, figsize=(11.69, 8.27), height_ratios=[1.3, 1])
    fig.suptitle(f"{title}: attacks over the season", fontsize=14, x=0.06, ha="left")
    x = np.arange(len(funnel))
    labels = labels_for(funnel, funnel["note"])

    ax = axes[0]
    err = [funnel["conversion"] - funnel["conv_low"], funnel["conv_high"] - funnel["conversion"]]
    ax.errorbar(x, funnel["conversion"], yerr=err, fmt="o", color=GREEN, ecolor="#c8e6c9", elinewidth=6, label="Attack conversion (scores ÷ attacks), bar = 95% range")
    ax.plot(x, funnel["shot_accuracy"], "s-", color=INK, lw=1, ms=4, label="Shot accuracy (scores ÷ shots)")
    ax.plot(x, funnel["turnover_rate"], "^-", color=RED, lw=1, ms=4, label="Attacks ending in a turnover")
    if len(funnel) >= 3:
        ax.plot(x, funnel["conversion"].rolling(3, min_periods=3).mean(), "--", color=GREEN, lw=1.5, label="Conversion, 3-match average")
    season_conv = funnel["scores"].sum() / max(funnel["attacks"].sum(), 1)
    ax.axhline(season_conv, color=GREY, lw=0.8, ls=":")
    ax.text(-0.4, season_conv + 0.02, f"season conversion {pct(season_conv)}", color=GREY, fontsize=8)
    ax.set_ylim(0, 1)
    ax.yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1))
    ax.set_xticks(x, labels)
    ax.set_xlim(-0.6, len(funnel) - 0.4)
    ax.legend(loc="upper left", fontsize=8, frameon=False, ncol=2)
    ax.spines[["top", "right"]].set_visible(False)

    ax = axes[1]
    w = 0.27
    ax.bar(x - w, funnel["attacks"], w, color="#bdbdbd", label="Attacks")
    ax.bar(x, funnel["shots"], w, color="#616161", label="Shots")
    ax.bar(x + w, funnel["scores"], w, color=GREEN, label="Scores")
    for i, r in funnel.iterrows():
        res = "W" if r.our_total > r.their_total else "L" if r.our_total < r.their_total else "D"
        ax.text(i, r.attacks + 1, f"{res} {r.our_total}–{r.their_total}", ha="center", fontsize=7, color=INK)
    ax.set_xticks(x, labels)
    ax.legend(loc="upper left", fontsize=8, frameon=False, ncol=3)
    ax.set_ylim(0, funnel["attacks"].max() * 1.25 + 1)
    ax.spines[["top", "right"]].set_visible(False)
    fig.text(0.06, 0.015, "Totals in points (goal = 3). The green bar is the range the true rate is likely in: if bars overlap, the change may just be luck." +
             ("\n\"Half only\": attacks or shots were marked not confident in the other half, so it is left out of the attack numbers. The result still counts every score." if funnel["note"].any() else ""), fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.03, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


# ---------- page 2: shot zones ----------

def draw_zones(ax, rates, shots, source, L=140, W=85, cmap=None):
    ax.set_aspect("equal")
    ax.set_xlim(0, W); ax.set_ylim(L - 62, L + 1)
    ax.add_patch(Rectangle((0, L - 62), W, 63, color="#e8f5e9", zorder=0))
    cmap = cmap or green_cmap()
    r = rates[rates["source"] == source].set_index(["band", "side"])
    angles = {"left": (180, 270 - stats.CENTRAL_DEG), "centre": (270 - stats.CENTRAL_DEG, 270 + stats.CENTRAL_DEG), "right": (270 + stats.CENTRAL_DEG, 360)}
    clip = Rectangle((0, L - 62), W, 62, transform=ax.transData)
    for lo, hi, band in stats.DIST_BANDS:
        outer = min(hi, 80)
        for side in stats.SIDES:
            row = r.loc[(band, side)]
            n = row["shots"]
            low = n < LOW_N
            wdg = Wedge((W / 2, L), outer, *angles[side], width=outer - lo, facecolor="white" if low else cmap(row["score_pct"]),
                        edgecolor="#bdbdbd" if low else "white", hatch="///" if low else None, lw=1.5, zorder=1)
            wdg.set_clip_path(clip); ax.add_patch(wdg)
            mid_r = (lo + min(hi, 55)) / 2
            a = math.radians(sum(angles[side]) / 2)
            tx, ty = W / 2 + mid_r * math.cos(a), L + mid_r * math.sin(a)
            tx = min(max(tx, 7), W - 7)
            if n:
                ax.text(tx, ty, f"{row['scores']}/{n}\n{pct(row['score_pct'])}", ha="center", va="center", fontsize=8,
                        color=INK if n >= LOW_N else GREY, zorder=3)
    s = shots[shots["source"] == source]
    ax.scatter(s.loc[s.scored, "x"], s.loc[s.scored, "y"], s=6, color=GREEN, alpha=0.5, zorder=2)
    ax.scatter(s.loc[~s.scored, "x"], s.loc[~s.scored, "y"], s=6, facecolors="none", edgecolors=RED, lw=0.5, alpha=0.5, zorder=2)
    ax.add_patch(Wedge((W / 2, L), stats.DIST_BANDS[-1][0], 180, 360, width=0.01, edgecolor=INK, ls="--", lw=0.8, fill=False, zorder=2))
    ax.set_xticks([]); ax.set_yticks([])
    ax.set_title(f"From {source}: {int(s.scored.sum())}/{len(s)} scored ({pct(s.scored.mean() if len(s) else math.nan)})", fontsize=10)


def page_shots(pdf, rates, shots, title):
    fig, axes = plt.subplots(1, 2, figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: where we score from", fontsize=14, x=0.06, ha="left")
    for ax, source in zip(axes, ["play", "free"]):
        draw_zones(ax, rates, shots, source)
    fig.text(0.06, 0.05, f"Each zone: scored / shots, shaded by score %. Striped = under {LOW_N} shots, too few to judge. Dashed line = 2-point arc (40 m).\n"
             "Their goal is at the top. Dots: green = score, red ring = miss (wide, short or blocked).", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.08, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


def page_opp_shots(pdf, rates, shots, source_txt, title):
    fig, axes = plt.subplots(1, 2, figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: where opponents score from ({source_txt})", fontsize=14, x=0.06, ha="left")
    for ax, source in zip(axes, ["play", "free"]):
        if (rates["source"] == source).any():
            draw_zones(ax, rates, shots, source, cmap=red_cmap())
        else:
            ax.axis("off"); ax.set_title(f"From {source}: none logged", fontsize=10)
    fig.text(0.06, 0.05, f"Each zone: scored / shots, darker red = they score more often. Striped = under {LOW_N} shots, too few to judge. Dashed line = 2-point arc (40 m).\n"
             "OUR goal is at the top, drawn as they attack it. Dots: green = score, red ring = miss (wide, short or blocked).", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.08, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


# ---------- how turnovers happened ----------

HOW_SHADES = [INK, "#757575", "#bdbdbd", "#e6e6e6"]


def page_turnovers(pdf, lost, won, notes, title):
    """Stacked bars per match. notes = per match, '' or why some of it is missing."""
    fig, axes = plt.subplots(2, 1, figsize=(11.69, 8.27))
    used = sum(n == "" or n.endswith("only") for n in notes)
    fig.suptitle(f"{title}: how turnovers happened ({from_matches(used, len(lost))})", fontsize=14, x=0.06, ha="left")
    x = np.arange(len(lost))
    labels = labels_for(lost, notes)
    for ax, df, name in [(axes[0], lost, "Ball lost"), (axes[1], won, "Ball won back")]:
        kinds = [c for c in df.columns if c not in ("match_id", "date", "opposition")]
        df = df.assign(**{k: df[k].fillna(0).astype(int) for k in kinds})  # blank = not tracked: no bar, and the label says so
        total = df[kinds].sum()
        recorded = total.drop(stats.NOT_RECORDED).sum()
        base = np.zeros(len(df))
        for i, k in enumerate(kinds):
            blank = k == stats.NOT_RECORDED
            share = "" if blank or not recorded else f" ({pct(total[k] / recorded)})"
            ax.bar(x, df[k], 0.6, bottom=base, color="white" if blank else HOW_SHADES[i], edgecolor=GREY if blank else "white",
                   hatch="///" if blank else None, lw=0.8, label=f"{k} {total[k]}{share}")
            for xi, v, b in zip(x, df[k], base):
                if v and not blank:
                    ax.text(xi, b + v / 2, str(v), ha="center", va="center", fontsize=7, color="white" if i < 2 else INK)
            base += df[k].to_numpy()
        ax.set_title(f"{name}: {int(total.sum())}, reason recorded for {int(recorded)}", fontsize=10, loc="left")
        ax.set_xticks(x, labels)
        ax.set_ylim(0, max(base.max(), 1) * 1.3)
        ax.yaxis.set_major_locator(matplotlib.ticker.MaxNLocator(integer=True))
        ax.legend(loc="upper left", fontsize=8, frameon=False, ncol=5)
        ax.spines[["top", "right"]].set_visible(False)
    fig.text(0.06, 0.02, "% = share of the turnovers with a reason recorded. Lost = attacks that ended in a turnover + balls lost before an attack started.\n"
             "Matches where turnovers weren't tracked are left empty and aren't in the totals. \"Half only\" = the other half was marked not confident.", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.06, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


ROWS_PER_PAGE = 22


def page_players(pdf, players, no_player, title):
    """Every player with a shot, over as many pages as it takes."""
    pages = max(math.ceil(len(players) / ROWS_PER_PAGE), 1)
    for p in range(pages):
        part = players.iloc[p * ROWS_PER_PAGE:(p + 1) * ROWS_PER_PAGE]
        fig, ax = plt.subplots(figsize=(11.69, 8.27))
        fig.suptitle(f"{title}: finishing against expected{f' ({p + 1} of {pages})' if pages > 1 else ''}", fontsize=14, x=0.06, ha="left")
        ax.axis("off")
        cols = ["Player", "Shots", "Scores", "Score %", "Points", "Expected", "+/− expected"]
        body = [[r["name"] or r["player_id"], r.shots, r.scores, pct(r.score_pct), r.points, f"{r.xp:.1f}", f"{r.pts_above_xp:+.1f}"]
                for _, r in part.iterrows()]
        if body:
            t = ax.table(cellText=body, colLabels=cols, loc="upper center", cellLoc="center", colLoc="center")
            t.auto_set_font_size(False); t.set_fontsize(9); t.scale(1, 1.4)
            for (i, j), c in t.get_celld().items():
                c.set_edgecolor("#e0e0e0")
                if i == 0: c.set_facecolor("#eeeeee"); c.set_text_props(weight="bold")
                elif part.iloc[i - 1]["low_n"]: c.set_text_props(color=GREY)
                elif j == 6: c.set_text_props(color={"above": GREEN, "below": RED}.get(part.iloc[i - 1]["verdict"], INK), weight="bold")
        fig.text(0.06, 0.03,
                 "Expected = the points an average MSP shooter would get from the same shots (same zones, play or free).\n"
                 "Green / red = above / below by more than luck alone would usually give. Black = the gap could be luck.\n"
                 f"Grey = under {stats.MIN_FINISHING_SHOTS} shots, too few to judge: listed last, most shots first."
                 + (f" Not in the table: {count(no_player, 'shot')} with no player logged." if no_player else ""),
                 fontsize=8, color=GREY)
        pdf.savefig(fig); plt.close(fig)


# ---------- page 3: kickouts ----------

def draw_ko_grid(ax, z, team, label):
    cmap = green_cmap()
    t = z[z["team"] == team].set_index(["depth", "width"])
    for i, depth in enumerate(["long", "mid", "short"]):
        for j, width in enumerate(["left", "centre", "right"]):
            row = t.loc[(depth, width)]
            n = row["kickouts"]
            low = n < LOW_N
            ax.add_patch(Rectangle((j, 2 - i), 1, 1, facecolor="white" if low else cmap(row["we_won_pct"]),
                                   edgecolor="#bdbdbd" if low else "white", hatch="///" if low else None, lw=1 if low else 3))
            ax.text(j + 0.5, 2 - i + 0.5, f"{row['we_won']}/{n}\n{pct(row['we_won_pct'])}" if n else "–", ha="center", va="center",
                    fontsize=11, color=INK if n >= LOW_N else GREY)
    ax.set_xlim(0, 3); ax.set_ylim(0, 3); ax.set_aspect("equal")
    ax.set_xticks([0.5, 1.5, 2.5], ["left", "centre", "right"])
    ax.set_yticks([0.5, 1.5, 2.5], ["short", "mid", "long"])
    ax.tick_params(length=0)
    for s in ax.spines.values(): s.set_visible(False)
    tt = z[z["team"] == team]
    w, n = int(tt["we_won"].sum()), int(tt["kickouts"].sum())
    ax.set_title(f"{label}: we won {w}/{n} ({pct(w / n if n else math.nan)})", fontsize=10)


def page_kickouts(pdf, zones, contests, sources, title):
    fig = plt.figure(figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: kickouts", fontsize=14, x=0.06, ha="left")
    gs = fig.add_gridspec(2, 2, height_ratios=[3, 1])
    draw_ko_grid(fig.add_subplot(gs[0, 0]), zones, "ours", f"Our kickouts ({sources[0]})")
    draw_ko_grid(fig.add_subplot(gs[0, 1]), zones, "theirs", f"Their kickouts ({sources[1]})")
    ax = fig.add_subplot(gs[1, :]); ax.axis("off")
    body = []
    for team, lbl in [("ours", "Our kickouts"), ("theirs", "Their kickouts")]:
        row = [lbl]
        for c in ["clean", "break", "out"]:
            r = contests[(contests["team"] == team) & (contests["contest"] == c)]
            row.append(f"{int(r.we_won.sum())}/{int(r.kickouts.sum())} ({pct(r.we_won_pct.iloc[0]) if len(r) else '–'})")
        body.append(row)
    t = ax.table(cellText=body, colLabels=["", "Clean: we won", "Break: we won", "Out of play: we won"], loc="center", cellLoc="center")
    t.auto_set_font_size(False); t.set_fontsize(9); t.scale(1, 1.6)
    for (i, j), c in t.get_celld().items():
        c.set_edgecolor("#e0e0e0")
        if i == 0: c.set_facecolor("#eeeeee"); c.set_text_props(weight="bold")
    fig.text(0.06, 0.03, f"Zones are as the kicker sees them (left/right facing up the pitch from their own goal). Every % is OUR win %.\n"
             f"Striped = under {LOW_N} kickouts, too few to judge.", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.06, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


# ---------- main ----------

# ---------- what the points were after kickouts of each length ----------

def page_kickout_lengths(pdf, t, source_txt, title):
    fig, axes = plt.subplots(2, 1, figsize=(11.69, 8.27), sharex=True)
    fig.suptitle(f"{title}: points that followed kickouts of each length ({source_txt})", fontsize=14, x=0.06, ha="left")
    spots = t[t["depth"] != "none"]
    lim = max(spots["net_per_ko"].abs().max(), 0.2) * 1.15
    for ax, team, label in [(axes[0], "ours", "Our kickouts"), (axes[1], "theirs", "Their kickouts")]:
        g = spots[spots["team"] == team].reset_index(drop=True)
        for i, r in g.iterrows():
            low = r.kickouts < LOW_N
            if r.kickouts:
                ax.barh(i, r.net_per_ko, 0.5, color="white" if low else INK, edgecolor=GREY if low else INK, hatch="///" if low else None, lw=0.8)
            txt = f"{count(r.kickouts, 'kickout')}, we won {r.we_won}.  Points after: us {r.our_points}, them {r.their_points}.  Net {r.net:+d}" + (f" ({r.net_per_ko:+.2f} each)" if r.kickouts else "")
            ax.text(-lim, i - 0.36, txt if r.kickouts else "none", fontsize=9, color=GREY if low else INK, va="center")
        ax.axvline(0, color=INK, lw=0.8)
        ax.set_yticks(range(len(g)), g["depth"], fontsize=10)
        ax.set_ylim(len(g) - 0.6, -0.6); ax.set_xlim(-lim, lim)
        ax.set_title(label, fontsize=11, loc="left", weight="bold")
        ax.tick_params(length=0)
        ax.spines[["top", "right", "left"]].set_visible(False)
    axes[1].set_xlabel("Net points per kickout (right = we came out ahead)")
    none = int(t.loc[t["depth"] == "none", "kickouts"].sum())
    fig.text(0.06, 0.02, f"Points after = scored between that kickout and the next one, whoever had won the ball. An estimate: turnovers in between count too. Striped = under {LOW_N} kickouts, too few to judge.\n"
             "Length is from the kicker's goal: short = up to 45 m, mid = to halfway, long = past halfway. Only matches with both teams' kickouts tracked."
             + (f" {none} with no spot left out." if none else ""), fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.07, 1, 0.95), h_pad=2)
    pdf.savefig(fig); plt.close(fig)


# ---------- where our attacks start ----------

MIN_KNOWN = 0.6  # with fewer known starts than this the table would mislead


def page_attack_starts(pdf, t, source_txt, title):
    fig, ax = plt.subplots(figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: where our attacks start ({source_txt})", fontsize=14, x=0.06, ha="left")
    total = int(t["attacks"].sum())
    unknown = int(t.loc[t["start"] == "unknown", "attacks"].sum())
    known = (total - unknown) / total
    fig.text(0.06, 0.905, f"Start known for {total - unknown} of {total} attacks ({pct(known)}).", fontsize=11, color=INK, weight="bold")
    if known < MIN_KNOWN:
        ax.axis("off")
        fig.text(0.06, 0.86, f"Under {pct(MIN_KNOWN)}, so the breakdown is not shown: too many starts are missing to compare them.\n"
                 "An attack has no start when the ball we won before it (a kickout or a turnover) wasn't logged.", fontsize=10, color=INK, va="top")
        pdf.savefig(fig); plt.close(fig)
        return
    y = np.arange(len(t))
    base = np.zeros(len(t))
    for col, label, style in [("score", "Score", {"color": GREEN}), ("miss", "Missed shot", {"color": "white", "edgecolor": RED, "hatch": "////"}), ("turnover", "Turnover", {"color": "#bdbdbd"})]:
        ax.barh(y, t[col], 0.5, left=base, label=label, lw=0.8, **style)
        for yi, v, b in zip(y, t[col], base):
            if v >= max(total * 0.012, 1):
                ax.text(b + v / 2, yi, str(v), ha="center", va="center", fontsize=9, color="white" if col == "score" else INK,
                        bbox={"facecolor": "white", "edgecolor": "none", "pad": 1} if col == "miss" else None)
        base += t[col].to_numpy(dtype=float)
    for i, r in t.reset_index(drop=True).iterrows():
        few = r.attacks < LOW_N
        ax.text(base[i] + base.max() * 0.012, i, "none" if not r.attacks else f"{count(r.attacks, 'attack')} ({pct(r.share)})\n{pct(r.conversion)} scored, {r.pts_per_attack:.2f} pts per attack" + (", too few to judge" if few else ""),
                va="center", fontsize=9, color=GREY if few else INK)
    ax.set_yticks(y, t["label"], fontsize=10); ax.invert_yaxis()
    ax.set_xlim(0, base.max() * 1.32); ax.set_xticks([])
    ax.tick_params(length=0)
    ax.spines[["top", "right", "bottom"]].set_visible(False)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1), fontsize=9, frameon=False, ncol=3)
    fig.text(0.06, 0.03, "Start = the last time we won the ball before the attack, worked out from the kickouts and turnovers logged. Same rules as Attack chains in the app.\n"
             "Only matches with both teams' kickouts and turnovers tracked.", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.07, 1, 0.9))
    pdf.savefig(fig); plt.close(fig)


# ---------- shot choice ----------

def page_shot_choice(pdf, t, before, last, title):
    fig, axes = plt.subplots(1, 2, figsize=(11.69, 8.27), sharey=True)
    fig.suptitle(f"{title}: shot choice from play, last {last} matches against the {before} before", fontsize=14, x=0.06, ha="left")
    y = np.arange(len(t))
    for ax, col, name in [(axes[0], "share", "Share of our shots from play"), (axes[1], "pts_per_shot", "Points per shot")]:
        top = max(t[[f"{col}_before", f"{col}_last"]].max().max(), 0.01)
        for off, when, colour, label in [(-0.18, "before", "#bdbdbd", f"The {before} before"), (0.18, "last", INK, f"Last {last}")]:
            for i, r in t.iterrows():
                v, n = r[f"{col}_{when}"], r[f"shots_{when}"]
                low = col == "pts_per_shot" and n < LOW_N
                if n:
                    ax.barh(i + off, v, 0.32, color="white" if low else colour, edgecolor=GREY if low else colour, hatch="///" if low else None, lw=0.8)
                txt = (f"{pct(v)} ({n})" if col == "share" else f"{v:.2f} ({r[f'points_{when}']} pts from {n})") if n else ("0" if col == "share" else "no shots")
                ax.text((v if n else 0) + top * 0.015, i + off, txt, va="center", fontsize=8, color=GREY if low else INK)
            ax.barh(0, 0, color=colour, label=label)
        ax.set_xlim(0, top * 1.4); ax.set_xticks([])
        ax.set_title(name, fontsize=11, loc="left")
        ax.tick_params(length=0)
        ax.spines[["top", "right", "bottom"]].set_visible(False)
    axes[0].set_yticks(y, [f"{r.band}, {r.side}" for r in t.itertuples()], fontsize=9.5)
    axes[0].invert_yaxis()
    axes[0].legend(loc="lower right", fontsize=9, frameon=False)
    fig.text(0.06, 0.03, f"Distance from the centre of their goal; centre = within {stats.CENTRAL_DEG}° of straight in front, wide = either side of that. 40 m = the 2-point arc.\n"
             f"Striped = under {LOW_N} shots, too few to judge. Frees are left out: where they are given isn't our choice.", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.07, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


def notes_for(all_matches, module: str, *also: str) -> list[str]:
    """Per match: '' = all of it counts, else 'not tracked', '1st half only' or 'not confident'."""
    return [stats.part_note(set(m.halves), stats.flagged_halves(m.header.get("unreliable"), module, *also)) if m.is_tracked(module) else "not tracked"
            for m in all_matches]


def iso_date(text: str) -> str:
    try:
        return Date.fromisoformat(text).isoformat()
    except ValueError:
        raise argparse.ArgumentTypeError(f'"{text}" is not a date like 2027-03-01 (year-month-day)')


def main(argv=None):
    try:
        return run(argv)
    except PermissionError as err:
        print(stats.cant_write(err))
        return 1


def run(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", help="folder holding the *_match.zip exports (or one of them)")
    ap.add_argument("--out", help="output folder (default: <folder>/season-report)")
    ap.add_argument("--competition", help="only this competition, e.g. League")
    ap.add_argument("--from", dest="date_from", type=iso_date, help="first date, YYYY-MM-DD")
    ap.add_argument("--to", dest="date_to", type=iso_date, help="last date, YYYY-MM-DD")
    ap.add_argument("--include-unreliable", action="store_true", help='keep data marked "not confident" (left out by default)')
    args = ap.parse_args(argv)

    matches, events, problems = stats.load_folder(args.folder)
    matches, events = stats.filter_matches(matches, events, args.competition, args.date_from, args.date_to)
    for p in problems:
        print("WARNING:", p)
    if matches.empty:
        print("No matches found."); return 1
    if args.include_unreliable:
        matches["unreliable"] = [{} for _ in range(len(matches))]
        matches["header"] = [{**h, "unreliable": {}} for h in matches["header"]]
    all_events = events  # the result counts every score, flagged or not
    all_matches = ms.build_matches(matches, all_events)
    if not args.include_unreliable:
        events = stats.drop_unreliable(all_events)
        for m in all_matches:
            if flags := {f: h for f, h in (m.header.get("unreliable") or {}).items() if h}:
                print(f"Marked not confident, left out of the trends: {m.header.get('opposition')} {m.header.get('date')}, "
                      + ", ".join(f"{f.replace('_', ' ')} ({' + '.join(stats.HALF_NAME.get(int(x), str(x)) for x in h)})" for f, h in flags.items()))

    folder = Path(args.folder)
    out = Path(args.out or (folder.parent if folder.is_file() else folder) / "season-report")
    (out / "tables").mkdir(parents=True, exist_ok=True)
    title = "MSP " + (args.competition or "season")

    funnel = stats.attack_funnel(all_events, matches)
    shots = stats.shots_table(events, matches)
    rates = stats.zone_rates(shots)
    shots_xp = stats.add_expected_points(shots, rates)
    players = stats.player_finishing(shots_xp)
    ko = stats.kickout_table(events)
    ko_zones = stats.kickout_zones(ko)
    ko_contests = stats.kickout_contests(ko)

    opp_shots = stats.shots_table(events, matches, team="theirs")
    opp_rates = stats.zone_rates(opp_shots)
    # A half where attacks or turnovers is flagged is left out whole: half the turnovers would be missing.
    whole = stats.drop_flagged_halves(all_events, matches, "attacks", "turnovers")
    to_lost, to_won = (stats.turnover_how_by_match(whole, matches, side) for side in ["lost", "won"])
    to_notes = notes_for(all_matches, "turnovers", "attacks")
    starts, n_starts = ms.attack_start_table(all_matches)
    lengths, n_lengths = ms.kickouts_by_length(all_matches)
    choice, n_before, n_last = stats.shot_choice(shots, matches)
    total = len(matches)
    source = lambda module: from_matches(sum(n == "" or n.endswith("only") for n in notes_for(all_matches, module)), total)  # noqa: E731

    funnel_csv = funnel.astype({c: "Int64" for c in ["attacks", "shots", "scores", "turnovers"]})
    funnel_csv.loc[funnel["note"] == "not confident", ["attacks", "shots", "scores", "turnovers"]] = pd.NA  # blank, not 0
    for name, df in [("attack_funnel", funnel_csv), ("shot_zones", rates), ("shots", shots_xp), ("players_finishing", players),
                     ("kickout_zones", ko_zones), ("kickout_contests", ko_contests),
                     ("opp_shot_zones", opp_rates), ("opp_shots", opp_shots), ("turnovers_lost_how", to_lost), ("turnovers_won_how", to_won),
                     ("attack_starts", starts), ("kickouts_by_length", lengths), ("shot_choice", choice)]:
        stats.write_csv(df, out / "tables" / f"{name}.csv")

    with PdfPages(out / "season_report.pdf") as pdf:
        page_funnel(pdf, funnel, title)
        page_shots(pdf, rates, shots, title)
        if len(choice):
            page_shot_choice(pdf, choice, n_before, n_last, title)
        page_players(pdf, players, int(shots["player_id"].isna().sum()), title)
        if n_starts:
            page_attack_starts(pdf, starts, from_matches(n_starts, total), title)
        page_kickouts(pdf, ko_zones, ko_contests, [source("kickouts_ours"), source("kickouts_theirs")], title)
        if n_lengths:
            page_kickout_lengths(pdf, lengths, from_matches(n_lengths, total), title)
        if len(opp_shots):
            page_opp_shots(pdf, opp_rates, opp_shots, source("opp_shots"), title)
        if (to_lost[list(stats.LOST_HOW.values())].sum().sum() + to_won[list(stats.WON_HOW.values())].sum().sum()):
            page_turnovers(pdf, to_lost, to_won, to_notes, title)

    print(f"{total} match{'es' if total != 1 else ''}, {int(funnel.attacks.sum())} attacks, {len(shots)} shots, {len(ko)} kickouts")
    print(f"Season attack conversion {pct(funnel.scores.sum() / max(funnel.attacks.sum(), 1))}")
    print(f"Report: {out / 'season_report.pdf'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
