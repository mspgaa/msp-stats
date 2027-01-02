# End-to-end match simulations

These drive the real app in a headless browser at iPad size (1180 x 747),
with a fake clock, and check every number against hand counts written in
the scripts. Not part of `npm test` (they need Playwright and a running app).

    npm start                       # in one terminal
    node tests/e2e/full-match.mjs   # 2 halves + extra time, subs, cards, undo, edit, reload
    node tests/e2e/no-team-list.mjs # numbers only, kickouts and turnovers off
    node tests/e2e/offline.mjs      # works with no signal once installed
    node tests/e2e/edge-cases.mjs   # double tap, undo/redo, flip guard, labels, delete match
    node tests/e2e/resume.mjs       # main menu from a live match, back out of new match, auto-resume
    node tests/e2e/storage.mjs      # failed saves and reads, two tabs, bad imports, backed up or not, half-typed setup and notes
    node tests/e2e/guards.mjs       # second kickout in a row needs a 2nd tap; wrong-end shot spots flipped
    node tests/e2e/turnover-how.mjs # optional "how" after every turnover: strip, edit, stats, PDF
    node tests/e2e/profiles.mjs     # home, season, players, tags and profiles on the 12 sample matches
    node tests/e2e/menus.mjs        # home trend, season pages, sorting, fixing / reopening a past match, team list, setup checks
    node tests/e2e/open-pdf.mjs     # Open a report inside the app offline, go back, save it; match untouched
    node tests/e2e/fit.mjs          # every screen fits 1180x688 (Safari with tabs); pass 1180x796x20 for the Home Screen app

Each prints `ok` / `FAIL` lines and ends with `ALL OK`. Files go to /tmp.
