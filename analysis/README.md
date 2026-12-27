# Match and season analysis (laptop)

Three scripts read the iPad's **Full match data** `.zip` exports (events CSV + header JSON, data format v2 to v8):

| Script | Makes | When |
|---|---|---|
| `match_report.py` | An after-match report (HTML, prints to a ~6-page A4 PDF) | After every game |
| `season.py` | A season PDF (up to 9 pages or so) + CSV tables | Every few weeks |
| `to_sqlite.py` | One `msp.sqlite` with `matches`, `events`, `lineups` tables | When you want your own SQL |

## Set up once (Windows)

1. Install Python from [python.org/downloads](https://www.python.org/downloads/). Keep the default options.
2. Open the `msp-stats` folder in File Explorer. Click the address bar, type `cmd`, press Enter. A black window opens: every command below is typed there.
3. Type this and press Enter:

```
py -m pip install -r analysis/requirements.txt
```

4. Check it works on made-up matches:

```
py analysis/match_report.py analysis/sample-data
```

## After each match

1. In the app, export **Full match data**. Put the `.zip` in one folder, e.g. `C:\MSP\matches`. Don't unzip it.
2. Open the black window again (step 2 above) and type:

```
py analysis/match_report.py C:\MSP\matches
```

3. Open the newest `.html` in `C:\MSP\matches\match-reports`.

## Every few weeks

```
py analysis/season.py C:\MSP\matches
```

Open `C:\MSP\matches\season-report\season_report.pdf`. The numbers behind each chart are in `season-report\tables` (open in Excel).

## If something goes wrong

| It says | Do this |
|---|---|
| `does not exist` | Check the folder name. A path with spaces needs quotes: `"C:\My files\matches"` |
| `No match files in ...` | The folder has no `_match.zip`. Copy them in from the iPad or OneDrive |
| `can't be read, it may be damaged` | That file is skipped, the rest are used. Export that match again |
| `Can't write ... close it` | Close the PDF or Excel, then run it again |
| `no events in the file` | Nothing was logged in that match, so it is left out |
| `unknown data_format_version` | The app is newer than these scripts: get the latest code |
| `has no date` | It still counts, placed by when it was set up. It is left out if you use `--from` or `--to` |

## More options

```
py analysis/match_report.py C:\MSP\matches --match kilcrea   (pick by date, opposition or id)
py analysis/match_report.py C:\MSP\matches --all --pdf       (every match, plus PDFs, uses Edge or Chrome)
py analysis/season.py C:\MSP\matches --competition League --from 2027-03-01
py analysis/season.py C:\MSP\matches --include-unreliable    (keep what was marked not confident)
py analysis/to_sqlite.py C:\MSP\matches                      (makes msp.sqlite there)
```

## What's in the match report

The other matches in the folder give expected points and, once there are 3 of them, the "season avg".

| Section | Shows |
|---|---|
| Header + 8 numbers | Score, half scores, play v frees; attacks, conversion, points per attack, shot accuracy, kickouts kept / won, attack turnovers, turnover balance (each v season average) |
| Takeaways | Up to 9 lines of counts from the tables below: what happened, not why |
| How the match went | Score worm with goals, sin-bin spells and a kickout strip; unanswered runs; longest spells without scoring; points for/against in each 10 minutes |
| Attacks | Funnel per half and per 10-minute spell; by numbers on the pitch (level / man up / man down) |
| Shooting | Shot map (shape = play/free, fill = score/miss, shirt numbers); play v frees, inside v beyond the arc, points per shot, miss types; by distance; expected points |
| Opposition shooting | Their shot map and the same tables for their shots (when logged) |
| Turnovers | How the ball was lost and won back, per half (from the app's optional "How?" tap) |
| Kickouts | Both maps in the kicker's view with zone counts; clean / breaks / out; short-mid-long; points scored after each kind of kickout (only when both teams' kickouts were tracked) |
| Players | Minutes (from subs and cards), score, play and free shooting, misses, points v expected, attack turnovers, turnovers won/lost, cards |
| Subs and cards, against the other matches, data checks | Timeline of subs/cards; this match v every other match; missing details, "not confident" flags, untracked stats |

## What's in the season report

| Page | Shows | Training question |
|---|---|---|
| Attacks over the season | Attack conversion, shot accuracy and turnover % per match, with a 95% range and 3-match average | Are we actually improving, or is it noise? |
| Where we score from | Season score % by zone (distance × angle), from play and from frees | Which spots should we drill, and which shots should we pass up? |
| Shot choice from play | Share of our shots, and points per shot, by distance and angle: last 5 matches against the ones before (from 4 matches on) | Is our shot choice changing, and is it paying? |
| Finishing against expected | Each player's points vs the points an average MSP shooter gets from the same spots | Who finishes well, and who needs shooting work? |
| Kickouts | Our win % by zone (short/mid/long × left/centre/right), ours and theirs, plus clean/break | Where to aim our kickouts, and where we lose theirs |
| Points that followed kickouts of each length | Short / mid / long, ours and theirs: kickouts, won, points each side scored before the next kickout | Which kickout pays us best? |
| Where our attacks start | Kickout kept, their kickout won, turnover won, throw-in: how those attacks ended (only matches with both teams' kickouts and turnovers tracked) | Where do our scores come from? |
| Where opponents score from | Their score % by zone, play and frees (only if their shots were logged) | Where are we giving up good shots? |
| How turnovers happened | Lost and won per match, by reason (only if any reason was tapped) | Is it our own errors, contact, or frees? |

## How the numbers work

- **Expected points** for a shot is the team's season points per shot in that zone (play and frees kept apart), pulled toward the overall average so a zone with 2 shots doesn't count as 0% or 100%:
  $xP_{\text{zone}} = \dfrac{\text{points} + k\,\bar{p}}{\text{shots} + k}$, with $k = 5$ and $\bar{p}$ = overall points per shot.
- **95% range** uses the Wilson interval, which behaves well for small counts. If two matches' ranges overlap, the difference may just be luck.
- Zones or kickout cells with **under 8 events are striped**: too few to judge.
- The opposition's score adds the +/− buttons and their logged shots that scored (format v5 on).
- **Finishing** is green or red only for players with 15 or more shots, and only when the gap is over $2 \times s \times \sqrt{\text{shots}}$, with $s$ = how much one of our shots varies in points (standard deviation). Under 15 shots: grey, at the bottom.
- **"Not confident"** halves are shown in the match report but left out of season numbers and averages. The result always counts every score. "1st half only" under a match means the other half was left out.
- **Not tracked is blank**, never 0. Page titles say how many matches they are from.
- **Attack starts** use the app's Attack chains rules. If under 60% of starts are known, the breakdown is hidden.
- **Points after a kickout** are an estimate: everything scored before the next kickout counts, even after a turnover.
- **Same player, new iPad:** players are matched by id, then by name. Two players with exactly the same name in one team list are kept apart, and never matched by name.
- Deleted events are skipped. If a match was exported twice, the newest export wins.

## Files

- `stats.py`: loading + season numbers (pure functions, tested).
- `match_stats.py`: one match's numbers (pure functions, tested).
- `charts.py`: the report's charts (matplotlib, inline SVG, Paper look).
- `match_report.py`, `season.py`, `to_sqlite.py`: the three scripts above.
- `test_*.py`: run with `py -m pytest analysis` (three tests need Node, as they run the app's own code).
- `sample-data/`: 12 simulated matches from `node scripts/make-sample-matches.js` (possession by possession, with subs, cards, turnovers and a "not confident" flag).
