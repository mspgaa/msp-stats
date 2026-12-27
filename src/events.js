// Every kind of event the app can log is defined here, in one file.
// To add an outcome (e.g. "saved"), add one line to the right list.

export const EVENT_TYPES = Object.freeze({
  // One attack ends with exactly one of these outcomes.
  attack: {
    label: 'Attack',
    module: 'attacks',
    outcomes: {
      point: { label: 'Point', short: 'PT', shot: true, score: 'point' },
      two_point: { label: '2-pointer', short: '2PT', shot: true, score: 'two_point' },
      goal: { label: 'Goal', short: 'GOAL', shot: true, score: 'goal' },
      wide: { label: 'Wide', short: 'WIDE', shot: true },
      short: { label: 'Dropped short', short: 'SHORT', shot: true },
      blocked: { label: 'Blocked', short: 'BLK', shot: true },
      turnover: { label: 'Turnover', short: 'T/O', shot: false },
    },
  },

  // Outcome is from the KICKING team's point of view (as in the spec).
  // team: 'ours' = our kickout, 'theirs' = their kickout.
  kickout: {
    label: 'Kickout',
    module: 'kickouts',
    outcomes: {
      won_clean: { label: 'Won clean', short: 'WON C', won: true, contest: 'clean' },
      won_break: { label: 'Won break', short: 'WON B', won: true, contest: 'break' },
      lost_clean: { label: 'Lost clean', short: 'LOST C', won: false, contest: 'clean' },
      lost_break: { label: 'Lost break', short: 'LOST B', won: false, contest: 'break' },
      // Over the sideline / end line / out of play: always lost for the kicker.
      lost_out: { label: 'Out of play', short: 'OUT', won: false, contest: 'out' },
    },
  },

  // Opposition score, from the simple +/- buttons. delta is +1 or -1.
  // Substitution: player = shirt number coming ON, offPlayer = number going OFF.
  sub: {
    label: 'Substitution',
    module: 'subs',
    outcomes: {
      standard: { label: 'Sub', short: 'SUB' },
      blood: { label: 'Blood sub', short: 'BLOOD' },
    },
  },

  // Turnovers outside an attack (module 'turnovers', off by default).
  // An attack that ends in a turnover is already a turnover lost.
  turnover: {
    label: 'Turnover',
    module: 'turnovers',
    outcomes: {
      won: { label: 'Turnover won', short: 'T/O+' },
      lost: { label: 'Turnover lost', short: 'T/O−' },
    },
  },

  // Cards, for either team. team: 'ours' | 'theirs'. Player is needed for
  // ours, optional for theirs. Black = sin bin, red = off for the match.
  card: {
    label: 'Card',
    module: 'cards',
    outcomes: {
      yellow: { label: 'Yellow card', short: 'YC' },
      black: { label: 'Black card', short: 'BC' },
      red: { label: 'Red card', short: 'RC' },
    },
  },

  // Opposition shot with a spot on the pitch (module 'opp_shots', JJ 2026-12-13).
  // No player. x/y use the same normalised frame as ours (y from OUR goal),
  // so their shots sit near y = 0. A scored shot adds to their score.
  opp_shot: {
    label: 'Opposition shot',
    module: 'opp_shots',
    outcomes: {
      point: { label: 'Point', short: 'PT', shot: true, score: 'point' },
      two_point: { label: '2-pointer', short: '2PT', shot: true, score: 'two_point' },
      goal: { label: 'Goal', short: 'GOAL', shot: true, score: 'goal' },
      wide: { label: 'Wide', short: 'WIDE', shot: true },
      short: { label: 'Dropped short', short: 'SHORT', shot: true },
      blocked: { label: 'Blocked', short: 'BLK', shot: true }, // blocked or saved
    },
  },

  // Who won the throw-in at the start of a half (attack chains, JJ 2026-12-17).
  // Optional tap when the clock starts; stamped at 0:00 of the half.
  throw_in: {
    label: 'Throw-in',
    module: 'attack_chains',
    outcomes: {
      won: { label: 'Throw-in won', short: 'TI ✓' },
      lost: { label: 'Throw-in lost', short: 'TI ✗' },
    },
  },

  opp_score: {
    label: 'Opposition score',
    module: 'score',
    outcomes: {
      goal: { label: 'Goal', short: 'G', score: 'goal' },
      point: { label: 'Point', short: 'P', score: 'point' },
      two_point: { label: '2-pointer', short: '2P', score: 'two_point' },
    },
  },
});

export const TEAMS = ['ours', 'theirs'];

// How a turnover was won (attack chains trial, JJ 2026-12-17). Optional:
// a T/O won logs straight away; the type is a skippable tap after it.
// A T/O won = they had the ball and we got it (incl. their kick over the
// sideline, or a free they gave away in possession). A foul on us while we
// have the ball is NOT a turnover.
export const TURNOVER_HOW = Object.freeze({
  forced: { label: 'Tackle / block', short: 'Forced' },
  error: { label: 'Their error', short: 'Error' },
  free: { label: 'Free / sideline', short: 'Free/SL' },
});

// How we LOST the ball (JJ 2026-12-18): same optional tap, after a T/O lost
// (no attack) or an attack that ended in a turnover. Same field and CSV
// column as above; 'sideline' only exists here.
export const TURNOVER_LOST_HOW = Object.freeze({
  free: { label: 'Free given away', short: 'Free' },
  sideline: { label: 'Sideline', short: 'Sideline' },
  error: { label: 'Own error', short: 'Error' },
  forced: { label: 'Contact / tackle', short: 'Contact' },
});

