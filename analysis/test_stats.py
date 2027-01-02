"""Run with:  python -m pytest analysis"""
import json
import math
import subprocess
import zipfile
from pathlib import Path

import pandas as pd
import pytest

import stats

ROOT = Path(__file__).resolve().parent.parent
PITCH = {"lengthM": 140, "widthM": 85}


def ev(**kw):
    base = {"match_id": "m1", "event_type": "attack", "outcome": "point", "team": "ours", "player_id": "p1",
            "player_name": "A", "x": 42.5, "y": 130.0, "from_free": 0, "delta": None,
            "ko_zone_depth": None, "ko_zone_width": None}
    return {**base, **kw}


def matches_df():
    return pd.DataFrame([{"match_id": "m1", "date": pd.Timestamp("2027-03-01"), "opposition": "X",
                          "competition": "League", "pitch_m": PITCH, "tracked": {"turnovers": True}, "unreliable": {}}])


def test_shot_zone_bands_and_sides():
    assert stats.shot_zone(42.5, 130) == ("0-20m", "centre")
    assert stats.shot_zone(42.5, 95) == ("40m+", "centre")  # 45 m out, beyond the arc
    assert stats.shot_zone(20, 125)[1] == "left"  # x small = left as we face their goal
    assert stats.shot_zone(65, 125)[1] == "right"


def test_wilson_interval():
    lo, hi = stats.wilson(5, 10)
    assert lo < 0.5 < hi and 0.2 < lo and hi < 0.8
    assert all(math.isnan(v) for v in stats.wilson(0, 0))


def test_zone_rates_shrink_toward_overall():
    rows = [ev(outcome="point")] * 2 + [ev(outcome="wide", x=42.5, y=100)] * 8
    shots = stats.shots_table(pd.DataFrame(rows), matches_df())
    rates = stats.zone_rates(shots, k=5).set_index(["source", "band", "side"])
    close = rates.loc[("play", "0-20m", "centre")]
    assert close.shots == 2 and close.pts_per_shot == 1.0
    overall = 2 / 10
    assert close.xp_per_shot == pytest.approx((2 + 5 * overall) / (2 + 5))


def test_player_finishing_sums_expected():
    rows = [ev(outcome="goal"), ev(outcome="wide"), ev(player_id="p2", player_name="B", outcome="wide")]
    shots = stats.shots_table(pd.DataFrame(rows), matches_df())
    xp = stats.add_expected_points(shots, stats.zone_rates(shots))
    players = stats.player_finishing(xp).set_index("player_id")
    assert players.loc["p1", "points"] == 3
    assert xp["xp"].sum() == pytest.approx(3.0)  # one zone: expected total = actual total
    assert players.loc["p1", "pts_above_xp"] > 0 > players.loc["p2", "pts_above_xp"]


def test_kickout_we_won_flips_for_their_kickouts():
    rows = [ev(event_type="kickout", team="ours", outcome="won_clean", ko_zone_depth="short", ko_zone_width="left"),
            ev(event_type="kickout", team="theirs", outcome="lost_break", ko_zone_depth="mid", ko_zone_width="centre"),
            ev(event_type="kickout", team="theirs", outcome="won_clean", ko_zone_depth="mid", ko_zone_width="centre")]
    ko = stats.kickout_table(pd.DataFrame(rows))
    assert list(ko["we_won"]) == [True, True, False]
    z = stats.kickout_zones(ko).set_index(["team", "depth", "width"])
    assert z.loc[("theirs", "mid", "centre"), "we_won"] == 1
    assert z.loc[("theirs", "mid", "centre"), "kickouts"] == 2


def test_attack_funnel_counts_and_opposition_corrections():
    rows = [ev(outcome="goal"), ev(outcome="wide"), ev(outcome="turnover", x=None, y=None),
            ev(event_type="opp_score", team="theirs", outcome="point", delta=1),
            ev(event_type="opp_score", team="theirs", outcome="point", delta=1),
            ev(event_type="opp_score", team="theirs", outcome="point", delta=-1)]
    f = stats.attack_funnel(pd.DataFrame(rows), matches_df()).iloc[0]
    assert (f.attacks, f.shots, f.scores, f.turnovers, f.our_total, f.their_total) == (3, 2, 1, 1, 3, 1)


