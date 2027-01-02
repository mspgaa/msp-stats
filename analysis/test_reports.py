"""The three scripts from start to end, and the season pages. Run: python -m pytest analysis"""
import json
import sqlite3
import subprocess
import zipfile
from pathlib import Path

import pandas as pd
import pytest

import match_report
import match_stats as ms
import season
import to_sqlite
from test_match_stats import match, row

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "analysis/sample-data"
BOTH = {"kickouts_ours": True, "kickouts_theirs": True, "turnovers": True}


def sample(folder, n=1, **head):
    """Copy the first n sample matches into folder, with some header fields changed."""
    folder.mkdir(exist_ok=True)
    for src in sorted(SAMPLES.glob("*.zip"))[:n]:
        with zipfile.ZipFile(src) as z, zipfile.ZipFile(folder / src.name, "w") as out:
            for name in z.namelist():
                text = z.read(name).decode()
                if name.endswith(".json"):
                    text = json.dumps({**json.loads(text), **head})
                out.writestr(name, text)
    return folder


# ---------- where attacks start, points after kickouts ----------

def test_attack_starts_follow_the_app_rules():
    m = match([
        row(1, 1, 1), row(2, 1, 2),                                                        # throw-in, then used up
        row(3, 1, 3, "kickout", "won_clean", "ours"), row(4, 1, 4, outcome="turnover"),
        row(5, 1, 5, "kickout", "lost_break", "theirs"), row(6, 1, 6),
        row(7, 1, 7, "turnover", "won"), row(8, 1, 7.5, "opp_score", "point", "theirs", delta=-1), row(9, 1, 8),  # a correction isn't their ball
        row(10, 1, 9, "turnover", "won"), row(11, 1, 9.5, "opp_shot", "wide", "theirs"), row(12, 1, 10),
        row(13, 2, 0, "throw_in", "lost"), row(14, 2, 1)], tracked=BOTH)
    assert ms.attack_starts(m).tolist() == ["throw_in", "unknown", "ko_ours", "ko_theirs", "turnover", "unknown", "unknown"]


def test_attack_start_table_only_uses_matches_with_everything_tracked():
    rows = [row(1, 1, 1), row(2, 2, 1, outcome="turnover")]
    t, n = ms.attack_start_table([match(rows, tracked=BOTH), match(rows, tracked={**BOTH, "turnovers": False}),
                                  match(rows, tracked=BOTH, unreliable={"turnovers": [2]})])
    first = t.set_index("start").loc["throw_in"]
    assert n == 2 and (first.attacks, first.score, first.turnover, first.points) == (3, 2, 1, 2)


def test_attack_starts_match_the_app(tmp_path):
    """Same table from the app's own chainSummary, match by match."""
    js = """import fs from 'fs';
const {unzipFiles, matchesFromFiles} = await import(process.argv[1] + '/src/import.js');
const {chainSummary} = await import(process.argv[1] + '/src/stats/chains.js');
const out = {};
for (const f of fs.readdirSync(process.argv[2]).filter((x) => x.endsWith('.zip'))) {
  const {matches} = matchesFromFiles(await unzipFiles(fs.readFileSync(process.argv[2] + '/' + f)));
  for (const m of matches) out[m.meta.id] = chainSummary(m.events).rows.map((r) => [r.id, r.attacks, r.score, r.miss, r.turnover]);
}
console.log(JSON.stringify(out));"""
    app = json.loads(subprocess.run(["node", "--input-type=module", "-e", js, ROOT.as_uri(), str(SAMPLES)], check=True, capture_output=True, text=True).stdout)
    seen = 0
    for m in ms.matches_from_folder(SAMPLES)[0]:
        if m.is_tracked("turnovers"):
            t, _ = ms.attack_start_table([m])
            assert t[["start", "attacks", "score", "miss", "turnover"]].values.tolist() == app[m.header["match_id"]]
            seen += 1
    assert seen == 6


KO_ROWS = [row(1, 1, 1, "kickout", "won_clean", "ours", ko_zone_depth="short"), row(2, 1, 2, outcome="goal", unreliable=1),
           row(3, 1, 3, "kickout", "won_clean", "theirs", ko_zone_depth="long"), row(4, 1, 4, "opp_shot", "point", "theirs"),
           row(5, 2, 1, "kickout", "lost_clean", "ours", ko_zone_depth="short"), row(6, 2, 2, "opp_score", "two_point", "theirs")]


def test_kickouts_by_length_pools_the_points_that_followed():
    m = match(KO_ROWS, tracked=BOTH, unreliable={"shots": [1]})
    one_side = match(KO_ROWS, tracked={**BOTH, "kickouts_theirs": False})
    flagged = match(KO_ROWS, tracked=BOTH, unreliable={"kickouts_theirs": [2]})
    t, n = ms.kickouts_by_length([m, one_side, flagged])
    t = t.set_index(["team", "depth"])
    short, long = t.loc[("ours", "short")], t.loc[("theirs", "long")]
    assert n == 2
    assert (short.kickouts, short.we_won, short.our_points, short.their_points, short.net) == (3, 2, 6, 2, 4)  # the flagged goal is still a goal
    assert (long.kickouts, long.net, long.net_per_ko) == (2, -2, -1)
    assert ms.kickouts_by_length([one_side])[1] == 0


@pytest.mark.parametrize("off", ["kickouts_ours", "kickouts_theirs"])
def test_no_passage_after_kickouts_with_one_side_untracked(off):
    m = match(KO_ROWS, tracked={**BOTH, off: False})
    assert ms.kickout_chains(m).empty and "What came of each kickout" not in match_report.build_html(m)
    assert "What came of each kickout" in match_report.build_html(match(KO_ROWS, tracked=BOTH))


