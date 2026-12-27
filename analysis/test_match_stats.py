"""Hand-counted checks for the after-match numbers. Run: python -m pytest analysis"""
import subprocess
from pathlib import Path

import pandas as pd

import match_stats as ms

ROOT = Path(__file__).resolve().parent.parent
LINEUP = [{"playerId": f"p{i}", "name": f"First Player{i}", "number": i, "role": "start" if i <= 15 else "sub"} for i in range(1, 19)]


def header(**kw):
    h = {"match_id": "m1", "date": "2027-03-06", "opposition": "Opp", "tracked": {"turnovers": True},
         "lineup": LINEUP, "half_lengths_played_ms": {"1": 36 * 60000, "2": 38 * 60000}, "sin_bin_min": 10,
         "pitch_m": {"lengthM": 140, "widthM": 85}, "two_point_arc_m": 40}
    return {**h, **kw}


def row(seq, half, mins, event_type="attack", outcome="point", team="ours", player=None, **kw):
    pid = f"p{player}" if player is not None and team == "ours" else None
    base = {"match_id": "m1", "seq": seq, "half": half, "match_time_s": int(mins * 60), "event_type": event_type, "outcome": outcome,
            "team": team, "player": player, "player_id": pid, "player_name": None, "player_off": None, "player_off_id": None,
            "x": None, "y": None, "from_free": 0, "ko_zone_depth": None, "ko_zone_width": None, "delta": None,
            "men_us": 15, "men_them": 15, "unreliable": 0, "edited": 0}
    if event_type == "opp_score" and kw.get("delta") is None:
        kw["delta"] = 1
    return {**base, **kw}


def match(rows, **kw):
    return ms.make_match(header(**kw), pd.DataFrame(rows))


def test_time_runs_on_from_the_real_length_of_the_1st_half():
    m = match([row(1, 1, 5), row(2, 2, 1)])
    assert list(m.events["t"]) == [300, 36 * 60 + 60]
    assert m.length_s == (36 + 38) * 60
    assert ms.clock_label(m, 36 * 60 + 90) == "2nd 1'"


def test_score_counts_goals_twos_and_opposition_corrections():
    m = match([row(1, 1, 1, outcome="goal", player=14), row(2, 1, 2, outcome="two_point", player=11, from_free=1),
               row(3, 1, 3, outcome="wide", player=11),
               row(4, 1, 4, "opp_score", "point", "theirs"), row(5, 1, 4.1, "opp_score", "point", "theirs", delta=-1),
               row(6, 2, 1, "opp_score", "goal", "theirs")])
    s = ms.score_summary(m)
    assert s["us"]["text"] == "1-02 (5)" and s["them"]["text"] == "1-00 (3)"
    assert s["us_free"]["total"] == 2 and s["us_play"]["total"] == 3
    assert s["result"] == "Won" and s["margin"] == 2
    assert [h["us"]["total"] for h in s["halves"]] == [5, 0]


def test_opposition_shots_that_score_count_everywhere_the_buttons_do():
    m = match([row(1, 1, 1, "kickout", "lost_clean", "ours", ko_zone_depth="long"),
               row(2, 1, 2, "opp_shot", "goal", "theirs", x=42.5, y=8), row(3, 1, 3, "opp_shot", "wide", "theirs", x=30, y=20),
               row(4, 1, 4, "opp_score", "point", "theirs"), row(5, 2, 1, "opp_shot", "two_point", "theirs", x=42.5, y=42, from_free=1)])
    s = ms.score_summary(m)
    assert s["them"]["text"] == "1-03 (6)" and [h["them"]["total"] for h in s["halves"]] == [4, 2]
    assert ms.attacks_by(m, "half")["their_points"].tolist() == [4, 2]
    assert ms.kickout_chains(m)["their_points_after"].tolist() == [4]
    assert ms.score_flow(m)["them_total"].tolist() == [3, 4, 6]
    assert ms.scoring_runs(m).iloc[0]["team"] == "them"
    assert ms.numbers_table(m)["their_points"].sum() == 6
    assert ms.attack_numbers(m.events)["attacks"] == 0 and len(ms.shots(m)) == 0


