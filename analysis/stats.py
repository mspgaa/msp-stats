"""Season numbers from the app's match exports. Pure functions, no plotting.

Every function takes plain pandas DataFrames, so each one can be tested on
a few hand-made rows (see test_stats.py).
"""
from __future__ import annotations

import io
import json
import math
import re
import zipfile
import zlib
from pathlib import Path

import pandas as pd

# What each version added is listed next to DATA_FORMAT_VERSION in src/config.js.
# When the app bumps it: check the numbers here still hold, then add it.
KNOWN_FORMAT_VERSIONS = {2, 3, 4, 5, 6, 7, 8}
SCORE_VALUES = {"point": 1, "two_point": 2, "goal": 3}
SHOT_OUTCOMES = {"point", "two_point", "goal", "wide", "short", "blocked"}
SCORE_OUTCOMES = set(SCORE_VALUES)

# Shot zones: distance bands (metres from the centre of their goal) x angle.
# 40 m = the 2-point arc. Angle is measured from straight out in front of goal.
DIST_BANDS = [(0, 20, "0-20m"), (20, 30, "20-30m"), (30, 40, "30-40m"), (40, 999, "40m+")]
CENTRAL_DEG = 25  # within +/- this angle = "centre"
SIDES = ["left", "centre", "right"]
# How a turnover happened (turnover_how, an optional tap): same keys and words as src/events.js.
LOST_HOW = {"free": "Free given away", "sideline": "Sideline", "error": "Own error", "forced": "Contact / tackle"}
WON_HOW = {"forced": "Tackle / block", "error": "Their error", "free": "Free / sideline"}
NOT_RECORDED = "Not recorded"
SHRINK_K = 5  # zone rate is pulled toward the overall rate as if it had 5 average shots


# ---------- loading ----------

def _read_files(folder: Path) -> tuple[dict[str, str], list[str]]:
    """Text of every .csv / .json in a folder, in its zips, or in one file. A file that can't be read is named in problems."""
    if not folder.exists():
        return {}, [f'"{folder}" does not exist. Check the path; if it has spaces, put it in "quotes".']
    paths = [folder] if folder.is_file() else sorted(folder.iterdir())
    files: dict[str, str] = {}
    problems: list[str] = []
    for p in paths:
        kind = p.suffix.lower()
        try:
            if kind == ".zip":
                with zipfile.ZipFile(p) as z:
                    names = [n for n in z.namelist() if n.lower().endswith((".csv", ".json")) and not n.startswith("__MACOSX")]
                    # utf-8-sig: also reads a file that was re-saved in Excel or Notepad
                    files.update({f"{p.name}/{n}": z.read(n).decode("utf-8-sig") for n in names})
                if not names:
                    problems.append(f"{p.name}: no match files inside (skipped)")
            elif kind in (".csv", ".json") and p.is_file():
                files[p.name] = p.read_text(encoding="utf-8-sig")
        except (zipfile.BadZipFile, zlib.error, EOFError, OSError, UnicodeDecodeError, RuntimeError, NotImplementedError) as err:
            problems.append(f"{p.name}: can't be read, it may be damaged or only half copied (skipped). Export it again from the app. [{err}]")
    if not files and not problems:
        problems.append(f'No match files in "{folder}". It should hold the _match.zip files from the app (Full match data).')
    return files, problems


def _read_pair(files: dict[str, str]) -> tuple[list[dict], list[pd.DataFrame], list[str]]:
    headers, events, problems = [], [], []
    exported = {}  # header file name -> when it was exported
    for name, text in files.items():
        try:
            if name.lower().endswith(".json"):
                h = json.loads(text)
                if not isinstance(h, dict) or not h.get("match_id"):
                    raise ValueError("not a match header file")
                headers.append(h)
                exported[name] = str(h.get("exported_at") or "")
            elif name.lower().endswith(".csv"):
                df = pd.read_csv(io.StringIO(text), dtype={"match_id": str, "event_id": str, "player_id": str, "player_off_id": str})
                if not {"match_id", "event_id", "event_type", "half", "match_time_s", "data_format_version"} <= set(df.columns):
                    raise ValueError("not a match events file")
                cut = df[["match_id", "event_type", "half", "match_time_s"]].isna().any(axis=1)
                if cut.any():
                    problems.append(f"{name}: {int(cut.sum())} broken row(s) skipped")
                events.append((name, df[~cut]))
        except Exception as err:  # keep going; report at the end
            problems.append(f"{name}: {err} (skipped)")
    # oldest export first, so the newest wins when a match was exported twice
    # (by file name, "x_match (1).zip" would come before "x_match.zip")
    events.sort(key=lambda e: exported.get(e[0].replace("_events.csv", "_header.json"), ""))
    return headers, [df for _, df in events], problems


