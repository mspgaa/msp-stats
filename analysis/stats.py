"""Season numbers from the app's match exports. Pure functions, no plotting.

Every function takes plain pandas DataFrames, so each one can be tested on
a few hand-made rows (see test_stats.py).
"""
from __future__ import annotations

import io
import json
import math
import zipfile
from pathlib import Path

import pandas as pd

KNOWN_FORMAT_VERSIONS = {2, 3, 4}
SCORE_VALUES = {"point": 1, "two_point": 2, "goal": 3}
SHOT_OUTCOMES = {"point", "two_point", "goal", "wide", "short", "blocked"}
SCORE_OUTCOMES = set(SCORE_VALUES)

# Shot zones: distance bands (metres from the centre of their goal) x angle.
# 40 m = the 2-point arc. Angle is measured from straight out in front of goal.
DIST_BANDS = [(0, 20, "0-20m"), (20, 30, "20-30m"), (30, 40, "30-40m"), (40, 999, "40m+")]
CENTRAL_DEG = 25  # within +/- this angle = "centre"
SIDES = ["left", "centre", "right"]
SHRINK_K = 5  # zone rate is pulled toward the overall rate as if it had 5 average shots


# ---------- loading ----------

def _read_pair(files: dict[str, str]) -> tuple[list[dict], list[pd.DataFrame], list[str]]:
    headers, events, problems = [], [], []
    for name, text in files.items():
        try:
            if name.lower().endswith(".json"):
                headers.append(json.loads(text))
            elif name.lower().endswith(".csv"):
                events.append(pd.read_csv(io.StringIO(text), dtype={"match_id": str, "player_id": str}))
        except Exception as err:  # keep going; report at the end
            problems.append(f"{name}: {err}")
    return headers, events, problems


HEADER_FIELDS = ["date", "opposition", "competition", "venue", "data_format_version", "app_version", "camera_position",
                 "exported_at"]


def load_folder(folder: str | Path, include_unreliable: bool = True) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    """Read every *_match.zip and loose .csv/.json in a folder (or one file).

    Returns (matches, events, problems). matches has one row per match
    (newest export wins if a match was exported twice). Deleted events are
    dropped. Events from an unknown data_format_version are skipped.
    include_unreliable=False also drops rows the logger marked "not confident"
    (the season trends do this by default, as the spec says).
    """
    folder = Path(folder)
    paths = [folder] if folder.is_file() else sorted(folder.iterdir())
    files: dict[str, str] = {}
    for p in paths:
        if p.suffix.lower() == ".zip":
            with zipfile.ZipFile(p) as z:
                for n in z.namelist():
                    files[f"{p.name}/{n}"] = z.read(n).decode("utf-8")
        elif p.suffix.lower() in (".csv", ".json"):
            files[p.name] = p.read_text(encoding="utf-8")
    headers, event_frames, problems = _read_pair(files)

    by_id: dict[str, dict] = {}
    for h in headers:
        mid = str(h.get("match_id"))
        if mid not in by_id or str(h.get("exported_at", "")) > str(by_id[mid].get("exported_at", "")):
            by_id[mid] = h
    cols = ["match_id", *HEADER_FIELDS, "tracked", "unreliable", "lineup", "pitch_m", "half_lengths_played_ms", "sin_bin_min",
            "two_point_arc_m", "header"]
    matches = pd.DataFrame([
        {"match_id": mid, **{f: h.get(f) for f in HEADER_FIELDS},
         "tracked": h.get("tracked") or {}, "unreliable": h.get("unreliable") or {}, "lineup": h.get("lineup") or [],
         "pitch_m": h.get("pitch_m") or {"lengthM": 140, "widthM": 85},
         "half_lengths_played_ms": h.get("half_lengths_played_ms") or {},
         "sin_bin_min": h.get("sin_bin_min") or 10, "two_point_arc_m": h.get("two_point_arc_m") or 40, "header": h}
        for mid, h in by_id.items()
    ], columns=cols)
    if not matches.empty:
        matches["date"] = pd.to_datetime(matches["date"], errors="coerce")
        matches = matches.sort_values(["date", "match_id"]).reset_index(drop=True)

    events = pd.concat(event_frames, ignore_index=True) if event_frames else pd.DataFrame()
    if events.empty:
        return matches, events, problems
    bad = ~events["data_format_version"].isin(KNOWN_FORMAT_VERSIONS)
    for v in sorted(events.loc[bad, "data_format_version"].unique()):
        problems.append(f"Skipped events with unknown data_format_version {v} (script needs updating)")
    events = events[~bad]
    events = events.drop_duplicates(subset=["match_id", "event_id"], keep="last")
    events = events[events["deleted"].fillna(0).astype(int) == 0].copy()
    for col, default in [("unreliable", 0), ("men_us", 15), ("men_them", 15), ("edited", 0)]:
        if col not in events:  # older formats
            events[col] = default
    events["unreliable"] = events["unreliable"].fillna(0).astype(int)
    if not include_unreliable:
        events = events[events["unreliable"] == 0]
    no_header = set(events["match_id"]) - set(matches["match_id"])
    for mid in sorted(no_header):
        problems.append(f"Events for match {mid} have no header file (skipped)")
    events = events[events["match_id"].isin(matches["match_id"])]
    return matches, events.reset_index(drop=True), problems