// The buttons come in this order for won and lost alike, so a finger learns one place.
export const HOW_ORDER = Object.freeze(['free', 'sideline', 'error', 'forced']);

// Which "how" options an event can take (null = none).
export function howOptions(type, outcome) {
  if (type === 'turnover') return outcome === 'won' ? TURNOVER_HOW : outcome === 'lost' ? TURNOVER_LOST_HOW : null;
  if (type === 'attack' && outcome === 'turnover') return TURNOVER_LOST_HOW;
  return null;
}

export function howLabel(ev) {
  return (ev.how && howOptions(ev.type, ev.outcome)?.[ev.how]?.label) || null;
}

export function outcomeDef(type, outcome) {
  return EVENT_TYPES[type]?.outcomes[outcome] ?? null;
}

export function isShot(ev) {
  return ev.type === 'attack' && !!outcomeDef('attack', ev.outcome)?.shot;
}

export function isScore(ev) {
  return ev.type === 'attack' && !!outcomeDef('attack', ev.outcome)?.score;
}

export function isOppShot(ev) {
  return ev.type === 'opp_shot';
}

// An opposition score from either the +/- buttons or a logged shot.
// Returns { kind: 'goal'|'point'|'two_point', n: +1|-1 } or null.
export function oppScoreEntry(ev) {
  if (ev.type === 'opp_score') return { kind: ev.outcome, n: ev.delta };
  if (ev.type === 'opp_shot') {
    const kind = outcomeDef('opp_shot', ev.outcome)?.score;
    return kind ? { kind, n: 1 } : null;
  }
  return null;
}

// Kickout outcome from OUR point of view: did we end up with the ball?
export function kickoutWeWon(ev) {
  const won = outcomeDef('kickout', ev.outcome).won;
  return ev.team === 'ours' ? won : !won;
}

// Turn "we won / they won" (what the logger sees) into the stored outcome.
export function kickoutOutcome(team, weWon, contest) {
  if (contest === 'out') return 'lost_out';
  const kickerWon = team === 'ours' ? weWon : !weWon;
  return `${kickerWon ? 'won' : 'lost'}_${contest}`;
}

// Build a new event. Throws if the type or outcome is unknown,
// so a typo can never reach the stored log.
export function createEvent(fields, ctx) {
  const { type, outcome } = fields;
  if (!EVENT_TYPES[type]) throw new Error(`Unknown event type: ${type}`);
  if (!outcomeDef(type, outcome)) throw new Error(`Unknown outcome for ${type}: ${outcome}`);
  if ((type === 'kickout' || type === 'card') && !TEAMS.includes(fields.team)) throw new Error(`${type} needs team ours/theirs`);
  return {
    id: ctx.id,
    matchId: ctx.matchId,
    loggerId: ctx.loggerId ?? 'A',
    seq: ctx.seq,
    half: ctx.half,
    timeMs: ctx.timeMs,
    createdAt: ctx.now,
    type,
    outcome,
    team: type === 'opp_score' || type === 'opp_shot' ? 'theirs' : (fields.team ?? 'ours'),
    player: fields.player ?? null, // shirt number this match
    playerId: fields.playerId ?? null, // squad id, same player across matches
    x: fields.x ?? null,
    y: fields.y ?? null,
    offPlayer: fields.offPlayer ?? null,
    offPlayerId: fields.offPlayerId ?? null,
    fromFree: !!fields.fromFree,
    how: howOptions(type, outcome)?.[fields.how] ? fields.how : null, // turnovers only (won or lost)
    // Turnover with nobody to blame or credit (their stray kick, a free, a miskick
    // out): a real answer, not "Unsure" (someone did it, we don't know who).
    noPlayer: !!fields.noPlayer && !!howOptions(type, outcome),
    delta: type === 'opp_score' ? (fields.delta ?? 1) : null,
    deleted: false,
  };
}

// Details the end-of-half check should ask about. Flags only, never blocks.
export function missingDetails(ev, tracked = {}) {
  const missing = [];
  if (ev.deleted) return missing;
  if (ev.type === 'attack') {
    if (isShot(ev)) {
      if (ev.x == null) missing.push('spot on pitch');
      if (ev.player == null) missing.push('player');
    } else if (tracked.player_on_attacks !== false && ev.player == null && !ev.noPlayer) {
      missing.push('player');
    }
  }
  if ((ev.type === 'kickout' || ev.type === 'opp_shot') && ev.x == null) missing.push('spot on pitch');
  if (ev.type === 'card' && ev.team === 'ours' && ev.player == null) missing.push('player');
  if (ev.type === 'turnover' && ev.player == null && !ev.noPlayer) missing.push('player');
  return missing;
}

// names: { us, them } so lists read "MSP KO" / "Kilmacud KO".
export function describe(ev, names = { us: 'Us', them: 'Opp' }) {
  const def = outcomeDef(ev.type, ev.outcome);
  if (ev.type === 'kickout') return `${ev.team === 'ours' ? names.us : names.them} KO: ${def.label.toLowerCase()}`;
  if (ev.type === 'sub' || ev.type === 'turnover' || ev.type === 'throw_in') return def.label;
  if (ev.type === 'card') return `${ev.team === 'ours' ? names.us : names.them} ${def.label.toLowerCase()}`;
  if (ev.type === 'opp_score') return `${names.them} ${def.label.toLowerCase()} ${ev.delta > 0 ? '+' : '−'}`;
  if (ev.type === 'opp_shot') return `${names.them} ${def.label.toLowerCase()}${ev.fromFree ? ' (free)' : ''}`;
  return `${def.label}${ev.fromFree ? ' (free)' : ''}`;
}