def _name_key(name) -> str:
    return " ".join(str(name or "").split()).lower()


def link_players(headers: list[dict]) -> dict[str, str]:
    """player_id -> one id per person, over all the matches (oldest first).

    Like linkPlayers in the app (src/stats/players.js): a new iPad gives everyone a
    new id, so match by id first, then by name. Two ids in the same team list are
    always two people, and a name two people share is never used to link.
    """
    lineups = [[(str(p["playerId"]), _name_key(p.get("name"))) for p in h.get("lineup") or [] if p.get("playerId")] for h in headers]
    shared = {n for lu in lineups for n in {n for _, n in lu} if len({i for i, k in lu if k == n}) > 1} | {""}
    together: dict[str, set] = {}  # id -> every id it was ever in a team list with
    for lu in lineups:
        ids = {i for i, _ in lu}
        for i in ids:
            together.setdefault(i, set()).update(ids - {i})
    person: dict[str, str] = {}
    by_name: dict[str, str] = {}
    for lu in lineups:
        for pid, name in lu:
            if pid not in person:
                to = by_name.get(name) if name not in shared else None
                clash = to and any(person.get(o) == to for o in together[pid])
                person[pid] = pid if to is None or clash else to
            by_name.setdefault(name, person[pid])
    return person


def is_tracked(tracked: dict | None, module: str) -> bool:
    """Was this logged that day? These three count as off if the file doesn't mention them, the rest as on."""
    return bool((tracked or {}).get(module, module not in {"turnovers", "opp_shots", "attack_chains"}))


HEADER_FIELDS = ["date", "opposition", "competition", "venue", "data_format_version", "app_version", "camera_position",
                 "exported_at"]


def load_folder(folder: str | Path) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    """Read every *_match.zip and loose .csv/.json in a folder (or one file).

    Returns (matches, events, problems). matches has one row per match
    (newest export wins if a match was exported twice). Deleted events are
    dropped. Anything that can't be used is skipped, with a line in problems:
    a damaged file, an unknown data_format_version, a match with no events.
    Rows marked "not confident" are kept (unreliable = 1): the score needs them.
    Use drop_unreliable for trends.
    """
    files, problems = _read_files(Path(folder))
    headers, event_frames, more = _read_pair(files)
    problems += more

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
    events = pd.concat(event_frames, ignore_index=True) if event_frames else pd.DataFrame(columns=["match_id"])
    if matches.empty and events.empty:
        return matches, events, problems

    if not events.empty:
        bad = ~events["data_format_version"].isin(KNOWN_FORMAT_VERSIONS)
        for (mid, v), _ in events[bad].groupby(["match_id", "data_format_version"], dropna=False):
            problems.append(f"Skipped match {mid}: unknown data_format_version {v} (script needs updating)")
        # drop the match too, or it would count as a game with 0 attacks
        matches = matches[~matches["match_id"].isin(events.loc[bad, "match_id"])]
        events = events[~bad]
        events = events.drop_duplicates(subset=["match_id", "event_id"], keep="last")
        events = events[events["deleted"].fillna(0).astype(int) == 0].copy()
        for col, default in [("unreliable", 0), ("men_us", 15), ("men_them", 15), ("edited", 0),
                             ("turnover_how", None), ("no_player", 0)]:
            if col not in events:  # older formats
                events[col] = default
        events["unreliable"] = events["unreliable"].fillna(0).astype(int)
        events["no_player"] = events["no_player"].fillna(0).astype(int)
    for mid in sorted(set(events["match_id"]) - set(matches["match_id"])):
        problems.append(f"Events for match {mid} have no header file (skipped)")
    # a header on its own is not a 0-0 match
    for m in matches[~matches["match_id"].isin(events["match_id"])].itertuples():
        problems.append(f"{m.opposition or 'Match'} {m.date or '(no date)'}: no events in the file (skipped)")
    matches = matches[matches["match_id"].isin(events["match_id"])].copy()

    order = matches["date"].copy()
    for f in ["created_at", "exported_at"]:  # no date typed in: place it by when it was set up
        order = order.where(order.fillna("").astype(str) != "", matches["header"].map(lambda h: h.get(f)))
    matches["_order"] = pd.to_datetime(order.map(lambda d: str(d or "")[:10]), errors="coerce")
    matches["date"] = pd.to_datetime(matches["date"], errors="coerce")
    for m in matches[matches["date"].isna()].itertuples():
        problems.append(f"The {m.opposition or 'unnamed'} match has no date. It is placed by when it was set up, and left out if you use --from or --to.")
    matches = matches.sort_values(["_order", "match_id"], na_position="first").drop(columns="_order").reset_index(drop=True)

    person = link_players(list(matches["header"]))
    one = lambda i: person.get(i, i)  # noqa: E731
    if not matches.empty:
        matches["lineup"] = [[{**p, "playerId": one(str(p["playerId"]))} if p.get("playerId") else p for p in lu] for lu in matches["lineup"]]
        matches["header"] = [{**h, "lineup": lu} for h, lu in zip(matches["header"], matches["lineup"])]
    events = events[events["match_id"].isin(matches["match_id"])].copy()
    for col in ["player_id", "player_off_id"]:
        if col in events:
            events[col] = events[col].map(one)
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