# ---------- match report ----------

def test_player_table_is_blank_for_what_was_not_tracked():
    rows = [row(1, 1, 1, player=11), row(2, 1, 2, outcome="turnover", player=11)]
    p = ms.player_table(match(rows, tracked={"turnovers": False})).set_index("number").loc[11]
    assert pd.isna(p.to_won) and pd.isna(p.to_lost) and pd.isna(p.to_balance) and p.attack_turnovers == 1
    p = ms.player_table(match(rows, tracked={"turnovers": True, "player_on_attacks": False})).set_index("number").loc[11]
    assert p.to_won == 0 and pd.isna(p.attack_turnovers) and pd.isna(p.to_balance)


def test_takeaways_are_counts_without_advice():
    rows = [row(i, 1, i, outcome=o, player=14, x=42.5, y=y, from_free=f) for i, (o, y, f) in enumerate(
        [("short", 120, 0)] * 3 + [("blocked", 120, 0)] * 3 + [("two_point", 95, 0)] * 3 + [("wide", 120, 1)] * 3, 1)]
    page = match_report.build_html(match(rows))
    lines = page[page.index("Takeaways"):page.index("How the match went")]
    assert "<b>3</b> of 12 shots dropped short." in lines and "Frees: <b>0/3</b>" in lines
    for word in ["selection", "pressure", "Worth it", "fitness", "faded", "only", "pattern", "video"]:
        assert word not in lines


def test_season_average_needs_three_other_matches(tmp_path):
    for n, shown in [(3, False), (4, True)]:
        folder = sample(tmp_path / str(n), n)
        assert match_report.main([str(folder)]) == 0
        page = next((folder / "match-reports").glob("*.html")).read_text(encoding="utf-8")
        assert ("season avg" in page, "Against the other matches" in page) == (shown, shown)


def test_flagged_half_is_left_out_of_the_average_but_not_the_score():
    m = match([row(1, 1, 1), row(2, 1, 2, outcome="turnover"), row(3, 2, 1, outcome="goal", unreliable=1), row(4, 2, 2, outcome="turnover")], unreliable={"shots": [2]})
    h = match_report.headline(m, for_average=True)
    assert (h["us"], h["conversion"], h["shot_accuracy"]) == (4, 0.5, 1.0)
    assert match_report.headline(m)["attacks"] == 4


def test_file_names_are_safe_and_never_clash():
    ms_ = [match([row(1, 1, 1)], match_id=i, date=d, opposition=o) for i, d, o in
           [("a-1", "2027-03-06", "St. Pat's / Gaels"), ("a-2", "2027-03-06", "St Pat's, Gaels"), ("a-3", "", None)]]
    assert match_report.file_names(ms_) == {"a-1": "2027-03-06_st-pat-s-gaels_a-1", "a-2": "2027-03-06_st-pat-s-gaels_a-2", "a-3": "no-date_match"}


# ---------- running the scripts ----------

RUNS = [lambda p: season.main([str(p)]), lambda p: match_report.main([str(p)]), lambda p: to_sqlite.main([str(p)])]


@pytest.mark.parametrize("run", RUNS)
def test_scripts_stop_with_a_message_when_there_is_nothing_to_read(run, tmp_path, capsys):
    (tmp_path / "msp.sqlite").write_bytes(b"old")
    (tmp_path / "bad.zip").write_bytes(b"PK junk")
    for path, words in [(tmp_path / "nope", "does not exist"), (tmp_path, "bad.zip"), (tmp_path / "bad.zip", "bad.zip")]:
        assert run(path) == 1
        out = capsys.readouterr().out
        assert words in out and "No matches found." in out
    assert (tmp_path / "msp.sqlite").read_bytes() == b"old"


@pytest.mark.parametrize("run", RUNS)
def test_scripts_take_one_file_and_a_blank_date(run, tmp_path):
    folder = sample(tmp_path / "in", 1, date="", opposition="Fr. Casey's / B")
    assert run(next(folder.glob("*.zip"))) == 0
    made = {p.name for p in folder.rglob("*")}
    assert made & {"season_report.pdf", "no-date_fr-casey-s-b.html", "msp.sqlite"}


def test_a_locked_file_gives_a_message_and_keeps_the_old_database(tmp_path, monkeypatch, capsys):
    folder = sample(tmp_path / "in", 1)
    (folder / "msp.sqlite").write_bytes(b"old")

    def locked(*args, **kw):
        raise PermissionError(13, "Permission denied", str(args[0]))
    monkeypatch.setattr(season, "PdfPages", locked)
    monkeypatch.setattr(to_sqlite.os, "replace", locked)
    monkeypatch.setattr(Path, "write_text", locked)
    for run, name in zip(RUNS, ["season_report.pdf", ".html", "msp.sqlite"]):
        assert run(folder) == 1
        out = capsys.readouterr().out
        assert name in out and "close it and run this again" in out
    assert (folder / "msp.sqlite").read_bytes() == b"old" and not list(folder.glob("*.new"))


def test_sqlite_is_rebuilt(tmp_path):
    folder = sample(tmp_path / "in", 2)
    for _ in range(2):
        assert to_sqlite.main([str(folder)]) == 0
    con = sqlite3.connect(folder / "msp.sqlite")
    assert con.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 2
    con.close()


def test_csv_files_open_right_in_excel(tmp_path):
    folder = sample(tmp_path / "in", 1)
    season.main([str(folder)]); match_report.main([str(folder)])
    made = list(folder.rglob("*.csv"))
    assert len(made) > 10 and all(p.read_bytes().startswith(b"\xef\xbb\xbf") for p in made)
