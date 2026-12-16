# Season analysis (laptop)

Turns the iPad's **Full match data** `.zip` exports into a 4-page season PDF plus CSV tables.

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

Try it now on fake data: `py analysis/season.py analysis/sample-data`.

## What's in the report

| Page | Shows | Training question |
|---|---|---|
| Attacks over the season | Attack conversion, shot accuracy and turnover % per match, with a 95% range and 3-match average | Are we actually improving, or is it noise? |
| Where we score from | Season score % by zone (distance × angle), from play and from frees | Which spots should we drill, and which shots should we pass up? |
| Finishing against expected | Each player's points vs the points an average MSP shooter gets from the same spots | Who finishes well, and who needs shooting work? |
| Kickouts | Our win % by zone (short/mid/long × left/centre/right), ours and theirs, plus clean/break | Where to aim our kickouts, and where we lose theirs |

## How the numbers work

- **Expected points** for a shot is the team's season points per shot in that zone (play and frees kept apart), pulled toward the overall average so a zone with 2 shots doesn't count as 0% or 100%:
  $xP_{\text{zone}} = \dfrac{\text{points} + k\,\bar{p}}{\text{shots} + k}$, with $k = 5$ and $\bar{p}$ = overall points per shot.
- **95% range** uses the Wilson interval, which behaves well for small counts. If two matches' ranges overlap, the difference may just be luck.
- Zones or kickout cells with **under 8 events are striped**: too few to judge.
- Deleted events are skipped. If a match was exported twice, the newest export wins.

## Files

- `stats.py`: all the numbers (pure functions, tested).
- `season.py`: draws the PDF and writes the tables.
- `test_stats.py`: run with `py -m pytest analysis` (the last test needs Node, as it builds exports with the app's own code).
- `sample-data/`: 12 fake matches from `node scripts/make-sample-matches.js`.