def is_opp_score(events: pd.DataFrame) -> pd.Series:
    """True for rows that change the opposition's score: the +/- buttons, or
    (format v5 on) a logged opposition shot that scored."""
    shot = (events["event_type"] == "opp_shot") & events["outcome"].isin(SCORE_OUTCOMES)
    return (events["event_type"] == "opp_score") | shot


def opp_points(events: pd.DataFrame) -> pd.Series:
    """Points each row adds to the opposition's score (a - tap is negative, other rows 0)."""
    pts = events["outcome"].map(SCORE_VALUES).fillna(0) * pd.to_numeric(events["delta"], errors="coerce").fillna(1)
    return pts.where(is_opp_score(events), 0).astype(int)


def drop_unreliable(events: pd.DataFrame) -> pd.DataFrame:
    """Leave out "not confident" rows, for trends. Never work out a result from
    what is left: our own flagged scores are gone. (An opposition shot that
    scored is kept as a plain score: the spot is in doubt, the scoreboard isn't.)"""
    keep_score = (events["unreliable"] == 1) & (events["event_type"] == "opp_shot") & is_opp_score(events)
    out = events[(events["unreliable"] == 0) | keep_score].copy()
    out.loc[keep_score, ["event_type", "delta", "unreliable"]] = ["opp_score", 1, 0]
    out.loc[keep_score, ["x", "y"]] = math.nan
    return out


def flagged_halves(unreliable: dict | None, *flags: str) -> set[int]:
    """Halves marked "not confident" for any of these stats (ids as in src/flags.js)."""
    return {int(h) for f in flags for h in (unreliable or {}).get(f) or []}


def drop_flagged_halves(events: pd.DataFrame, matches: pd.DataFrame, *flags: str) -> pd.DataFrame:
    """Leave out every row in a half where one of these stats is flagged. A rate needs
    the whole half: with only the shots gone, every attack left is a turnover."""
    skip = {m.match_id: flagged_halves(getattr(m, "unreliable", None), *flags) for m in matches.itertuples()}
    keep = [int(h) not in skip.get(i, ()) for i, h in zip(events["match_id"], events["half"])] if any(skip.values()) else [True] * len(events)
    return events[keep]


HALF_NAME = {1: "1st half", 2: "2nd half", 3: "ET 1st", 4: "ET 2nd"}


def part_note(halves: set[int], dropped: set[int]) -> str:
    """'' = the whole match counts, '1st half only' = the rest is flagged, 'not confident' = nothing left."""
    halves = halves | {1, 2}
    left = sorted(halves - dropped)
    if len(left) == len(halves):
        return ""
    return f"{' + '.join(HALF_NAME.get(h, str(h)) for h in left)} only" if left else "not confident"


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

