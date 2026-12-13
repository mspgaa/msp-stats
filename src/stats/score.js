// Scoreboard, rebuilt from the event log every time.

import { CONFIG } from '../config.js';
import { activeEvents } from '../log.js';
import { outcomeDef, oppScoreEntry } from '../events.js';

function tally(entries, cfg) {
  let goals = 0;
  let points = 0; // GAA style: 2-pointers count as 2 in the points column
  for (const { kind, n } of entries) {
    if (kind === 'goal') goals += n;
    else points += n * cfg.SCORE_VALUES[kind];
  }
  return { goals, points, total: goals * cfg.SCORE_VALUES.goal + points };
}

export function ourScore(log, cfg = CONFIG) {
  const entries = activeEvents(log)
    .filter((ev) => ev.type === 'attack')
    .map((ev) => outcomeDef('attack', ev.outcome).score)
    .filter(Boolean)
    .map((kind) => ({ kind, n: 1 }));
  return tally(entries, cfg);
}

export function oppScore(log, cfg = CONFIG) {
  // +/- buttons and scored opposition shots both count.
  const entries = activeEvents(log).map(oppScoreEntry).filter(Boolean);
  const s = tally(entries, cfg);
  // The − buttons can't take a score below zero.
  const goals = Math.max(0, s.goals);
  const points = Math.max(0, s.points);
  return { goals, points, total: goals * cfg.SCORE_VALUES.goal + points };
}

// "1-08 (11)"
export function formatScore(s) {
  return `${s.goals}-${String(s.points).padStart(2, '0')} (${s.total})`;
}

// The most recent score by a team ('ours' or 'theirs'), or null.
// For the opposition only + button presses count (a − is a correction).
export function lastScore(log, team) {
  const scores = activeEvents(log).filter((ev) => (team === 'ours'
    ? ev.type === 'attack' && outcomeDef('attack', ev.outcome).score
    : (oppScoreEntry(ev)?.n ?? 0) > 0));
  return scores.reduce((best, ev) => (!best || ev.half > best.half || (ev.half === best.half && ev.timeMs >= best.timeMs) ? ev : best), null);
}