def test_opposition_score_adds_buttons_and_their_scored_shots():
    rows = [ev(outcome="point"),
            ev(event_type="opp_shot", team="theirs", outcome="goal", y=10.0),
            ev(event_type="opp_shot", team="theirs", outcome="two_point", y=42.0, from_free=1),
            ev(event_type="opp_shot", team="theirs", outcome="wide", y=20.0),
            ev(event_type="opp_score", team="theirs", outcome="point", delta=1)]
    df = pd.DataFrame(rows)
    f = stats.attack_funnel(df, matches_df()).iloc[0]
    assert (f.attacks, f.shots, f.our_total, f.their_total) == (1, 1, 1, 6)
    assert len(stats.shots_table(df, matches_df())) == 1  # their shots stay out of our zones


def test_opposition_shots_are_turned_round_to_read_like_ours():
    # 10 m from our goal, on the x=65 side: their left as they attack
    df = pd.DataFrame([ev(), ev(event_type="opp_shot", team="theirs", outcome="goal", x=65.0, y=10.0)])
    s = stats.shots_table(df, matches_df(), team="theirs")
    assert len(s) == 1 and (s.iloc[0].x, s.iloc[0].y) == (20.0, 130.0)
    assert (s.iloc[0].band, s.iloc[0].side, s.iloc[0].points) == ("20-30m", "left", 3)


def test_turnover_how_by_match_keeps_lost_and_won_apart():
    rows = [ev(outcome="turnover", turnover_how="free"), ev(event_type="turnover", outcome="lost", turnover_how="error"),
            ev(event_type="turnover", outcome="won", turnover_how="free"), ev(event_type="turnover", outcome="won", turnover_how=None)]
    lost, won = (stats.turnover_how_by_match(pd.DataFrame(rows), matches_df(), side).iloc[0] for side in ["lost", "won"])
    assert (lost["Free given away"], lost["Own error"], lost["Not recorded"]) == (1, 1, 0)
    assert (won["Free / sideline"], won["Not recorded"]) == (1, 1)
    none = stats.turnover_how_by_match(pd.DataFrame([ev()]), matches_df(), "lost").iloc[0]  # a match with no turnovers
    assert none["Own error"] == 0


def write_export(folder, name, version, rows, exported_at="2027-03-01T18:00:00Z", **head):
    base = {"data_format_version": version, "match_id": name, "deleted": 0, "unreliable": 0, "half": 1, "match_time_s": 60}
    rows = [{**ev(), **base, "event_id": f"e{i}", **r} for i, r in enumerate(rows)]
    pd.DataFrame(rows).to_csv(folder / f"{name}_events.csv", index=False)
    header = {"match_id": name, "date": "2027-03-01", "opposition": "X", "data_format_version": version,
              "pitch_m": PITCH, "exported_at": exported_at, **head}
    (folder / f"{name}_header.json").write_text(json.dumps(header))


def test_every_known_version_loads(tmp_path):
    for v in stats.KNOWN_FORMAT_VERSIONS:
        write_export(tmp_path, f"m{v}", v, [{}])
    matches, events, problems = stats.load_folder(tmp_path)
    assert problems == []
    assert len(matches) == len(events) == len(stats.KNOWN_FORMAT_VERSIONS)
    assert (events["no_player"] == 0).all()  # filled in for files from before v8


def test_newest_export_wins_whatever_the_file_is_called(tmp_path):
    # Windows names the second download "x_match (1).zip", which sorts before "x_match.zip"
    for zip_name, outcome, day in [("x_match.zip", "point", "01"), ("x_match (1).zip", "goal", "02")]:
        write_export(tmp_path, "m1", 8, [{"outcome": outcome}], exported_at=f"2027-03-{day}T18:00:00Z")
        with zipfile.ZipFile(tmp_path / zip_name, "w") as z:
            for f in ["m1_events.csv", "m1_header.json"]:
                z.write(tmp_path / f, f)
                (tmp_path / f).unlink()
    _, events, _ = stats.load_folder(tmp_path)
    assert events["outcome"].tolist() == ["goal"]


def test_unknown_version_is_skipped_with_a_warning(tmp_path):
    write_export(tmp_path, "good", max(stats.KNOWN_FORMAT_VERSIONS), [{}])
    write_export(tmp_path, "future", 999, [{}])
    matches, events, problems = stats.load_folder(tmp_path)
    assert list(matches["match_id"]) == ["good"] and set(events["match_id"]) == {"good"}
    assert len(problems) == 1 and "future" in problems[0] and "999" in problems[0]


def test_not_confident_opposition_shots_still_count_on_the_scoreboard(tmp_path):
    opp = {"event_type": "opp_shot", "team": "theirs", "player_id": None, "y": 12.0, "unreliable": 1}
    write_export(tmp_path, "m1", 8, [{}, {**opp, "outcome": "goal"}, {**opp, "outcome": "wide"}])
    matches, events, _ = stats.load_folder(tmp_path)
    assert stats.attack_funnel(events, matches).iloc[0].their_total == 3
    events = stats.drop_unreliable(events)
    assert stats.attack_funnel(events, matches).iloc[0].their_total == 3
    assert not (events["event_type"] == "opp_shot").any()


