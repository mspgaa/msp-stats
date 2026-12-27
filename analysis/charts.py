"""Charts for the match report, drawn with matplotlib and returned as inline SVG text.

"Paper" look: white, black rules, square corners. Colour only where it means
something: green = score / we won it, red = miss / we lost it, and the shape
(filled vs hollow) says the same thing, so it works for colour-blind readers.
"""
from __future__ import annotations

import io
import math

import matplotlib
matplotlib.use("Agg")
import logging
import matplotlib.pyplot as plt
from matplotlib.patches import Arc, Rectangle

import match_stats as ms

INK, MUTED, LINE, FILL = "#141416", "#66666b", "#d6d6d2", "#f3f3f1"
GREEN, RED, ORANGE = "#2e7d32", "#c62828", "#ef6c00"
PITCH_LINE = "#9a9a96"
logging.getLogger("matplotlib.font_manager").setLevel(logging.ERROR)  # Helvetica/Arial may be missing; the browser picks the font

plt.rcParams.update({
    "font.family": ["Helvetica", "Arial", "DejaVu Sans"], "font.size": 9, "svg.fonttype": "none",
    "axes.edgecolor": INK, "axes.linewidth": 0.8, "axes.labelcolor": INK, "xtick.color": INK, "ytick.color": INK,
    "axes.spines.top": False, "axes.spines.right": False, "legend.frameon": False,
})


def to_svg(fig) -> str:
    buf = io.StringIO()
    fig.savefig(buf, format="svg", bbox_inches="tight", pad_inches=0.02, transparent=True)
    plt.close(fig)
    svg = buf.getvalue()
    return svg[svg.index("<svg"):]  # drop the XML prolog so it can sit inside HTML


# ---------- score worm + timeline strip ----------

