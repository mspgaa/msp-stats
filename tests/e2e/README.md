# End-to-end match simulations

These drive the real app in a headless browser at iPad size (1180 x 747),
with a fake clock, and check every number against hand counts written in
the scripts. Not part of `npm test` (they need Playwright and a running app).

    npm start                       # in one terminal
    node tests/e2e/full-match.mjs   # 2 halves + extra time, subs, cards, undo, edit, reload
    node tests/e2e/no-team-list.mjs # numbers only, kickouts and turnovers off
    node tests/e2e/offline.mjs      # works with no signal once installed

Each prints `ok` / `FAIL` lines and ends with `ALL OK`. Files go to /tmp.