def test_end_to_end_on_app_export(tmp_path):
    """Make exports with the app's own code, then run the whole report."""
    subprocess.run(["node", str(ROOT / "scripts/make-sample-matches.js"), str(tmp_path), "3"], check=True, cwd=ROOT)
    matches, events, problems = stats.load_folder(tmp_path)
    assert len(matches) == 3 and problems == []
    assert (events["deleted"] == 0).all()
    import season
    assert season.main([str(tmp_path)]) == 0
    assert (tmp_path / "season-report" / "season_report.pdf").stat().st_size > 10_000


# ---------- "not confident" flags ----------

def flag(rows, *flags):
    """Rows as the app writes them with these stats flagged in the 2nd half."""
    out = []
    for r in rows:
        shot = r["event_type"] == "attack" and r["outcome"] != "turnover"
        feeds = {"attack": ["attacks", "shots"] if shot else ["attacks"], "turnover": ["turnovers"], "card": ["cards"], "opp_shot": ["opp_shots"],
                 "kickout": [f"kickouts_{r['team']}"]}.get(r["event_type"], [])
        out.append({**r, "unreliable": int(r["half"] == 2 and bool(set(feeds) & set(flags)))})
    m = matches_df()
    m.at[0, "unreliable"] = {f: [2] for f in flags}
    return pd.DataFrame(out), m


BOTH_HALVES = [ev(half=1, outcome="point"), ev(half=1, outcome="turnover"), ev(half=2, outcome="goal"), ev(half=2, outcome="wide"),
               ev(half=2, outcome="turnover"), ev(half=2, event_type="opp_shot", team="theirs", outcome="two_point", y=20.0),
               ev(half=1, event_type="opp_score", team="theirs", outcome="point", delta=1),
               ev(half=2, event_type="turnover", outcome="won"), ev(half=2, event_type="card", outcome="yellow"),
               ev(half=2, event_type="kickout", outcome="won_clean"), ev(half=2, event_type="kickout", team="theirs", outcome="won_clean")]


@pytest.mark.parametrize("flags", [["attacks"], ["shots"], ["kickouts_ours"], ["kickouts_theirs"], ["opp_shots"], ["turnovers"], ["cards"],
                                   ["attacks", "shots", "opp_shots"]])
def test_no_flag_changes_the_result(flags):
    f = stats.attack_funnel(*flag(BOTH_HALVES, *flags)).iloc[0]
    assert (f.our_total, f.their_total) == (4, 3)
    if {"attacks", "shots"} & set(flags):  # the whole half goes, so the rates stay fair
        assert (f.attacks, f.shots, f.turnovers, f.conversion, f.note) == (2, 1, 1, 0.5, "1st half only")
    else:
        assert (f.attacks, f.shots, f.turnovers, f.note) == (5, 3, 2, "")


def test_every_half_flagged_leaves_no_rate_but_keeps_the_result():
    events, m = flag(BOTH_HALVES, "attacks")
    m.at[0, "unreliable"] = {"attacks": [1, 2]}
    f = stats.attack_funnel(events, m).iloc[0]
    assert (f.attacks, f.note, f.our_total) == (0, "not confident", 4) and math.isnan(f.conversion)
    assert stats.attack_funnel(events, m, include_unreliable=True).iloc[0].attacks == 5


# ---------- players ----------

def test_finishing_verdict_needs_enough_shots_and_a_gap_beyond_luck():
    def shooter(pid, goals, wides):
        return [ev(player_id=pid, player_name=pid, outcome="goal")] * goals + [ev(player_id=pid, player_name=pid, outcome="wide")] * wides
    rows = shooter("hot", 16, 0) + shooter("cold", 0, 16) + shooter("even", 8, 8) + shooter("few", 5, 0) + shooter("fewer", 1, 1)
    shots = stats.shots_table(pd.DataFrame(rows), matches_df())
    p = stats.player_finishing(stats.add_expected_points(shots, stats.zone_rates(shots)))
    assert p["player_id"].tolist() == ["hot", "even", "cold", "few", "fewer"]  # under 15 shots: always last
    assert p["verdict"].tolist() == ["above", "", "below", "", ""]
    assert p["low_n"].tolist() == [False, False, False, True, True]


def lineup(**ids):
    return {"lineup": [{"playerId": i, "name": n} for i, n in ids.items()]}


