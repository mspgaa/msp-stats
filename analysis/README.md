# Match and season analysis (laptop)

Three scripts read the iPad's **Full match data** `.zip` exports (events CSV + header JSON, data format v2 to v8):

| Script | Makes | When |
|---|---|---|
| `match_report.py` | An after-match report (HTML, prints to a ~6-page A4 PDF) | After every game |
| `season.py` | A season PDF (4 to 6 pages) + CSV tables | Every few weeks |
| `to_sqlite.py` | One `msp.sqlite` with `matches`, `events`, `lineups` tables | When you want your own SQL |

## One-time setup (Windows)

```
cd msp-stats
py -m pip install -r analysis/requirements.txt
```

## Run it

1. After each game, export **Full match data** from the app and put the `.zip` in one folder, e.g. `C:\MSP\matches`. Don't unzip them.
2. Run:

```
py analysis/season.py C:\MSP\matches
py analysis/season.py C:\MSP\matches --competition League --from 2027-03-01
```

3. Open `C:\MSP\matches\season-report\season_report.pdf`. The numbers behind each chart are in `season-report\tables\*.csv` (open in Excel).

Try it now on fake data: `py analysis/match_report.py analysis/sample-data` or `py analysis/season.py analysis/sample-data`.

## After-match report

```
py analysis/match_report.py C:\MSP\matches                 # newest match in the folder
py analysis/match_report.py C:\MSP\matches --match kilcrea  # by date, opposition or id
py analysis/match_report.py C:\MSP\matches --all --pdf     # every match, plus PDFs (uses Edge/Chrome)
```

Opens in any browser from `C:\MSP\matches\match-reports\`. The other matches in the folder give the "season avg" and expected points.

| Section | Shows |
|---|---|
| Header + 8 numbers | Score, half scores, play v frees; attacks, conversion, points per attack, shot accuracy, kickouts kept / won, attack turnovers, turnover balance (each v season average) |
| Takeaways | Up to 9 auto lines, each with its number (rules, not AI: check against the video) |
| How the match went | Score worm with goals, sin-bin spells and a kickout strip; unanswered runs; longest spells without scoring; points for/against in each 10 minutes |
| Attacks | Funnel per half and per 10-minute spell; by numbers on the pitch (level / man up / man down) |
| Shooting | Shot map (shape = play/free, fill = score/miss, shirt numbers); play v frees, inside v beyond the arc, points per shot, miss types; by distance; expected points |
| Opposition shooting | Their shot map and the same tables for their shots (when logged) |
| Turnovers | How the ball was lost and won back, per half (from the app's optional "How?" tap) |
| Kickouts | Both maps in the kicker's view with zone counts; clean / breaks / out; short-mid-long; points scored after each kind of kickout (won/lost, ours/theirs) |
| Players | Minutes (from subs and cards), score, play and free shooting, misses, points v expected, attack turnovers, turnovers won/lost, cards |
| Subs and cards, against the other matches, data checks | Timeline of subs/cards; this match v every other match; missing details, "not confident" flags, untracked stats |

"Not confident" data is shown in the match report (and listed under Data checks) but left out of season comparisons; `season.py --include-unreliable` keeps it.

## What's in the season report

| Page | Shows | Training question |
|---|---|---|
| Attacks over the season | Attack conversion, shot accuracy and turnover % per match, with a 95% range and 3-match average | Are we actually improving, or is it noise? |
| Where we score from | Season score % by zone (distance × angle), from play and from frees | Which spots should we drill, and which shots should we pass up? |
| Finishing against expected | Each player's points vs the points an average MSP shooter gets from the same spots | Who finishes well, and who needs shooting work? |
| Kickouts | Our win % by zone (short/mid/long × left/centre/right), ours and theirs, plus clean/break | Where to aim our kickouts, and where we lose theirs |
| Where opponents score from | Their score % by zone, play and frees (only if their shots were logged) | Where are we giving up good shots? |
| How turnovers happened | Lost and won per match, by reason (only if any reason was tapped) | Is it our own errors, contact, or frees? |

## How the numbers work

- **Expected points** for a shot is the team's season points per shot in that zone (play and frees kept apart), pulled toward the overall average so a zone with 2 shots doesn't count as 0% or 100%:
  $xP_{\text{zone}} = \dfrac{\text{points} + k\,\bar{p}}{\text{shots} + k}$, with $k = 5$ and $\bar{p}$ = overall points per shot.
- **95% range** uses the Wilson interval, which behaves well for small counts. If two matches' ranges overlap, the difference may just be luck.
- Zones or kickout cells with **under 8 events are striped**: too few to judge.
- The opposition's score adds the +/− buttons and their logged shots that scored (format v5 on).
- A file from a newer app than the scripts know is skipped with a warning: pull the latest code.
- Deleted events are skipped. If a match was exported twice, the newest export wins.

## Files

- `stats.py`: loading + season numbers (pure functions, tested).
- `match_stats.py`: one match's numbers (pure functions, tested).
- `charts.py`: the report's charts (matplotlib, inline SVG, Paper look).
- `match_report.py`, `season.py`, `to_sqlite.py`: the three scripts above.
- `test_*.py`: run with `py -m pytest analysis` (two tests need Node, as they build exports with the app's own code).
- `sample-data/`: 12 simulated matches from `node scripts/make-sample-matches.js` (possession by possession, with subs, cards, turnovers and a "not confident" flag).
