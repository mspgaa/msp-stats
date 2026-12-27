# MSP Stats

Match-day stats logging for GAA football. Tap the pitch, tap the outcome, done.

**Slice 1 (this version):** live logging of attacks, shots (with shot map) and kickouts (ours and theirs).
Turnovers, cards, subs and the manager PDF come after the video trial.

## Run it on your laptop

You need [Node.js](https://nodejs.org) (version 18 or newer). No other installs.

```bash
npm start
```

Then open **http://localhost:8000** in Chrome or Safari.
The terminal also prints a second link you can open on an iPad on the same Wi-Fi.

Prefer Python? This works too, from the project folder:

```bash
python3 -m http.server 8000
```

(Double-clicking `index.html` won't work: browsers block the code files when opened that way.)

## Install on the iPad (works offline)

1. Open **https://mspgaa.github.io/msp-stats/** in Safari, with signal.
2. Share button → **Add to Home Screen**. Always open it from that icon.
3. It now opens with no signal. Matches are kept on the iPad, and installing protects them from Safari's 7-day clear-out.

**Updates:** a new version downloads in the background. It switches in only on the main menu with no match in progress, never mid-match.

**After changing any app file, run `npm run sw`** (it updates the version in `sw.js`). `npm test` fails if you forget. A new file also has to be added to the list in `sw.js`, and the tests tell you if one is missing.

(Offline only works over https or localhost, not the laptop's Wi-Fi address.)

## Run the tests

```bash
npm test
```

## How the code is laid out

| File | What it does | Change it when… |
|---|---|---|
| `src/config.js` | Every number that might change: pitch size, half length, attack start line (our 45), kickout zone lines, 2-point arc, score values, undo window, which stats can be toggled | a line, time or value changes |
| `src/events.js` | Every kind of event and its outcomes, in one place | you add an outcome (e.g. "saved") or a new event type |
| `src/log.js` | The event log: add, edit, delete (soft), attack numbering | rarely |
| `src/stats/` | One file per stat area (`attacks`, `shots`, `kickouts`, `score`). Pure functions: log in, numbers out | a stat is calculated differently |
| `src/pitch.js` | Pitch geometry in metres: tap → position, kickout zones, 2-point arc | the zone rules change |
| `src/clock.js` | Match clock stored as timestamps (survives the app closing) | rarely |
| `src/csv.js` | Export format for the laptop script | columns change (bump `DATA_FORMAT_VERSION`) |
| `src/db.js` | Saves every event on the device the moment it's tapped (IndexedDB) | rarely |
| `src/ui/store.js` | Keeps and retries anything that didn't save; one tab at a time on a match | rarely |
| `src/ui/` | The screen: `app.js` (buttons and wiring), `pitch-view.js` (drawing), `styles.css` | the look or layout changes |
| `tests/` | Unit tests for everything above except the screen | you change a stat |
| `src/ui/layouts.js`, `layout-board.*`, `layout-finger.*` | The match screen versions being compared (Tabs, Next up, One board, At the finger) | one is picked: delete the others |
| `src/ui/store.js` | Saving with retry, one tab per match | rarely |

**The rule:** the event log is the only stored stats data. Score, stats and maps are rebuilt from it every time,
so fixing or deleting an event fixes everything.

## Data notes

- Positions are stored in metres, normalised so **we always attack towards their goal at y = pitch length**.
  `x` runs from the left touchline as we face their goal. Maps from every match overlay.
- Kickout outcomes are stored from the **kicking team's** point of view (`won_clean`, `lost_break`…), as in the spec.
  The buttons on screen say "We won / They won" so there's no thinking pitchside.
- Deleted events stay in the export with `deleted = 1`. Filter them out in Python.
- Attack numbers are worked out from the log, so they never have gaps.
