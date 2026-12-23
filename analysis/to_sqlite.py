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
import sqlite3
from pathlib import Path

import pandas as pd

import match_stats as ms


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
    db = Path(db)
    db.unlink(missing_ok=True)
    with sqlite3.connect(db) as con:
        pd.DataFrame(mrows).to_sql("matches", con, index=False)
        (pd.concat(erows, ignore_index=True) if erows else pd.DataFrame()).to_sql("events", con, index=False)
        pd.DataFrame(lrows).to_sql("lineups", con, index=False)
        con.execute("CREATE INDEX ev_match ON events(match_id)")
    return len(mrows), sum(len(e) for e in erows)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("path", help="folder of *_match.zip exports")
    ap.add_argument("--db", help="output file (default: msp.sqlite in that folder)")
    args = ap.parse_args(argv)
    db = Path(args.db) if args.db else Path(args.path) / "msp.sqlite"
    n, e = build(args.path, db)
    print(f"{n} matches, {e} events -> {db}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
