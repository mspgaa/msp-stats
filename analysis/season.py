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
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.patches import Rectangle, Wedge
import numpy as np

import stats

GREEN, RED, GREY, INK = "#2e7d32", "#c62828", "#9e9e9e", "#212121"
LOW_N = 8  # cells with fewer than this are greyed out: too few to judge
plt.rcParams.update({"font.size": 9, "axes.edgecolor": "#757575", "axes.labelcolor": INK,
                     "xtick.color": INK, "ytick.color": INK, "font.family": "DejaVu Sans"})


def pct(v):
    return "–" if v is None or (isinstance(v, float) and math.isnan(v)) else f"{v * 100:.0f}%"


def green_cmap():
    return matplotlib.colors.LinearSegmentedColormap.from_list("g", ["#e0e0e0", "#a5d6a7", GREEN])


def red_cmap():
    return matplotlib.colors.LinearSegmentedColormap.from_list("r", ["#e0e0e0", "#ef9a9a", RED])


# ---------- page 1: attack funnel ----------

def page_funnel(pdf, funnel, title):
    fig, axes = plt.subplots(2, 1, figsize=(11.69, 8.27), height_ratios=[1.3, 1])
    fig.suptitle(f"{title}: attacks over the season", fontsize=14, x=0.06, ha="left")
    x = np.arange(len(funnel))
    labels = [f"{d:%d %b}\n{o}" for d, o in zip(funnel["date"], funnel["opposition"])]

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
    fig.text(0.06, 0.015, "Totals in points (goal = 3). The green bar is the range the true rate is likely in: if bars overlap, the change may just be luck.", fontsize=8, color=GREY)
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


def page_opp_shots(pdf, rates, shots, title):
    fig, axes = plt.subplots(1, 2, figsize=(11.69, 8.27))
    n = shots["match_id"].nunique()
    fig.suptitle(f"{title}: where opponents score from ({n} match{'es' if n != 1 else ''} with their shots logged)", fontsize=14, x=0.06, ha="left")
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


def page_turnovers(pdf, lost, won, tracked, title):
    """Stacked bars per match. tracked = per match, were all turnovers logged (not just attacks that ended in one)?"""
    fig, axes = plt.subplots(2, 1, figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: how turnovers happened", fontsize=14, x=0.06, ha="left")
    x = np.arange(len(lost))
    labels = [f"{d:%d %b}\n{o}{'' if t else ' *'}" for d, o, t in zip(lost["date"], lost["opposition"], tracked)]
    for ax, df, name in [(axes[0], lost, "Ball lost"), (axes[1], won, "Ball won back")]:
        kinds = [c for c in df.columns if c not in ("match_id", "date", "opposition")]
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
             "* turnovers weren't tracked that day, so only attacks that ended in one are counted.", fontsize=8, color=GREY)
    fig.tight_layout(rect=(0, 0.06, 1, 0.95))
    pdf.savefig(fig); plt.close(fig)