def test_opposition_shooting_and_turnover_sections():
    import match_report
    rows = [row(1, 1, 1, "opp_shot", "point", "theirs", x=65, y=20), row(2, 1, 2, "opp_shot", "wide", "theirs", x=40, y=45, from_free=1),
            row(3, 1, 3, outcome="turnover", turnover_how="error"), row(4, 2, 3, "turnover", "lost", turnover_how="forced"),
            row(5, 2, 4, "turnover", "won")]
    m = match(rows)
    sh = ms.opp_shots(m)
    assert sh["x"].tolist() == [20, 45] and sh["y"].tolist() == [120, 95]
    assert sh["beyond_arc"].tolist() == [False, True]
    how = ms.turnover_how(m, "lost").set_index("how")
    assert how.loc["Own error", "halves"] == [1, 0] and how.loc["Contact / tackle", "halves"] == [0, 1]
    page = match_report.build_html(m)
    assert "Opp shooting" in page and "1/2" in page and "How MSP lost the ball" in page
    assert "1 logged, but none has a reason recorded" in page  # the one we won
    # nothing logged: no empty sections
    bare = match_report.build_html(match([row(1, 1, 1)]))
    assert "Opp shooting" not in bare and "<h2>Turnovers</h2>" not in bare


def test_no_single_player_is_not_a_missing_player():
    m = match([row(1, 1, 1, outcome="turnover", no_player=1), row(2, 1, 2, outcome="turnover", no_player=None)])
    assert "1 attack turnover(s) have no player." in ms.data_checks(m)


def test_half_length_picked_in_the_app_is_used_when_the_real_one_is_missing():
    m = match([row(1, 1, 5)], half_lengths_played_ms={}, half_length_min=30)
    assert m.length_s == 60 * 60


def test_attack_funnel_and_segments():
    m = match([row(1, 1, 2), row(2, 1, 3, outcome="turnover"), row(3, 1, 12, outcome="wide"), row(4, 1, 36, outcome="goal")])
    a = ms.attack_numbers(m.events)
    assert (a["attacks"], a["shots"], a["scores"], a["points"], a["turnovers"]) == (4, 3, 2, 4, 1)
    assert a["conversion"] == 0.5
    seg = ms.attacks_by(m, "segment").set_index("label")
    assert seg.loc["1st 0-10'", "attacks"] == 2 and seg.loc["1st 30'+", "points"] == 3


def test_kickout_passage_counts_points_until_the_next_kickout():
    m = match([
        row(1, 1, 1, "kickout", "won_clean", "ours", ko_zone_depth="short"),   # we keep it ...
        row(2, 1, 2, outcome="point", player=11),                               # ... and score
        row(3, 1, 3, "kickout", "lost_break", "theirs", ko_zone_depth="mid"),  # we win their kickout
        row(4, 1, 4, outcome="turnover", player=12),
        row(5, 1, 5, "opp_score", "goal", "theirs"),                            # they score off the turnover
        row(6, 1, 6, "kickout", "lost_clean", "ours", ko_zone_depth="long"),   # we lose ours, nothing follows
    ])
    ch = ms.kickout_chains(m)
    assert list(ch["we_won"]) == [True, True, False]
    assert list(ch["our_points_after"]) == [1, 0, 0]
    assert list(ch["their_points_after"]) == [0, 3, 0]
    s = ms.kickout_chain_summary(ch).set_index("label")
    assert s.loc["Their kickout, we won it", "their_points"] == 3
    k = ms.kickout_summary(ms.kickouts(m), "ours")
    assert (k["total"], k["kept"], k["by_depth"]["long"]["n"]) == (2, 1, 1)


def test_runs_and_droughts_ignore_a_mistaken_opposition_tap():
    m = match([row(1, 1, 1), row(2, 1, 2), row(3, 1, 3, "opp_score", "point", "theirs"),
               row(4, 1, 3.1, "opp_score", "point", "theirs", delta=-1), row(5, 1, 4)])
    runs = ms.scoring_runs(m)
    assert runs.iloc[0]["points"] == 3 and runs.iloc[0]["team"] == "us"
    assert ms.droughts(m, "us")[0]["minutes"] == (m.length_s - 240) / 60