def filter_matches(matches: pd.DataFrame, events: pd.DataFrame, competition=None, date_from=None, date_to=None):
    m = matches
    if competition:
        m = m[m["competition"].fillna("").str.lower() == competition.lower()]
    if date_from:
        m = m[m["date"] >= pd.Timestamp(date_from)]
    if date_to:
        m = m[m["date"] <= pd.Timestamp(date_to)]
    return m.reset_index(drop=True), events[events["match_id"].isin(m["match_id"])].reset_index(drop=True)


# ---------- helpers ----------

def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% interval for a proportion k/n (better than +/- for small n)."""
    if n == 0:
        return (math.nan, math.nan)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (max(0.0, c - h), min(1.0, c + h))


def shot_zone(x: float, y: float, length_m: float = 140, width_m: float = 85) -> tuple[str, str]:
    """(distance band, side) for a shot. y runs from our goal line (0) to theirs."""
    dx = x - width_m / 2
    dy = length_m - y
    dist = math.hypot(dx, dy)
    angle = math.degrees(math.atan2(abs(dx), max(dy, 1e-9)))
    band = next(lbl for lo, hi, lbl in DIST_BANDS if lo <= dist < hi)
    side = "centre" if angle <= CENTRAL_DEG else ("left" if dx < 0 else "right")
    return band, side


# ---------- 1. shots: zones + expected points ----------

def shots_table(events: pd.DataFrame, matches: pd.DataFrame) -> pd.DataFrame:
    """One row per shot with zone, points scored and source (play/free)."""
    s = events[(events["event_type"] == "attack") & events["outcome"].isin(SHOT_OUTCOMES)].copy()
    s = s.dropna(subset=["x", "y"])
    pitch = matches.set_index("match_id")["pitch_m"].to_dict()
    zones = [shot_zone(r.x, r.y, pitch[r.match_id]["lengthM"], pitch[r.match_id]["widthM"]) for r in s.itertuples()]
    s["band"] = [z[0] for z in zones]
    s["side"] = [z[1] for z in zones]
    s["points"] = s["outcome"].map(SCORE_VALUES).fillna(0).astype(int)
    s["scored"] = s["outcome"].isin(SCORE_OUTCOMES)
    s["source"] = s["from_free"].fillna(0).astype(int).map({0: "play", 1: "free"})
    return s


def zone_rates(shots: pd.DataFrame, k: float = SHRINK_K) -> pd.DataFrame:
    """Per source x zone: shots, scores, points per shot (raw and shrunk).

    Shrunk points per shot = (points + k * overall) / (shots + k), so a zone
    with 2 shots isn't treated as 0% or 100%.
    """
    rows = []
    for source, g in shots.groupby("source"):
        overall = g["points"].mean()
        for lo, hi, band in DIST_BANDS:
            for side in SIDES:
                z = g[(g["band"] == band) & (g["side"] == side)]
                n, sc, pts = len(z), int(z["scored"].sum()), int(z["points"].sum())
                lo95, hi95 = wilson(sc, n)
                rows.append({"source": source, "band": band, "side": side, "shots": n, "scores": sc,
                             "score_pct": sc / n if n else math.nan, "ci_low": lo95, "ci_high": hi95,
                             "points": pts, "pts_per_shot": pts / n if n else math.nan,
                             "xp_per_shot": (pts + k * overall) / (n + k)})
    return pd.DataFrame(rows)


def add_expected_points(shots: pd.DataFrame, rates: pd.DataFrame) -> pd.DataFrame:
    key = ["source", "band", "side"]
    return shots.merge(rates[key + ["xp_per_shot"]], on=key, how="left").rename(columns={"xp_per_shot": "xp"})


def player_finishing(shots_xp: pd.DataFrame, min_shots: int = 1) -> pd.DataFrame:
    """Per player: shots, scores, points, expected points, points above expected."""
    g = shots_xp.groupby("player_id", dropna=True)
    out = pd.DataFrame({
        "name": g["player_name"].agg(lambda v: v.dropna().iloc[-1] if v.notna().any() else ""),
        "shots": g.size(), "scores": g["scored"].sum().astype(int),
        "points": g["points"].sum().astype(int), "xp": g["xp"].sum().round(1),
    })
    out["score_pct"] = (out["scores"] / out["shots"]).round(3)
    out["pts_above_xp"] = (out["points"] - out["xp"]).round(1)
    out = out[out["shots"] >= min_shots]
    return out.sort_values("pts_above_xp", ascending=False).reset_index()


# ---------- 2. kickouts ----------

def kickout_table(events: pd.DataFrame) -> pd.DataFrame:
    k = events[events["event_type"] == "kickout"].copy()
    kicker_won = k["outcome"].str.startswith("won")
    k["we_won"] = (kicker_won & (k["team"] == "ours")) | (~kicker_won & (k["team"] == "theirs"))
    k["contest"] = k["outcome"].str.split("_").str[1]
    return k


def kickout_zones(ko: pd.DataFrame) -> pd.DataFrame:
    """Per kicking team x zone (kicker's view): kickouts, won by us, %."""
    rows = []
    for team in ["ours", "theirs"]:
        t = ko[ko["team"] == team]
        for depth in ["short", "mid", "long"]:
            for width in ["left", "centre", "right"]:
                z = t[(t["ko_zone_depth"] == depth) & (t["ko_zone_width"] == width)]
                n, w = len(z), int(z["we_won"].sum())
                lo, hi = wilson(w, n)
                rows.append({"team": team, "depth": depth, "width": width, "kickouts": n, "we_won": w,
                             "we_won_pct": w / n if n else math.nan, "ci_low": lo, "ci_high": hi})
    return pd.DataFrame(rows)


def kickout_contests(ko: pd.DataFrame) -> pd.DataFrame:
    """Clean / break / out split, with our win % in each."""
    g = ko.groupby(["team", "contest"])
    out = pd.DataFrame({"kickouts": g.size(), "we_won": g["we_won"].sum().astype(int)})
    out["we_won_pct"] = (out["we_won"] / out["kickouts"]).round(3)
    return out.reset_index()


# ---------- 3. attack funnel by match ----------

def attack_funnel(events: pd.DataFrame, matches: pd.DataFrame) -> pd.DataFrame:
    """One row per match: attacks -> shots -> scores, with rates and 95% intervals."""
    rows = []
    for m in matches.itertuples():
        a = events[(events["match_id"] == m.match_id) & (events["event_type"] == "attack")]
        n = len(a)
        shots = int(a["outcome"].isin(SHOT_OUTCOMES).sum())
        scores = int(a["outcome"].isin(SCORE_OUTCOMES).sum())
        tos = int((a["outcome"] == "turnover").sum())
        pts = int(a["outcome"].map(SCORE_VALUES).fillna(0).sum())
        opp = events[(events["match_id"] == m.match_id) & (events["event_type"] == "opp_score")]
        opp_pts = int((opp["outcome"].map(SCORE_VALUES).fillna(0) * opp["delta"].fillna(1)).sum())
        conv_lo, conv_hi = wilson(scores, n)
        rows.append({"match_id": m.match_id, "date": m.date, "opposition": m.opposition, "competition": m.competition,
                     "attacks": n, "shots": shots, "scores": scores, "turnovers": tos,
                     "our_total": pts, "their_total": opp_pts,
                     "conversion": scores / n if n else math.nan, "conv_low": conv_lo, "conv_high": conv_hi,
                     "shot_accuracy": scores / shots if shots else math.nan,
                     "turnover_rate": tos / n if n else math.nan,
                     "pts_per_attack": pts / n if n else math.nan})
    return pd.DataFrame(rows)