def page_players(pdf, players, title):
    fig, ax = plt.subplots(figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: finishing against expected", fontsize=14, x=0.06, ha="left")
    ax.axis("off")
    cols = ["Player", "Shots", "Scores", "Score %", "Points", "Expected", "+/− expected"]
    body = [[r["name"] or r["player_id"], r.shots, r.scores, pct(r.score_pct), r.points, f"{r.xp:.1f}", f"{r.pts_above_xp:+.1f}"]
            for _, r in players.head(20).iterrows()]
    if body:
        t = ax.table(cellText=body, colLabels=cols, loc="upper center", cellLoc="center", colLoc="center")
        t.auto_set_font_size(False); t.set_fontsize(9); t.scale(1, 1.4)
        for (i, j), c in t.get_celld().items():
            c.set_edgecolor("#e0e0e0")
            if i == 0: c.set_facecolor("#eeeeee"); c.set_text_props(weight="bold")
            elif j == 6:
                v = players.iloc[i - 1]["pts_above_xp"]
                c.set_text_props(color=GREEN if v > 0.5 else RED if v < -0.5 else INK, weight="bold")
    fig.text(0.06, 0.06,
             "Expected = the points an average MSP shooter would get from the same shots (same zones, play or free).\n"
             "+/− expected above 0 = finishing better than the team's normal from those spots. Under ~15 shots, treat it as a hint, not a verdict.",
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


def page_kickouts(pdf, zones, contests, title):
    fig = plt.figure(figsize=(11.69, 8.27))
    fig.suptitle(f"{title}: kickouts", fontsize=14, x=0.06, ha="left")
    gs = fig.add_gridspec(2, 2, height_ratios=[3, 1])
    draw_ko_grid(fig.add_subplot(gs[0, 0]), zones, "ours", "Our kickouts")
    draw_ko_grid(fig.add_subplot(gs[0, 1]), zones, "theirs", "Their kickouts")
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

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", help="folder holding the *_match.zip exports")
    ap.add_argument("--out", help="output folder (default: <folder>/season-report)")
    ap.add_argument("--competition", help="only this competition, e.g. League")
    ap.add_argument("--from", dest="date_from", help="first date, YYYY-MM-DD")
    ap.add_argument("--to", dest="date_to", help="last date, YYYY-MM-DD")
    ap.add_argument("--include-unreliable", action="store_true", help='keep data marked "not confident" (left out by default)')
    args = ap.parse_args(argv)

    matches, events, problems = stats.load_folder(args.folder, include_unreliable=args.include_unreliable)
    matches, events = stats.filter_matches(matches, events, args.competition, args.date_from, args.date_to)
    for p in problems:
        print("WARNING:", p)
    if matches.empty:
        print("No matches found."); return 1

    out = Path(args.out or Path(args.folder) / "season-report")
    (out / "tables").mkdir(parents=True, exist_ok=True)
    title = "MSP " + (args.competition or "season")

    funnel = stats.attack_funnel(events, matches)
    shots = stats.shots_table(events, matches)
    rates = stats.zone_rates(shots)
    shots_xp = stats.add_expected_points(shots, rates)
    players = stats.player_finishing(shots_xp)
    ko = stats.kickout_table(events)
    ko_zones = stats.kickout_zones(ko)
    ko_contests = stats.kickout_contests(ko)

    opp_shots = stats.shots_table(events, matches, team="theirs")
    opp_rates = stats.zone_rates(opp_shots)
    to_lost, to_won = (stats.turnover_how_by_match(events, matches, side) for side in ["lost", "won"])
    to_tracked = [bool(t.get("turnovers")) for t in matches["tracked"]]

    for name, df in [("attack_funnel", funnel), ("shot_zones", rates), ("shots", shots_xp), ("players_finishing", players),
                     ("kickout_zones", ko_zones), ("kickout_contests", ko_contests),
                     ("opp_shot_zones", opp_rates), ("opp_shots", opp_shots), ("turnovers_lost_how", to_lost), ("turnovers_won_how", to_won)]:
        df.to_csv(out / "tables" / f"{name}.csv", index=False)

    with PdfPages(out / "season_report.pdf") as pdf:
        page_funnel(pdf, funnel, title)
        page_shots(pdf, rates, shots, title)
        page_players(pdf, players, title)
        page_kickouts(pdf, ko_zones, ko_contests, title)
        if len(opp_shots):
            page_opp_shots(pdf, opp_rates, opp_shots, title)
        if (to_lost[list(stats.LOST_HOW.values())].sum().sum() + to_won[list(stats.WON_HOW.values())].sum().sum()):
            page_turnovers(pdf, to_lost, to_won, to_tracked, title)

    print(f"{len(matches)} matches, {int(funnel.attacks.sum())} attacks, {len(shots)} shots, {len(ko)} kickouts")
    print(f"Season attack conversion {pct(funnel.scores.sum() / max(funnel.attacks.sum(), 1))}")
    print(f"Report: {out / 'season_report.pdf'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