def shots_table(events: pd.DataFrame, matches: pd.DataFrame, team: str = "ours") -> pd.DataFrame:
    """One row per shot with zone, points scored and source (play/free).

    team="theirs" gives the opposition's logged shots, turned round so the goal
    they shot at (ours) is at the top, like our own shots.
    """
    kind = "attack" if team == "ours" else "opp_shot"
    s = events[(events["event_type"] == kind) & events["outcome"].isin(SHOT_OUTCOMES)].copy()
    s = s.dropna(subset=["x", "y"])
    pitch = matches.set_index("match_id")["pitch_m"].to_dict()
    if team == "theirs":
        s["x"] = s["match_id"].map(lambda i: pitch[i]["widthM"]) - s["x"]
        s["y"] = s["match_id"].map(lambda i: pitch[i]["lengthM"]) - s["y"]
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


def shot_choice(shots: pd.DataFrame, matches: pd.DataFrame, last: int = 5) -> tuple[pd.DataFrame, int, int]:
    """Where our shots from play come from: the last matches against the ones before.

    Frees are left out: where a free is given isn't our choice. Left and right are
    put together as "wide", or most spots would have too few shots.
    Returns (table, matches before, last matches); an empty table under 4 matches.
    """
    used = [i for i in matches["match_id"] if i in set(shots["match_id"])]
    if len(used) < 4:
        return pd.DataFrame(), 0, 0
    last = min(last, len(used) // 2)
    play = shots[shots["source"] == "play"]
    recent = play["match_id"].isin(used[-last:])
    rows = []
    for _, _, band in DIST_BANDS:
        for side in ["centre", "wide"]:
            row = {"band": band, "side": side}
            for when, g in [("before", play[~recent]), ("last", play[recent])]:
                z = g[(g["band"] == band) & ((g["side"] == "centre") == (side == "centre"))]
                row |= {f"shots_{when}": len(z), f"share_{when}": len(z) / len(g) if len(g) else math.nan,
                        f"points_{when}": int(z["points"].sum()), f"pts_per_shot_{when}": z["points"].mean() if len(z) else math.nan}
            rows.append(row)
    return pd.DataFrame(rows), len(used) - last, last


def add_expected_points(shots: pd.DataFrame, rates: pd.DataFrame) -> pd.DataFrame:
    key = ["source", "band", "side"]
    return shots.merge(rates[key + ["xp_per_shot"]], on=key, how="left").rename(columns={"xp_per_shot": "xp"})


MIN_FINISHING_SHOTS = 15


def player_finishing(shots_xp: pd.DataFrame) -> pd.DataFrame:
    """Per player: shots, scores, points, expected points, points above expected.

    verdict is 'above' / 'below' only when the gap is more than luck usually gives:
    over 2 x (how much one of our shots varies) x sqrt(shots), and never under 15 shots.
    Players under 15 shots come last (low_n).
    """
    g = shots_xp.groupby("player_id", dropna=True)
    out = pd.DataFrame({
        "name": g["player_name"].agg(lambda v: v.dropna().iloc[-1] if v.notna().any() else ""),
        "shots": g.size(), "scores": g["scored"].sum().astype(int),
        "points": g["points"].sum().astype(int), "xp": g["xp"].sum().round(1),
    })
    out["score_pct"] = (out["scores"] / out["shots"]).round(3)
    diff = out["points"] - g["xp"].sum()
    out["pts_above_xp"] = diff.round(1)
    sd = shots_xp["points"].std()  # one shot, whole team
    out["low_n"] = out["shots"] < MIN_FINISHING_SHOTS
    clear = ~out["low_n"] & (diff.abs() > 2 * sd * out["shots"] ** 0.5)
    out["verdict"] = [("above" if d > 0 else "below") if c else "" for c, d in zip(clear, diff)]
    # too few shots: most shots first, as their gaps shouldn't be ranked
    out["_rank"] = out["pts_above_xp"].where(~out["low_n"], out["shots"])
    return out.sort_values(["low_n", "_rank"], ascending=[True, False]).drop(columns="_rank").reset_index()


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

def attack_funnel(events: pd.DataFrame, matches: pd.DataFrame, include_unreliable: bool = False) -> pd.DataFrame:
    """One row per match: attacks -> shots -> scores, with rates and 95% intervals.

    Give it ALL the events: the totals (the result) always count every score. The
    attack numbers leave out each half where attacks or shots is flagged "not
    confident"; note then says which half is left.
    """
    rows = []
    for m in matches.itertuples():
        mine = events[events["match_id"] == m.match_id]
        every = mine[mine["event_type"] == "attack"]
        dropped = set() if include_unreliable else flagged_halves(getattr(m, "unreliable", None), "attacks", "shots")
        a = every[~every["half"].astype(int).isin(dropped)] if dropped else every
        n = len(a)
        shots = int(a["outcome"].isin(SHOT_OUTCOMES).sum())
        scores = int(a["outcome"].isin(SCORE_OUTCOMES).sum())
        tos = int((a["outcome"] == "turnover").sum())
        pts = int(a["outcome"].map(SCORE_VALUES).fillna(0).sum())
        conv_lo, conv_hi = wilson(scores, n)
        rows.append({"match_id": m.match_id, "date": m.date, "opposition": m.opposition, "competition": m.competition,
                     "note": part_note(set(mine["half"].astype(int)), dropped) if dropped else "",
                     "attacks": n, "shots": shots, "scores": scores, "turnovers": tos,
                     "our_total": int(every["outcome"].map(SCORE_VALUES).fillna(0).sum()), "their_total": int(opp_points(mine).sum()),
                     "conversion": scores / n if n else math.nan, "conv_low": conv_lo, "conv_high": conv_hi,
                     "shot_accuracy": scores / shots if shots else math.nan,
                     "turnover_rate": tos / n if n else math.nan,
                     "pts_per_attack": pts / n if n else math.nan})
    return pd.DataFrame(rows)


# ---------- 4. how turnovers happened ----------

def turnovers(events: pd.DataFrame) -> pd.DataFrame:
    """One row per turnover, with side ('lost' | 'won') and how (in words).

    Lost = an attack that ended in a turnover + a turnover lost outside an attack.
    """
    lost = ((events["event_type"] == "attack") & (events["outcome"] == "turnover")) | \
           ((events["event_type"] == "turnover") & (events["outcome"] == "lost"))
    won = (events["event_type"] == "turnover") & (events["outcome"] == "won")
    t = events[lost | won].copy()
    t["side"] = won[lost | won].map({True: "won", False: "lost"})
    raw = t["turnover_how"] if "turnover_how" in t else pd.Series(None, index=t.index, dtype=object)
    t["how"] = [(LOST_HOW if side == "lost" else WON_HOW).get(h, NOT_RECORDED) for side, h in zip(t["side"], raw)]
    return t


def turnover_how_by_match(events: pd.DataFrame, matches: pd.DataFrame, side: str) -> pd.DataFrame:
    """Per match (in date order): how many turnovers of each kind, 'Not recorded' last.

    A match where turnovers weren't tracked, or are all "not confident", has blanks, not zeros."""
    t = turnovers(events)
    t = t[t["side"] == side]
    kinds = [*(LOST_HOW if side == "lost" else WON_HOW).values(), NOT_RECORDED]
    counts = pd.crosstab(t["match_id"], t["how"]) if len(t) else pd.DataFrame()
    counts = counts.reindex(index=matches["match_id"], columns=kinds, fill_value=0).fillna(0).astype("Int64")
    empty = [not is_tracked(m.tracked, "turnovers") or {1, 2} <= flagged_halves(m.unreliable, "attacks", "turnovers") for m in matches.itertuples()]
    counts.loc[empty] = pd.NA
    info = matches.set_index("match_id")[["date", "opposition"]]
    return pd.concat([info, counts], axis=1).reset_index()


# ---------- small things the scripts share ----------

def slug(text) -> str:
    """Safe in a file name on any computer, like matchSlug in the app."""
    return re.sub(r"[^a-z0-9]+", "-", str(text or ""), flags=re.I).strip("-").lower()


def write_csv(df: pd.DataFrame, path: Path) -> None:
    """utf-8-sig, so Excel shows fadas right."""
    df.to_csv(path, index=False, encoding="utf-8-sig")


def cant_write(err: PermissionError) -> str:
    return f'Can\'t write "{err.filename or "the file"}". It is probably open in another program (PDF viewer, Excel): close it and run this again.'