def score_worm(m: ms.Match, us_name: str = "MSP", them_name: str = "Opp") -> str:
    flow = ms.score_flow(m)
    ko = ms.kickouts(m)
    fig, (ax, strip) = plt.subplots(2, 1, figsize=(7.4, 3.3), height_ratios=[4, 1], sharex=True)
    end = m.length_s / 60
    for team, colour, ls, label in [("us", INK, "-", us_name), ("them", MUTED, (0, (4, 2)), them_name)]:
        col = f"{team}_total"
        xs = [0, *(flow["t"] / 60).tolist(), end]
        ys = [0, *flow[col].tolist(), flow[col].iloc[-1] if len(flow) else 0]
        ax.step(xs, ys, where="post", color=colour, lw=1.8 if team == "us" else 1.4, ls=ls, label=label)
        goals = flow[(flow["team"] == team) & (flow["outcome"] == "goal")]
        ax.scatter(goals["t"] / 60, goals[col], s=28, facecolor="white", edgecolor=colour, lw=1.3, zorder=3)
    for h in m.halves[1:]:
        x = m.half_start_s(h) / 60
        ax.axvline(x, color=INK, lw=0.6); strip.axvline(x, color=INK, lw=0.6)
        ax.text(x + 0.4, ax.get_ylim()[1] * 0.02, ms.HALF_LABEL[h], fontsize=7, color=MUTED)
    for sp in ms.card_spells(m):
        ax.axvspan(sp["start"] / 60, sp["end"] / 60, color=FILL, zorder=0)
        ax.text((sp["start"] + sp["end"]) / 120, 0.5, ("We were down a man" if sp["team"] == "ours" else "They were down a man").replace(" a man", f" ({sp['card']})"),
                fontsize=6.5, color=MUTED, ha="center", va="bottom", transform=ax.get_xaxis_transform())
    ax.set_ylabel("Points (goal = 3)")
    ax.legend(loc="upper left", fontsize=8, handlelength=2.5)
    ax.set_ylim(bottom=0)
    # strip: kickouts as ticks. Top row = our kickouts, bottom row = theirs. Filled green = we won the ball.
    for team, yy in [("ours", 0.68), ("theirs", 0.25)]:
        t = ko[ko["team"] == team]
        w, lost = t[t["we_won"]], t[~t["we_won"]]
        strip.scatter(w["t"] / 60, [yy] * len(w), marker="o", s=16, color=GREEN, lw=0)
        strip.scatter(lost["t"] / 60, [yy] * len(lost), marker="o", s=16, facecolor="white", edgecolor=RED, lw=1)
    strip.set_ylim(0, 1); strip.set_yticks([0.68, 0.25], [f"{us_name} KO", f"{them_name} KO"], fontsize=7)
    for module, yy in [("kickouts_ours", 0.68), ("kickouts_theirs", 0.25)]:
        if not m.is_tracked(module):
            strip.text(end / 4, yy, "not tracked", fontsize=7, color=MUTED, ha="center", va="center")
    strip.tick_params(axis="y", length=0)
    strip.spines["left"].set_visible(False)
    strip.set_xlim(0, end)
    ticks = []
    for h in m.halves:
        s0 = m.half_start_s(h) / 60
        ticks += [(s0 + k, f"{k}'") for k in range(0, int(m.half_len_s[h] // 60) + 1, 10)]
    strip.set_xticks([t for t, _ in ticks], [lbl for _, lbl in ticks], fontsize=7)
    fig.tight_layout(h_pad=0.2)
    return to_svg(fig)


# ---------- points per 10-minute spell ----------

def spell_bars(seg) -> str:
    fig, ax = plt.subplots(figsize=(7.4, 2.0))
    x = range(len(seg))
    ax.bar(x, seg["points"], color=INK, width=0.6, label="Our points")
    ax.bar(x, -seg["their_points"], color="white", edgecolor=INK, hatch="////", lw=0.8, width=0.6, label="Their points")
    for i, r in seg.reset_index(drop=True).iterrows():
        d = r.points - r.their_points
        ax.text(i, max(r.points, 0) + 0.3, f"{d:+d}" if d else "0", ha="center", fontsize=7.5, color=INK, weight="bold")
    ax.axhline(0, color=INK, lw=0.8)
    ax.set_xticks(list(x), seg["label"], fontsize=7.5)
    lim = max(seg["points"].max(), seg["their_points"].max(), 1) + 1.5
    ax.set_ylim(-lim, lim)
    ax.set_yticks([])
    ax.spines["left"].set_visible(False); ax.spines["bottom"].set_visible(False)
    ax.tick_params(axis="x", length=0)
    ax.legend(loc="upper right", fontsize=7, ncol=2, bbox_to_anchor=(1, 1.18))
    fig.tight_layout()
    return to_svg(fig)


# ---------- pitch drawing ----------

def _pitch_lines(ax, L, W, y0, y1, goal_at_top=True, arc_m=40):
    """Draw Gaelic pitch markings between y0 and y1 (metres from OUR goal line). Their goal at y = L."""
    ax.add_patch(Rectangle((0, y0), W, y1 - y0, facecolor="white", edgecolor=PITCH_LINE, lw=0.8, zorder=0))
    for d in [13, 20, 45, 65]:
        for yy in ([L - d] if goal_at_top else []) + [d]:
            if y0 < yy < y1:
                ax.plot([0, W], [yy, yy], color=PITCH_LINE, lw=0.6, zorder=0)
    if y0 < L / 2 < y1:
        ax.plot([0, W], [L / 2, L / 2], color=PITCH_LINE, lw=0.8, zorder=0)
    if goal_at_top and y1 >= L - 1:
        ax.add_patch(Rectangle((W / 2 - 9.5, L - 13), 19, 13, fill=False, edgecolor=PITCH_LINE, lw=0.6))
        ax.add_patch(Rectangle((W / 2 - 7, L - 4.5), 14, 4.5, fill=False, edgecolor=PITCH_LINE, lw=0.6))
        ax.add_patch(Arc((W / 2, L), 2 * arc_m, 2 * arc_m, theta1=180, theta2=360, color=INK, lw=0.8, ls=(0, (3, 2)), zorder=1))
    ax.set_xlim(-1, W + 1); ax.set_ylim(y0, y1 + 1)
    ax.set_aspect("equal"); ax.axis("off")


def shot_map(sh, L: float = 140, W: float = 85, arc_m: float = 40, title: str = "") -> str:
    """Their half. Circle = from play, square = from a free. Green filled = score, red hollow = miss.
    Goal = big ringed green; 2-pointer = orange centre with green ring. Small number = shirt."""
    fig, ax = plt.subplots(figsize=(6.4, 4.4))
    _pitch_lines(ax, L, W, L - 52, L, arc_m=arc_m)
    s = sh.dropna(subset=["x", "y"])
    for src, marker in [("play", "o"), ("free", "s")]:
        g = s[s["source"] == src]
        miss = g[~g["scored"]]
        pt = g[g["outcome"] == "point"]
        two = g[g["outcome"] == "two_point"]
        goal = g[g["outcome"] == "goal"]
        ax.scatter(miss["x"], miss["y"], marker=marker, s=48, facecolor="white", edgecolor=RED, lw=1.3, zorder=3)
        ax.scatter(pt["x"], pt["y"], marker=marker, s=48, color=GREEN, lw=0, zorder=3)
        ax.scatter(two["x"], two["y"], marker=marker, s=64, facecolor=ORANGE, edgecolor=GREEN, lw=2, zorder=3)
        ax.scatter(goal["x"], goal["y"], marker=marker, s=120, facecolor=GREEN, edgecolor=INK, lw=1.4, zorder=3)
    for r in s.itertuples():
        if not math.isnan(r.player if r.player is not None else math.nan):
            ax.text(r.x + 1.6, r.y + 1.2, f"{int(r.player)}", fontsize=6.5, color=MUTED, zorder=4)
    if title:
        ax.set_title(title, fontsize=9, loc="left")
    fig.tight_layout()
    return to_svg(fig)


def kickout_map(k, team: str, L: float = 140, W: float = 85, title: str = "") -> str:
    """Kicker's view: kicking goal at the bottom. Green filled = we won the ball, red hollow = we lost it, x = out.
    Each zone shows won by us / total."""
    t = k[k["team"] == team].dropna(subset=["x", "y"]).copy()
    # turn into kicker's view: distance from kicking goal, across from kicker's left
    if team == "ours":
        t["d"], t["a"] = t["y"], t["x"]
    else:
        t["d"], t["a"] = L - t["y"], W - t["x"]
    fig, ax = plt.subplots(figsize=(3.0, 3.6))
    top = max(L / 2 + 25, (t["d"].max() + 5) if len(t) else 0)
    ax.add_patch(Rectangle((0, 0), W, top, facecolor="white", edgecolor=PITCH_LINE, lw=0.8))
    for d in [13, 20, 45, L / 2]:
        ax.plot([0, W], [d, d], color=PITCH_LINE, lw=0.8 if d in (45, L / 2) else 0.5, ls="-" if d in (45, L / 2) else ":")
    for x in [W / 3, 2 * W / 3]:
        ax.plot([x, x], [20, top], color=PITCH_LINE, lw=0.5, ls=":")
    won, lost = t[t["we_won"] & (t["contest"] != "out")], t[~t["we_won"] & (t["contest"] != "out")]
    out = t[t["contest"] == "out"]
    ax.scatter(won["a"], won["d"], s=22, color=GREEN, lw=0, zorder=3)
    ax.scatter(lost["a"], lost["d"], s=22, facecolor="white", edgecolor=RED, lw=1.2, zorder=3)
    ax.scatter(out["a"], out["d"], s=22, marker="x", color=INK, lw=1.2, zorder=3)
    # counts per zone
    bands = {"short": (20, 45), "mid": (45, L / 2), "long": (L / 2, top)}
    for (depth, width), _ in [((d, w), None) for d in bands for w in ["left", "centre", "right"]]:
        z = t[(t["ko_zone_depth"] == depth) & (t["ko_zone_width"] == width)]
        if len(z):
            lo, hi = bands[depth]
            xi = ["left", "centre", "right"].index(width)
            ax.text(W / 6 + xi * W / 3, hi - 2.5, f"{int(z['we_won'].sum())}/{len(z)}", ha="center", va="top", fontsize=7, color=INK, weight="bold")
    for depth, (lo, hi) in bands.items():
        ax.text(W + 1.5, (lo + hi) / 2, depth, rotation=90, va="center", fontsize=6.5, color=MUTED)
    ax.text(W / 2, -4, "kicking goal", ha="center", va="top", fontsize=6.5, color=MUTED)
    ax.set_xlim(-1, W + 5); ax.set_ylim(-8, top + 1); ax.set_aspect("equal"); ax.axis("off")
    if title:
        ax.set_title(title, fontsize=9, loc="left")
    fig.tight_layout()
    return to_svg(fig)


# ---------- this match against the others ----------

def season_strip(trend, this_id: str, metrics: list[tuple[str, str]]) -> str:
    """Small multiples: one dot per match (grey), this match black, dotted line = average of the others."""
    n = len(metrics)
    fig, axes = plt.subplots(1, n, figsize=(7.4, 1.5), sharey=False)
    axes = [axes] if n == 1 else axes
    x = list(range(len(trend)))
    for ax, (col, label) in zip(axes, metrics):
        v = trend[col]
        is_this = trend["match_id"] == this_id
        ax.plot(x, v, color=LINE, lw=1, zorder=1)
        ax.scatter([i for i, t in zip(x, is_this) if not t], v[~is_this], s=12, color="#a8a8a4", zorder=2)
        ax.scatter([i for i, t in zip(x, is_this) if t], v[is_this], s=34, color=INK, zorder=3)
        others = v[~is_this].mean()
        if not math.isnan(others):
            ax.axhline(others, color=MUTED, lw=0.8, ls=":")
        ax.set_title(label, fontsize=7.5, loc="left")
        ax.set_xticks([]); ax.spines["bottom"].set_color(LINE)
        ax.yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1, decimals=0))
        ax.tick_params(axis="y", labelsize=6.5, length=2)
        lo, hi = v.min(), v.max()
        pad = max((hi - lo) * 0.25, 0.03)
        ax.set_ylim(max(0, lo - pad), min(1, hi + pad))
    fig.tight_layout(w_pad=1.2)
    return to_svg(fig)
