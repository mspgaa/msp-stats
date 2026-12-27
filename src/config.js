// All values that are likely to change live here, in one place.
// Change a number here and the whole app (and the tests) follow it.

export const CONFIG = Object.freeze({
  // Bump this whenever the CSV columns or their meaning change,
  // so the laptop script knows how to read older match files.
  // v2: added player_id, player_name, player_off, player_off_id columns
  // v3: card events; men_us, men_them (players on the pitch); unreliable ("not confident" flag)
  // v4: app_version column
  // v5: opp_shot events (opposition shots with x/y, no player); from_free set for them too
  // v6: turnover_how column (forced | error | free) for turnovers won
  // v7: turnover_how also on turnovers lost (T/O lost + attack ended in a turnover):
  //     free | sideline | error | forced
  // v8: no_player column (1 = turnover with no player to credit/blame, not "unsure")
  DATA_FORMAT_VERSION: 8,

  // The app's own version, shown on the menu and written into every match file.
  APP_VERSION: '1.2 alpha',

  // Our team's name, shown everywhere instead of "us".
  TEAM_NAME: 'MSP',
  // Default team colours [main, second]; both can be changed before each match.
  TEAM_COLOURS: Object.freeze(['#d71920', '#ffffff']),
  OPP_COLOURS: Object.freeze(['#1f4fa8', '#ffffff']),

  // Pitch size in metres. Real pitches vary (130-145 x 80-90).
  PITCH: Object.freeze({ lengthM: 140, widthM: 85 }),

  // Match timing
  // Default half length; each match can pick its own at setup (JJ, 2026-12-13).
  HALF_LENGTH_MIN: 35,
  HALF_LENGTH_OPTIONS: Object.freeze([20, 25, 30, 35]),
  EXTRA_TIME_HALF_MIN: 10,
  SIN_BIN_MIN: 10,
  // Which cards send a player to the sin bin (red = off for the rest of the match).
  SIN_BIN_CARDS: Object.freeze(['black']),
  PLAYERS_ON_PITCH: 15,

  // Score values
  SCORE_VALUES: Object.freeze({ point: 1, two_point: 2, goal: 3 }),

  // An attack starts when we cross this line, measured from OUR goal.
  // PROVISIONAL: our 45. JJ to confirm.
  ATTACK_START_LINE_M: 45,

  // 2-point arc radius, measured from the centre of the goal.
  TWO_POINT_ARC_M: 40,

  // Kickout zones, measured from the KICKING team's goal line.
  // short: up to midStartM, mid: midStartM to longStartM, long: beyond.
  // longStartM null means "halfway". PROVISIONAL, to confirm later.
  KICKOUT: Object.freeze({ midStartM: 45, longStartM: null }),

  // Recent-event squircles: how long the undo/edit window lasts.
  UNDO_WINDOW_MS: 5000,
  // After Undo, how long the Redo button stays.
  REDO_WINDOW_MS: 8000,
  // After any turnover (won or lost), how long the optional "how" buttons stay.
  TO_HOW_WINDOW_MS: 10000,
  // Attack chains: the "who won the throw-in?" buttons stay for this much of each half.
  THROW_IN_WINDOW_MS: 30000,
  // Logged with no spot: how long the next pitch tap fills it in.
  SPOT_WINDOW_MS: 15000,
  // Two taps on the same logging button within this time log once.
  DOUBLE_TAP_MS: 700,
  // A shot spot further than this from the goal being attacked is in the wrong
  // half, so the spot is flipped to the other end (JJ, 2026-12-14).
  SHOT_MAX_M: 65,
  // Opposition names longer than this show as initials on tabs and buttons.
  SHORT_NAME_MAX: 10,
  // On reload, reopen a match in progress started within this time (4 h).
  AUTO_RESUME_MS: 4 * 60 * 60 * 1000,

  // "Still logging?" nudge when the clock runs and nothing is logged for this long.
  IDLE_PROMPT_MIN: 5,
  RECENT_MAX: 3,

  // Player number buttons
  PLAYER_NUMBERS: Object.freeze({ starters: 15, max: 30 }),
  // Opposition shirt numbers offered (e.g. for cards).
  OPP_NUMBERS_MAX: 23,

  // Stat modules, matching the pre-match toggles.
  // locked: always on. default: starting value of the toggle.
  // available: false means not built yet (greyed out on the setup screen).
  STAT_MODULES: Object.freeze([
    { id: 'attacks', label: 'Attacks + outcomes', locked: true, default: true, available: true },
    { id: 'shots', label: 'Shots + shot map', locked: true, default: true, available: true },
    { id: 'kickouts_ours', label: 'MSP kickouts', locked: false, default: true, available: true },
    { id: 'kickouts_theirs', label: 'Opposition kickouts', locked: false, default: true, available: true },
    { id: 'opp_shots', label: 'Opposition shots + shot map', locked: false, default: true, available: true },
    { id: 'player_on_attacks', label: 'Player on every attack outcome', locked: false, default: true, available: true },
    { id: 'turnovers', label: 'Turnovers (won and lost)', locked: false, default: false, available: true },
    // Worked out from kickouts + turnovers won, so it switches turnovers on too.
    { id: 'attack_chains', label: 'Attack chains (how each attack started)', locked: false, default: false, available: true, needs: 'turnovers' },
  ]),
});

// The config for one match: its own half length (meta.halfMin) if set.
export function matchConfig(meta, cfg = CONFIG) {
  const m = Number(meta?.halfMin);
  return m > 0 && m !== cfg.HALF_LENGTH_MIN ? { ...cfg, HALF_LENGTH_MIN: m } : cfg;
}

// Distance from the kicking goal where the long zone starts.
export function longStartM(cfg = CONFIG) {
  return cfg.KICKOUT.longStartM ?? cfg.PITCH.lengthM / 2;
}