def test_minutes_from_subs_and_sin_bin():
    m = match([row(1, 2, 10, "sub", "standard", "ours", player=16, player_off=15, player_off_id="p15"),
               row(2, 1, 20, "card", "black", "ours", player=9),
               row(3, 1, 30, "card", "red", "ours", player=8)])
    mins = ms.minutes_played(m)
    assert mins["p1"] == 74
    assert mins["p15"] == 36 + 10 and mins["p16"] == 28
    assert mins["p9"] == 64  # 10 min in the bin
    assert mins["p8"] == 30
    assert mins["p17"] == 0


def test_numbers_on_the_pitch_uses_the_card_spells():
    m = match([row(1, 1, 10, "card", "black", "theirs"), row(2, 1, 12, outcome="point", men_them=14),
               row(3, 1, 25, outcome="point")])
    nt = ms.numbers_table(m).set_index("state")
    assert nt.loc["We had more", "minutes"] == 10
    assert nt.loc["We had more", "our_points"] == 1 and nt.loc["Level numbers", "our_points"] == 1


def test_player_table_and_turnovers():
    m = match([row(1, 1, 1, outcome="point", player=11, x=42.5, y=120), row(2, 1, 2, outcome="wide", player=11, x=42.5, y=110),
               row(3, 1, 3, outcome="turnover", player=11), row(4, 1, 4, "turnover", "won", "ours", player=4),
               row(5, 1, 5, "turnover", "lost", "ours", player=4)])
    pt = ms.player_table(m).set_index("number")
    assert (pt.loc[11, "shots"], pt.loc[11, "scores"], pt.loc[11, "attack_turnovers"], pt.loc[11, "score"]) == (2, 1, 1, "0-01")
    assert (pt.loc[4, "to_won"], pt.loc[4, "to_lost"]) == (1, 1)
    to = ms.turnover_summary(m)
    assert (to["won"], to["lost_total"], to["balance"]) == (1, 2, -1)


def test_data_checks_flag_missing_and_untracked():
    m = match([row(1, 1, 1, outcome="wide")], tracked={"kickouts_theirs": False}, unreliable={"shots": [2]})
    notes = " ".join(ms.data_checks(m))
    assert "no player" in notes and "no spot" in notes and "NOT CONFIDENT" in notes and "Their kickouts were not tracked" in notes


def test_report_on_app_exports(tmp_path):
    """Make exports with the app's own code, then build every report."""
    subprocess.run(["node", str(ROOT / "scripts/make-sample-matches.js"), str(tmp_path), "4"], check=True, cwd=ROOT)
    import match_report
    assert match_report.main([str(tmp_path), "--all"]) == 0
    pages = sorted((tmp_path / "match-reports").glob("*.html"))
    assert len(pages) == 4
    text = pages[-1].read_text(encoding="utf-8")
    for part in ["Takeaways", "How the match went", "Kickouts", "Players", "Against the other matches", "<svg"]:
        assert part in text


def test_report_copes_with_a_sparse_match_and_extra_time():
    import match_report
    m = match([row(1, 1, 1, outcome="turnover"), row(2, 3, 2, outcome="point", player=None, x=None, y=None),
               row(3, 4, 5, "opp_score", "point", "theirs")],
              tracked={"kickouts_ours": False, "kickouts_theirs": False, "turnovers": False}, lineup=[],
              half_lengths_played_ms={})
    assert m.halves == [1, 2, 3, 4] and m.length_s == (35 + 35 + 10 + 10) * 60
    page = match_report.build_html(m)
    assert "ET 1st" in page and "not tracked" in page


def test_events_stay_in_tap_order_when_the_clock_is_moved_back():
    m = match([row(2, 1, 19.4), row(1, 1, 20, "turnover", "won", player=5), row(3, 2, 1)])
    assert list(m.events["seq"]) == [1, 2, 3]
    assert all(g["minutes"] >= 0 for g in ms.droughts(m))
