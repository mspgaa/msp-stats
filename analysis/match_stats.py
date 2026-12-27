"""Numbers for ONE match, from the app's export. Pure functions, no drawing.

Everything takes a `Match` (header + events) and returns plain dicts or
DataFrames, so each piece can be tested on a few hand-made rows.

Time: the CSV stores time into each half (match_time_s). `Match.events["t"]`
adds the real length of earlier halves (from the header), so t is seconds
since the throw-in, and the minute shown is t // 60 like the app.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import pandas as pd

import stats

SCORE_VALUES = stats.SCORE_VALUES
SHOT_OUTCOMES = stats.SHOT_OUTCOMES
SCORE_OUTCOMES = stats.SCORE_OUTCOMES
MISS_OUTCOMES = ["wide", "short", "blocked"]
ATTACK_OUTCOMES = ["goal", "two_point", "point", "wide", "short", "blocked", "turnover"]
HALF_LABEL = {1: "1st half", 2: "2nd half", 3: "ET 1st", 4: "ET 2nd"}
HALF_SHORT = {1: "1st", 2: "2nd", 3: "ET1", 4: "ET2"}
SEGMENT_MIN = 10  # match split into 10-minute blocks per half: 0-10, 10-20, 20-30, 30+


def normal_half_s(half: int, header: dict | None = None) -> float:
    """Half length before added time: picked per match in the app, 35 min in older files."""
    return (((header or {}).get("half_length_min") or 35) if half <= 2 else 10) * 60


@dataclass
class Match:
    header: dict
    events: pd.DataFrame  # active (not deleted) rows, in the order logged, with t (s since throw-in)
    half_len_s: dict = field(default_factory=dict)  # real length of each half played

    @property
    def tracked(self) -> dict:
        return self.header.get("tracked") or {}

    def is_tracked(self, module: str) -> bool:
        return stats.is_tracked(self.tracked, module)

    @property
    def halves(self) -> list[int]:
        return sorted(self.half_len_s) or [1, 2]

    @property
    def length_s(self) -> float:
        return sum(self.half_len_s[h] for h in self.halves)

    def half_start_s(self, half: int) -> float:
        return sum(self.half_len_s[h] for h in self.halves if h < half)

    @property
    def pitch(self) -> tuple[float, float]:
        p = self.header.get("pitch_m") or {}
        return p.get("lengthM", 140), p.get("widthM", 85)


def make_match(header: dict, events: pd.DataFrame) -> Match:
    """Build a Match from a header dict and that match's (non-deleted) event rows."""
    ev = events.copy()
    for col, default in [("unreliable", 0), ("men_us", 15), ("men_them", 15), ("edited", 0), ("from_free", 0),
                         ("no_player", 0)]:
        if col not in ev:
            ev[col] = default
    ev["half"] = ev["half"].astype(int)
    for col in ["x", "y", "player", "player_off", "delta", "match_time_s", "from_free", "men_us", "men_them"]:
        if col in ev:
            ev[col] = pd.to_numeric(ev[col], errors="coerce")
    played = {int(k): v / 1000 for k, v in (header.get("half_lengths_played_ms") or {}).items() if v}
    halves = sorted(set(ev["half"]) | {1, 2})
    half_len = {}
    for h in halves:
        last = ev.loc[ev["half"] == h, "match_time_s"].max()
        last = 0 if pd.isna(last) else float(last)
        # the recorded length, else the normal length, never shorter than the last event
        half_len[h] = max(played.get(h, normal_half_s(h, header)), last)
    starts, acc = {}, 0.0
    for h in halves:
        starts[h] = acc
        acc += half_len[h]
    ev["t"] = ev["half"].map(starts) + ev["match_time_s"].astype(float)
    ev["minute"] = (ev["match_time_s"] // 60).astype(int)
    # Match order is half, then the order tapped (like the app): the clock can be moved back mid-half.
    sort_cols = ["half", "seq"] if "seq" in ev else ["t"]
    ev = ev.sort_values(sort_cols, kind="stable").reset_index(drop=True)
    ev["points"] = 0
    att = ev["event_type"] == "attack"
    ev.loc[att, "points"] = ev.loc[att, "outcome"].map(SCORE_VALUES).fillna(0).astype(int)
    opp = stats.is_opp_score(ev)
    ev.loc[opp, "points"] = stats.opp_points(ev)[opp]
    ev["segment"] = [segment_label(h, s) for h, s in zip(ev["half"], ev["match_time_s"])]
    return Match(header=header, events=ev, half_len_s=half_len)


def build_matches(matches: pd.DataFrame, events: pd.DataFrame) -> list[Match]:
    return [make_match(m.header, events[events["match_id"] == m.match_id]) for m in matches.itertuples()]


def matches_from_folder(path) -> tuple[list[Match], list[str]]:
    """Every match in a folder (or a single .zip), oldest first."""
    matches, events, problems = stats.load_folder(path)
    return build_matches(matches, events), problems


def without_flagged(m: Match, *flags: str) -> Match:
    """The match without the halves where any of these stats is marked "not confident"."""
    skip = stats.flagged_halves(m.header.get("unreliable"), *flags)
    return Match(m.header, m.events[~m.events["half"].isin(skip)], m.half_len_s) if skip else m


def segment_label(half: int, time_s: float) -> str:
    n = 35 // SEGMENT_MIN if half <= 2 else 1
    k = min(int(time_s // (SEGMENT_MIN * 60)), n)
    if half > 2:
        return f"{HALF_SHORT[half]}"
    return f"{HALF_SHORT[half]} {k * SEGMENT_MIN}-{(k + 1) * SEGMENT_MIN}'" if k < n else f"{HALF_SHORT[half]} {n * SEGMENT_MIN}'+"


def ratio(k, n):
    return k / n if n else math.nan


def fmt_score(goals: int, points: int) -> str:
    """GAA style '1-08 (11)'. 2-pointers count as 2 in the points column, like the app."""
    return f"{goals}-{points:02d} ({goals * 3 + points})"


# ---------- score ----------

def our_scores(m: Match) -> pd.DataFrame:
    e = m.events
    return e[(e["event_type"] == "attack") & e["outcome"].isin(SCORE_OUTCOMES)]


def their_scores(m: Match) -> pd.DataFrame:
    e = m.events
    return e[stats.is_opp_score(e)]


def tally(rows: pd.DataFrame, delta: bool = False) -> dict:
    sign = rows["delta"].fillna(1) if delta else pd.Series(1, index=rows.index)
    goals = int(((rows["outcome"] == "goal") * sign).sum())
    points = int((rows["outcome"].map({"point": 1, "two_point": 2}).fillna(0) * sign).sum())
    goals, points = max(goals, 0), max(points, 0)
    return {"goals": goals, "points": points, "total": goals * 3 + points, "text": fmt_score(goals, points)}


def score_summary(m: Match) -> dict:
    us, them = our_scores(m), their_scores(m)
    out = {"us": tally(us), "them": tally(them, delta=True), "halves": []}
    for h in m.halves:
        out["halves"].append({"half": h, "us": tally(us[us["half"] == h]), "them": tally(them[them["half"] == h], delta=True)})
    diff = out["us"]["total"] - out["them"]["total"]
    out["result"] = "Won" if diff > 0 else "Lost" if diff < 0 else "Drew"
    out["margin"] = abs(diff)
    play = us[us["from_free"].fillna(0).astype(int) == 0]
    free = us[us["from_free"].fillna(0).astype(int) == 1]
    out["us_play"], out["us_free"] = tally(play), tally(free)
    return out


# ---------- attacks ----------

def attack_numbers(rows: pd.DataFrame) -> dict:
    """Attack funnel for any set of event rows (a half, a segment, men-up spells...)."""
    a = rows[rows["event_type"] == "attack"]
    n = len(a)
    shots = int(a["outcome"].isin(SHOT_OUTCOMES).sum())
    scores = int(a["outcome"].isin(SCORE_OUTCOMES).sum())
    points = int(a["points"].sum())
    counts = {o: int((a["outcome"] == o).sum()) for o in ATTACK_OUTCOMES}
    return {"attacks": n, "shots": shots, "scores": scores, "points": points, "turnovers": counts["turnover"],
            "no_shot": n - shots, "conversion": ratio(scores, n), "shot_accuracy": ratio(scores, shots),
            "pts_per_attack": ratio(points, n), "shot_rate": ratio(shots, n), **{f"n_{o}": c for o, c in counts.items()}}


def attacks_by(m: Match, key: str) -> pd.DataFrame:
    """Attack funnel per half or per segment (key = 'half' or 'segment'), plus their points in the same spell."""
    rows = []
    order = list(dict.fromkeys(m.events.sort_values("t")[key]))
    if key == "half":
        order = m.halves
    for k in order:
        r = m.events[m.events[key] == k]
        their = int(r.loc[stats.is_opp_score(r), "points"].sum())
        label = HALF_LABEL.get(k, k) if key == "half" else k
        rows.append({"label": label, **attack_numbers(r), "their_points": their})
    return pd.DataFrame(rows)


def men_state(row) -> str:
    d = int(row.men_us) - int(row.men_them)
    return "Level numbers" if d == 0 else ("We had more" if d > 0 else "We had fewer")


def card_spells(m: Match) -> list[dict]:
    """When either team was down men: [{team, start, end, card, player}] in match seconds."""
    e = m.events[m.events["event_type"] == "card"]
    bin_s = (m.header.get("sin_bin_min") or 10) * 60
    out = []
    for r in e.itertuples():
        if r.outcome == "yellow":
            continue
        end = m.length_s if r.outcome == "red" else min(r.t + bin_s, m.length_s)
        out.append({"team": r.team, "start": r.t, "end": end, "card": r.outcome, "player": r.player, "name": r.player_name})
    return out


def numbers_table(m: Match) -> pd.DataFrame:
    """Minutes, attacks and points for/against by numbers on the pitch (from the app's men_us / men_them)."""
    e = m.events.copy()
    e["state"] = [men_state(r) for r in e.itertuples()]
    # time in each state, from the card spells
    spells = card_spells(m)
    edges = sorted({0.0, m.length_s, *[s["start"] for s in spells], *[s["end"] for s in spells]})
    mins = {"Level numbers": 0.0, "We had more": 0.0, "We had fewer": 0.0}
    for a, b in zip(edges, edges[1:]):
        mid = (a + b) / 2
        us = sum(1 for s in spells if s["team"] == "ours" and s["start"] <= mid < s["end"])
        them = sum(1 for s in spells if s["team"] == "theirs" and s["start"] <= mid < s["end"])
        st = "Level numbers" if us == them else ("We had more" if us < them else "We had fewer")
        mins[st] += (b - a) / 60
    rows = []
    for st in ["Level numbers", "We had more", "We had fewer"]:
        r = e[e["state"] == st]
        if mins[st] < 0.5 and r.empty:
            continue
        a = attack_numbers(r)
        their = int(r.loc[stats.is_opp_score(r), "points"].sum())
        rows.append({"state": st, "minutes": round(mins[st], 1), "attacks": a["attacks"], "our_points": a["points"],
                     "their_points": their, "diff_per_10": ratio((a["points"] - their) * 10, mins[st])})
    return pd.DataFrame(rows)


# ---------- shots ----------

def shots(m: Match) -> pd.DataFrame:
    e = m.events
    return _add_shot_details(m, e[(e["event_type"] == "attack") & e["outcome"].isin(SHOT_OUTCOMES)].copy())


def opp_shots(m: Match) -> pd.DataFrame:
    """Their logged shots, turned round so the goal they shot at (ours) is at the top, like our own shots."""
    e = m.events
    s = e[e["event_type"] == "opp_shot"].copy()
    L, W = m.pitch
    s["x"], s["y"] = W - s["x"], L - s["y"]
    return _add_shot_details(m, s)


def _add_shot_details(m: Match, s: pd.DataFrame) -> pd.DataFrame:
    L, W = m.pitch
    arc = m.header.get("two_point_arc_m") or 40
    s["scored"] = s["outcome"].isin(SCORE_OUTCOMES)
    s["source"] = s["from_free"].fillna(0).astype(int).map({0: "play", 1: "free"})
    has = s["x"].notna() & s["y"].notna()
    s["distance"] = math.nan
    if has.any():
        s.loc[has, "distance"] = ((s.loc[has, "x"] - W / 2) ** 2 + (L - s.loc[has, "y"]) ** 2) ** 0.5
    s["beyond_arc"] = s["distance"] >= arc
    s["band"] = None
    s["side"] = None
    for i in s.index[has]:
        s.at[i, "band"], s.at[i, "side"] = stats.shot_zone(s.at[i, "x"], s.at[i, "y"], L, W)
    return s


def shooting_table(sh: pd.DataFrame) -> pd.DataFrame:
    """Play / free x inside / beyond the arc: shots, scores, points, points per shot, and how misses went."""
    rows = []
    groups = [("From play", sh["source"] == "play"), ("From frees", sh["source"] == "free"),
              ("Inside the arc", ~sh["beyond_arc"] & sh["distance"].notna()), ("Beyond the arc (2-pt)", sh["beyond_arc"]),
              ("All shots", pd.Series(True, index=sh.index))]
    for label, mask in groups:
        g = sh[mask]
        rows.append({"label": label, "shots": len(g), "scores": int(g["scored"].sum()), "points": int(g["points"].sum()),
                     "accuracy": ratio(int(g["scored"].sum()), len(g)), "pts_per_shot": ratio(int(g["points"].sum()), len(g)),
                     **{o: int((g["outcome"] == o).sum()) for o in MISS_OUTCOMES}})
    return pd.DataFrame(rows)


def zone_table(sh: pd.DataFrame) -> pd.DataFrame:
    """Distance band x play/free (side left out: too few shots in one match)."""
    rows = []
    for lo, hi, band in stats.DIST_BANDS:
        for src in ["play", "free"]:
            g = sh[(sh["band"] == band) & (sh["source"] == src)]
            if len(g):
                rows.append({"band": band, "source": src, "shots": len(g), "scores": int(g["scored"].sum()),
                             "points": int(g["points"].sum()), "accuracy": ratio(int(g["scored"].sum()), len(g))})
    return pd.DataFrame(rows)


def expected_points(sh: pd.DataFrame, rates: pd.DataFrame | None) -> pd.DataFrame:
    """Add xp (points an average MSP shot from that zone/source gets) using season zone rates."""
    sh = sh.copy()
    if rates is None or rates.empty:
        sh["xp"] = math.nan
        return sh
    key = ["source", "band", "side"]
    merged = sh.merge(rates[key + ["xp_per_shot"]], on=key, how="left")
    sh["xp"] = merged["xp_per_shot"].values
    return sh


# ---------- kickouts ----------

def kickouts(m: Match) -> pd.DataFrame:
    e = m.events
    k = e[e["event_type"] == "kickout"].copy()
    k["kept"] = k["outcome"].str.startswith("won")
    k["we_won"] = (k["kept"] & (k["team"] == "ours")) | (~k["kept"] & (k["team"] == "theirs"))
    k["contest"] = k["outcome"].str.split("_").str[1]
    return k


def kickout_summary(k: pd.DataFrame, team: str) -> dict:
    t = k[k["team"] == team]
    n = len(t)
    out = {"total": n, "kept": int(t["kept"].sum()), "kept_pct": ratio(int(t["kept"].sum()), n),
           "we_won": int(t["we_won"].sum()), "we_won_pct": ratio(int(t["we_won"].sum()), n),
           "clean": int((t["contest"] == "clean").sum()), "break": int((t["contest"] == "break").sum()),
           "out": int((t["contest"] == "out").sum())}
    # contested ball: of the breaks, how many did WE get
    br = t[t["contest"] == "break"]
    out["breaks_we_won"] = int(br["we_won"].sum())
    out["by_depth"] = {}
    for d in ["short", "mid", "long"]:
        z = t[t["ko_zone_depth"] == d]
        out["by_depth"][d] = {"n": len(z), "kept": int(z["kept"].sum()), "kept_pct": ratio(int(z["kept"].sum()), len(z))}
    out["zones"] = {}
    for d in ["short", "mid", "long"]:
        for w in ["left", "centre", "right"]:
            z = t[(t["ko_zone_depth"] == d) & (t["ko_zone_width"] == w)]
            out["zones"][(d, w)] = {"n": len(z), "we_won": int(z["we_won"].sum())}
    return out


def kickout_chains(m: Match) -> pd.DataFrame:
    """What came of each kickout: the events up to the next kickout (or end of half).

    A kickout follows every score and wide, so the play between two kickouts
    is (roughly) one passage that started from the first one. This is an
    estimate: a turnover in midfield also changes who has the ball, so
    "points after" counts every score in that passage.
    Empty unless both teams' kickouts were tracked: with one side missing, a
    passage would run on through the kickouts nobody logged.
    """
    if not (m.is_tracked("kickouts_ours") and m.is_tracked("kickouts_theirs")):
        return pd.DataFrame(columns=["t", "half", "team", "outcome", "we_won", "depth", "our_points_after", "their_points_after", "we_scored_next"])
    e = m.events
    rows = []
    kos = e[e["event_type"] == "kickout"]
    for i, r in kos.iterrows():
        nxt = e[(e.index > i) & (e["half"] == r.half)]
        stop = nxt[nxt["event_type"] == "kickout"]
        passage = nxt if stop.empty else nxt.loc[: stop.index[0] - 1]
        us = int(passage.loc[passage["event_type"] == "attack", "points"].sum())
        them = int(passage.loc[stats.is_opp_score(passage) & (passage["delta"].fillna(1) > 0), "points"].sum())
        we_won = (r.outcome.startswith("won") and r.team == "ours") or (not r.outcome.startswith("won") and r.team == "theirs")
        rows.append({"t": r.t, "half": r.half, "team": r.team, "outcome": r.outcome, "we_won": we_won,
                     "depth": r.ko_zone_depth, "our_points_after": us, "their_points_after": them,
                     "we_scored_next": us > 0 and (them == 0 or _first_score_is_ours(passage))})
    return pd.DataFrame(rows)


def _first_score_is_ours(p: pd.DataFrame) -> bool:
    sc = p[((p["event_type"] == "attack") & (p["points"] > 0)) | (stats.is_opp_score(p) & (p["delta"].fillna(1) > 0))]
    return not sc.empty and sc.iloc[0]["event_type"] == "attack"


def kickout_chain_summary(ch: pd.DataFrame) -> pd.DataFrame:
    """Points scored by each side in the passage after each kind of kickout."""
    rows = []
    if ch.empty:
        return pd.DataFrame(columns=["label", "kickouts", "our_points", "their_points", "net_per_ko"])
    for team, tl in [("ours", "Our kickout"), ("theirs", "Their kickout")]:
        for won, wl in [(True, "we won it"), (False, "they won it")]:
            g = ch[(ch["team"] == team) & (ch["we_won"] == won)]
            if g.empty:
                continue
            rows.append({"label": f"{tl}, {wl}", "kickouts": len(g), "our_points": int(g["our_points_after"].sum()),
                         "their_points": int(g["their_points_after"].sum()),
                         "net_per_ko": ratio(int(g["our_points_after"].sum()) - int(g["their_points_after"].sum()), len(g))})
    return pd.DataFrame(rows)


def kickouts_by_length(all_matches: list[Match]) -> tuple[pd.DataFrame, int]:
    """Kickouts of each length over the season, with the points that followed (see kickout_chains).

    Only matches where both sides' kickouts were tracked, without the halves
    flagged for either. The points are the real scores, flagged or not.
    Returns (table, how many matches it is from). depth "none" = no spot logged.
    """
    parts = [c for c in (kickout_chains(without_flagged(m, "kickouts_ours", "kickouts_theirs")) for m in all_matches) if len(c)]
    ch = pd.concat(parts, ignore_index=True) if parts else kickout_chains(Match({"tracked": {"kickouts_ours": False}}, pd.DataFrame()))
    rows = []
    for team in ["ours", "theirs"]:
        for depth in ["short", "mid", "long", "none"]:
            g = ch[(ch["team"] == team) & (ch["depth"].isna() if depth == "none" else ch["depth"] == depth)]
            if depth == "none" and g.empty:
                continue
            us, them = int(g["our_points_after"].sum()), int(g["their_points_after"].sum())
            rows.append({"team": team, "depth": depth, "kickouts": len(g), "we_won": int(g["we_won"].astype(int).sum()),
                         "our_points": us, "their_points": them, "net": us - them, "net_per_ko": ratio(us - them, len(g))})
    return pd.DataFrame(rows), len(parts)


# ---------- where our attacks start ----------

# Same ids, words and rules as src/stats/chains.js.
CHAIN_STARTS = {"ko_ours": "Our kickout kept", "ko_theirs": "Their kickout won", "turnover": "Turnover won",
                "throw_in": "Throw-in", "unknown": "Start not logged"}


def attack_starts(m: Match) -> pd.Series:
    """How we got the ball for each attack (one start id per attack row).

    Go through the match in order and remember the last time we won the ball;
    forget it when they get it. The next attack takes that start and uses it up.
    Nothing remembered = 'unknown', never a guess.
    """
    starts, pending, half = {}, None, None
    for r in m.events.itertuples():
        if r.half != half:
            half, pending = r.half, "throw_in"
        if r.event_type == "kickout":
            we_won = r.outcome.startswith("won") == (r.team == "ours")
            pending = ("ko_ours" if r.team == "ours" else "ko_theirs") if we_won else None
        elif r.event_type in ("turnover", "throw_in"):
            pending = r.event_type if r.outcome == "won" else None
        elif r.event_type == "opp_shot" or (r.event_type == "opp_score" and r.delta > 0):
            pending = None
        elif r.event_type == "attack":
            starts[r.Index] = pending or "unknown"
            pending = None
    return pd.Series(starts, dtype=object)


def attack_start_table(all_matches: list[Match]) -> tuple[pd.DataFrame, int]:
    """Per start over the season: attacks, how they ended, points. Returns (table, matches used).

    Needs both teams' kickouts and turnovers tracked. A half where any of those,
    attacks or shots is flagged is left out.
    """
    need = ["kickouts_ours", "kickouts_theirs", "turnovers"]
    parts = []
    for m in all_matches:
        if all(m.is_tracked(x) for x in need):
            m = without_flagged(m, *need, "attacks", "shots")
            a = m.events[m.events["event_type"] == "attack"].copy()
            if len(a):
                a["start"] = attack_starts(m)
                parts.append(a)
    att = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=["start", "outcome", "points"])
    rows = []
    for sid, label in CHAIN_STARTS.items():
        g = att[att["start"] == sid]
        n, sc, lost = len(g), int(g["outcome"].isin(SCORE_OUTCOMES).sum()), int((g["outcome"] == "turnover").sum())
        rows.append({"start": sid, "label": label, "attacks": n, "share": ratio(n, len(att)), "score": sc, "miss": n - sc - lost,
                     "turnover": lost, "conversion": ratio(sc, n), "points": int(g["points"].sum()), "pts_per_attack": ratio(int(g["points"].sum()), n)})
    return pd.DataFrame(rows), len(parts)


# ---------- flow: worm, runs, droughts ----------

def score_flow(m: Match) -> pd.DataFrame:
    """Every score in order with the running totals. Opposition corrections (−) are applied in place."""
    e = m.events
    s = e[((e["event_type"] == "attack") & (e["points"] > 0)) | stats.is_opp_score(e)].copy()
    s["team"] = s["event_type"].map({"attack": "us", "opp_score": "them", "opp_shot": "them"})
    s["us_pts"] = s["points"].where(s["team"] == "us", 0)
    s["them_pts"] = s["points"].where(s["team"] == "them", 0)
    s["us_total"] = s["us_pts"].cumsum()
    s["them_total"] = s["them_pts"].cumsum()
    return s[["t", "half", "minute", "team", "outcome", "points", "player", "player_name", "us_total", "them_total"]].reset_index(drop=True)


def _undo_corrections(flow: pd.DataFrame) -> pd.DataFrame:
    """Drop opposition +/- pairs (a + then its −), so a mistaken tap doesn't break a run."""
    keep = list(flow.index)
    for i in flow.index[flow["points"] < 0]:
        prev = [j for j in keep if j < i and flow.at[j, "team"] == "them" and flow.at[j, "points"] == -flow.at[i, "points"]]
        if prev:
            keep.remove(prev[-1])
        keep.remove(i)
    return flow.loc[keep]


def scoring_runs(m: Match, min_points: int = 3) -> pd.DataFrame:
    """Unanswered spells: consecutive scores by one side worth >= min_points."""
    f = _undo_corrections(score_flow(m))
    runs, cur = [], None
    for r in f.itertuples():
        if cur and cur["team"] == r.team:
            cur["points"] += r.points; cur["scores"] += 1; cur["end"] = r.t
        else:
            if cur:
                runs.append(cur)
            cur = {"team": r.team, "points": r.points, "scores": 1, "start": r.t, "end": r.t}
    if cur:
        runs.append(cur)
    out = pd.DataFrame([x for x in runs if x["points"] >= min_points])
    if out.empty:
        return pd.DataFrame(columns=["team", "points", "scores", "start", "end"])
    return out.sort_values(["points", "start"], ascending=[False, True]).reset_index(drop=True)


def droughts(m: Match, team: str = "us") -> list[dict]:
    """Longest spells without a score by `team` (throw-in and full time count as edges)."""
    f = _undo_corrections(score_flow(m))
    times = sorted([0.0, *f.loc[f["team"] == team, "t"].tolist(), m.length_s])
    gaps = [{"start": a, "end": b, "minutes": (b - a) / 60} for a, b in zip(times, times[1:])]
    return sorted(gaps, key=lambda g: -g["minutes"])


def clock_label(m: Match, t: float) -> str:
    """Match seconds -> "1st 12'"."""
    h = max([h for h in m.halves if m.half_start_s(h) <= t] or [1])
    return f"{HALF_SHORT[h]} {int((t - m.half_start_s(h)) // 60)}'"


# ---------- players ----------

def minutes_played(m: Match) -> dict:
    """playerId -> minutes on the pitch, from the team list, subs and cards (sin bin time is taken off)."""
    lineup = m.header.get("lineup") or []
    on_at = {p["playerId"]: 0.0 for p in lineup if p.get("role") == "start"}
    mins = {p["playerId"]: 0.0 for p in lineup}
    e = m.events
    end = m.length_s
    for r in e[e["event_type"].isin(["sub", "card"])].itertuples():
        if r.event_type == "sub":
            off = r.player_off_id
            if isinstance(off, str) and off in on_at:
                mins[off] = mins.get(off, 0) + r.t - on_at.pop(off)
            if isinstance(r.player_id, str):
                on_at[r.player_id] = r.t
        elif r.team == "ours" and isinstance(r.player_id, str):
            if r.outcome == "red" and r.player_id in on_at:
                mins[r.player_id] = mins.get(r.player_id, 0) + r.t - on_at.pop(r.player_id)
            elif r.outcome == "black":
                mins[r.player_id] = mins.get(r.player_id, 0) - min((m.header.get("sin_bin_min") or 10) * 60, end - r.t)
    for pid, t0 in on_at.items():
        mins[pid] = mins.get(pid, 0) + end - t0
    return {pid: round(max(s, 0) / 60) for pid, s in mins.items()}


def player_table(m: Match, sh: pd.DataFrame | None = None) -> pd.DataFrame:
    """One row per player who played or did anything: minutes, shooting, attack endings, turnovers, cards."""
    sh = shots(m) if sh is None else sh
    e = m.events
    lineup = {p["playerId"]: p for p in (m.header.get("lineup") or [])}
    mins = minutes_played(m)
    ids = [pid for pid, v in mins.items() if v > 0]
    ids += [pid for pid in e["player_id"].dropna().unique() if pid not in ids and isinstance(pid, str)]
    rows = []
    for pid in ids:
        p = lineup.get(pid, {})
        mine = e[e["player_id"] == pid]
        ours = mine[mine["team"] == "ours"]
        s = sh[sh["player_id"] == pid]
        att = ours[ours["event_type"] == "attack"]
        name = p.get("name") or (mine["player_name"].dropna().iloc[0] if mine["player_name"].notna().any() else pid)
        num = p.get("number") if p else (mine["player"].dropna().iloc[0] if mine["player"].notna().any() else None)
        sc = s[s["scored"]]
        row = {
            "player_id": pid, "number": num, "name": name, "started": p.get("role") == "start", "minutes": mins.get(pid, 0),
            "score": tally(sc)["text"].split(" ")[0] if len(sc) else "", "points": int(s["points"].sum()),
            "points_play": int(s.loc[s["source"] == "play", "points"].sum()), "points_free": int(s.loc[s["source"] == "free", "points"].sum()),
            "shots": len(s), "scores": int(s["scored"].sum()),
            "shots_play": int((s["source"] == "play").sum()), "scores_play": int(s.loc[s["source"] == "play", "scored"].sum()),
            "shots_free": int((s["source"] == "free").sum()), "scores_free": int(s.loc[s["source"] == "free", "scored"].sum()),
            "wides": int((s["outcome"] == "wide").sum()), "short": int((s["outcome"] == "short").sum()), "blocked": int((s["outcome"] == "blocked").sum()),
            "attack_endings": len(att), "attack_turnovers": int((att["outcome"] == "turnover").sum()),
            "to_won": int(((ours["event_type"] == "turnover") & (ours["outcome"] == "won")).sum()),
            "to_lost": int(((ours["event_type"] == "turnover") & (ours["outcome"] == "lost")).sum()),
            "cards": ", ".join(ours.loc[ours["event_type"] == "card", "outcome"].tolist()),
            "xp": float(s["xp"].sum()) if "xp" in s and s["xp"].notna().any() else math.nan,
        }
        row["accuracy"] = ratio(row["scores"], row["shots"])
        row["to_balance"] = row["to_won"] - row["to_lost"] - row["attack_turnovers"]
        rows.append(row)
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    df["pts_above_xp"] = df["points"] - df["xp"]
    # not tracked = blank, never 0
    blank = [] if m.is_tracked("turnovers") else ["to_won", "to_lost", "to_balance"]
    if not m.is_tracked("player_on_attacks"):
        blank += ["attack_turnovers", "to_balance"]
    for col in ["to_won", "to_lost", "to_balance", "attack_turnovers"]:
        df[col] = pd.array([pd.NA] * len(df) if col in blank else df[col], dtype="Int64")
    return df.sort_values(["started", "number"], ascending=[False, True], key=lambda c: c if c.name != "number" else c.fillna(999)).reset_index(drop=True)


# ---------- turnovers ----------

def turnover_summary(m: Match) -> dict:
    e = m.events
    in_attack = e[(e["event_type"] == "attack") & (e["outcome"] == "turnover")]
    won = e[(e["event_type"] == "turnover") & (e["outcome"] == "won")]
    lost = e[(e["event_type"] == "turnover") & (e["outcome"] == "lost")]
    out = {"tracked": m.is_tracked("turnovers"), "in_attack": len(in_attack), "won": len(won), "lost_elsewhere": len(lost),
           "halves": []}
    out["lost_total"] = out["in_attack"] + out["lost_elsewhere"]
    out["balance"] = out["won"] - out["lost_total"]
    for h in m.halves:
        out["halves"].append({"half": h, "in_attack": int((in_attack["half"] == h).sum()), "won": int((won["half"] == h).sum()),
                              "lost_elsewhere": int((lost["half"] == h).sum())})
    return out


def turnover_how(m: Match, side: str) -> pd.DataFrame:
    """How we lost (side='lost') or won ('won') the ball: count of each kind per half and in total."""
    t = stats.turnovers(m.events)
    t = t[t["side"] == side]
    kinds = [*(stats.LOST_HOW if side == "lost" else stats.WON_HOW).values(), stats.NOT_RECORDED]
    rows = []
    for k in kinds:
        g = t[t["how"] == k]
        rows.append({"how": k, "halves": [int((g["half"] == h).sum()) for h in m.halves], "total": len(g)})
    return pd.DataFrame(rows)


# ---------- data checks ----------

def data_checks(m: Match, n_deleted: int = 0) -> list[str]:
    e = m.events
    notes = []
    sh = e[(e["event_type"] == "attack") & e["outcome"].isin(SHOT_OUTCOMES)]
    if sh["player"].isna().any():
        notes.append(f"{int(sh['player'].isna().sum())} shot(s) have no player: left out of the player table.")
    if sh["x"].isna().any():
        notes.append(f"{int(sh['x'].isna().sum())} shot(s) have no spot: left off the shot map and zones.")
    ko = e[e["event_type"] == "kickout"]
    if ko["x"].isna().any():
        notes.append(f"{int(ko['x'].isna().sum())} kickout(s) have no spot: counted, but not in the zones.")
    opp = e[e["event_type"] == "opp_shot"]
    if opp["x"].isna().any():
        notes.append(f"{int(opp['x'].isna().sum())} opposition shot(s) have no spot: counted, but not on the map.")
    att = e[(e["event_type"] == "attack") & ~e["outcome"].isin(SHOT_OUTCOMES)]
    unknown = att["player"].isna() & (att["no_player"].fillna(0) == 0)  # "No single player" is an answer, not a gap
    if m.is_tracked("player_on_attacks") and unknown.any():
        notes.append(f"{int(unknown.sum())} attack turnover(s) have no player.")
    flags = m.header.get("unreliable") or {}
    for stat, halves in flags.items():
        if halves:
            notes.append(f"Marked NOT CONFIDENT: {stat.replace('_', ' ')} ({', '.join(HALF_LABEL.get(int(h), str(h)) for h in halves)}). "
                         "Shown here, left out of season trends.")
    for mod, label in [("kickouts_ours", "Our kickouts"), ("kickouts_theirs", "Their kickouts"), ("opp_shots", "Opposition shots"),
                       ("turnovers", "Turnovers")]:
        if not m.is_tracked(mod):
            notes.append(f"{label} were not tracked this match (blank means not tracked, not zero).")
    corr = int((e["event_type"].eq("opp_score") & (e["delta"].fillna(1) < 0)).sum())
    if corr:
        notes.append(f"{corr} opposition score correction(s) (− taps) applied.")
    if "edited" in e and int(e["edited"].fillna(0).sum()):
        notes.append(f"{int(e['edited'].fillna(0).sum())} event(s) were edited after logging.")
    return notes