def test_same_player_is_linked_by_id_then_by_name():
    person = stats.link_players([lineup(a="Sean  Ryan", b="Cian Daly"), lineup(x="sean ryan", b="Cian O Daly"), lineup(y="Cian O Daly")])
    assert person == {"a": "a", "b": "b", "x": "a", "y": "b"}


def test_two_players_with_one_name_are_never_joined():
    person = stats.link_players([lineup(a="John Ryan"), lineup(b="John Ryan", c="John Ryan"), lineup(d="", e="")])
    assert len(set(person.values())) == 5
    # a renamed player and his old name in the same team list are two people
    assert stats.link_players([lineup(a="Sean Ryan"), lineup(a="John Ryan", b="Sean Ryan")]) == {"a": "a", "b": "b"}


def test_linked_ids_reach_events_and_team_lists(tmp_path):
    for name, pid, day in [("m1", "old", "01"), ("m2", "new", "08")]:
        write_export(tmp_path, name, 8, [{"player_id": pid}], date=f"2027-03-{day}", lineup=[{"playerId": pid, "name": "A"}])
    matches, events, _ = stats.load_folder(tmp_path)
    assert events["player_id"].tolist() == ["old", "old"]
    assert [m["lineup"][0]["playerId"] for m in matches["header"]] == ["old", "old"]


# ---------- shot choice, turnovers ----------

def test_shot_choice_compares_last_matches_with_the_ones_before():
    m = pd.DataFrame([{"match_id": f"m{i}", "date": pd.Timestamp(2027, 3, i), "pitch_m": PITCH} for i in range(1, 5)])
    rows = [ev(match_id="m1"), ev(match_id="m2", outcome="wide"), ev(match_id="m3", y=95.0, outcome="two_point"), ev(match_id="m4"),
            ev(match_id="m4", from_free=1)]
    t, before, last = stats.shot_choice(stats.shots_table(pd.DataFrame(rows), m), m)
    t = t.set_index(["band", "side"])
    assert (before, last) == (2, 2)
    close, far = t.loc[("0-20m", "centre")], t.loc[("40m+", "centre")]
    assert (close.shots_before, close.share_before, close.pts_per_shot_before) == (2, 1.0, 0.5)
    assert (close.shots_last, close.share_last, far.share_last, far.pts_per_shot_last) == (1, 0.5, 0.5, 2.0)  # the free is not counted
    assert stats.shot_choice(stats.shots_table(pd.DataFrame(rows[:3]), m), m)[0].empty


def test_turnovers_not_tracked_are_blank_not_zero():
    m = matches_df()
    m.at[0, "tracked"] = {"turnovers": False}
    lost = stats.turnover_how_by_match(pd.DataFrame([ev(outcome="turnover", turnover_how="free")]), m, "lost").iloc[0]
    assert pd.isna(lost["Free given away"]) and pd.isna(lost["Own error"])


# ---------- files that can't be used ----------

def test_missing_and_empty_folder_say_so(tmp_path):
    for path, words in [(tmp_path / "nope", "does not exist"), (tmp_path, "No match files")]:
        matches, events, problems = stats.load_folder(path)
        assert matches.empty and events.empty and words in problems[0]


def test_bad_files_are_named_and_the_rest_still_load(tmp_path):
    write_export(tmp_path, "good", 8, [{}])
    write_export(tmp_path, "nothing", 8, [{"deleted": 1}], opposition="Casey")
    (tmp_path / "broken.zip").write_bytes(b"PK junk")
    (tmp_path / "team.csv").write_text("name,number\nA,1\n")
    (tmp_path / "other.json").write_text("[]")
    matches, events, problems = stats.load_folder(tmp_path)
    assert list(matches["match_id"]) == ["good"] and len(events) == 1
    text = "\n".join(problems)
    for part in ["broken.zip", "team.csv", "other.json", "Casey 2027-03-01: no events"]:
        assert part in text
    assert len(problems) == 4


def test_blank_date_is_placed_by_when_the_match_was_made(tmp_path):
    write_export(tmp_path, "m1", 8, [{}], date="2027-03-01")
    write_export(tmp_path, "m2", 8, [{}], date="", created_at="2027-03-05T10:00:00Z")
    write_export(tmp_path, "m3", 8, [{}], date="2027-03-09")
    matches, _, problems = stats.load_folder(tmp_path)
    assert list(matches["match_id"]) == ["m1", "m2", "m3"] and "no date" in problems[0]


def test_slug_is_safe_in_a_file_name():
    assert stats.slug("Fr. Casey's / St. Pat's") == "fr-casey-s-st-pat-s"
