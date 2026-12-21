"""Run with:  python -m pytest analysis"""
import math
import subprocess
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
                          "competition": "League", "pitch_m": PITCH}])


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


def test_end_to_end_on_app_export(tmp_path):
    """Make exports with the app's own code, then run the whole report."""
    subprocess.run(["node", str(ROOT / "scripts/make-sample-matches.js"), str(tmp_path), "3"], check=True, cwd=ROOT)
    matches, events, problems = stats.load_folder(tmp_path)
    assert len(matches) == 3 and problems == []
    assert (events["deleted"] == 0).all()
    import season
    assert season.main([str(tmp_path)]) == 0
    assert (tmp_path / "season-report" / "season_report.pdf").stat().st_size > 10_000
