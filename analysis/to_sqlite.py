"""Put every match export in a folder into one SQLite file, for your own SQL.

Usage:
    python analysis/to_sqlite.py PATH/TO/EXPORTS [--db msp.sqlite]

Tables
    matches  one row per match (header fields; tracked / unreliable as JSON text)
    events   one row per event, deleted ones left out, plus t = seconds since throw-in
             (opp_shot = opposition shots, v5 on: x/y are measured from OUR goal line)
    lineups  match_id, player_id, name, number, role ('start' | 'sub')

Example:
    SELECT player_name, COUNT(*) shots, SUM(outcome IN ('point','two_point','goal')) scores
    FROM events WHERE event_type = 'attack' AND outcome <> 'turnover' AND unreliable = 0
    GROUP BY player_id ORDER BY shots DESC;

The file is rebuilt from scratch each run, so it always matches the folder.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
from pathlib import Path

import pandas as pd

import match_stats as ms
import stats


def build(path: str | Path, db: str | Path) -> tuple[int, int]:
    matches, problems = ms.matches_from_folder(path)
    for p in problems:
        print("WARNING:", p)
    mrows, erows, lrows = [], [], []
    for m in matches:
        h = m.header
        mrows.append({"match_id": h.get("match_id"), "date": h.get("date"), "opposition": h.get("opposition"), "venue": h.get("venue"),
                      "competition": h.get("competition"), "camera_position": h.get("camera_position"), "app_version": h.get("app_version"),
                      "data_format_version": h.get("data_format_version"), "length_min": round(m.length_s / 60, 1),
                      "tracked": json.dumps(h.get("tracked") or {}), "unreliable": json.dumps(h.get("unreliable") or {}),
                      "exported_at": h.get("exported_at")})
        erows.append(m.events.drop(columns=["segment"], errors="ignore"))
        for p in h.get("lineup") or []:
            lrows.append({"match_id": h.get("match_id"), "player_id": p.get("playerId"), "name": p.get("name"),
                          "number": p.get("number"), "role": p.get("role")})
    if not mrows:
        return 0, 0  # nothing to put in: the old file stays as it was
    # Built beside the old file and swapped in at the end, so a failed run can't lose it.
    db = Path(db)
    db.parent.mkdir(parents=True, exist_ok=True)
    tmp = db.with_name(db.name + ".new")
    tmp.unlink(missing_ok=True)
    con = sqlite3.connect(tmp)
    try:
        pd.DataFrame(mrows).to_sql("matches", con, index=False)
        pd.concat(erows, ignore_index=True).to_sql("events", con, index=False)
        pd.DataFrame(lrows, columns=["match_id", "player_id", "name", "number", "role"]).to_sql("lineups", con, index=False)
        con.execute("CREATE INDEX ev_match ON events(match_id)")
        con.commit()
    finally:
        con.close()  # Windows can't move a file that is still open
    try:
        os.replace(tmp, db)
    except PermissionError as err:
        tmp.unlink(missing_ok=True)
        raise PermissionError(err.errno, err.strerror, str(db)) from err
    return len(mrows), sum(len(e) for e in erows)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("path", help="folder of *_match.zip exports")
    ap.add_argument("--db", help="output file (default: msp.sqlite in that folder)")
    args = ap.parse_args(argv)
    path = Path(args.path)
    db = Path(args.db) if args.db else (path.parent if path.is_file() else path) / "msp.sqlite"
    try:
        n, e = build(path, db)
    except PermissionError as err:
        print(stats.cant_write(err))
        return 1
    if not n:
        print("No matches found." + (f" {db} was left as it was." if db.exists() else ""))
        return 1
    print(f"{n} matches, {e} events -> {db}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
