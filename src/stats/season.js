// Season totals across saved matches (light: totals and percentages only;
// trends over time live in the laptop script).

import { CONFIG } from '../config.js';
import { activeEvents } from '../log.js';
import { isScore, kickoutWeWon, outcomeDef } from '../events.js';
import { ourScore, oppScore } from './score.js';
import { attackSummary } from './attacks.js';
import { shotSummary } from './shots.js';
import { kickoutSummary } from './kickouts.js';
import { trusted } from './trusted.js';
import { ZONE_DEPTHS, ZONE_WIDTHS } from '../pitch.js';
import { ratio } from './util.js';

// One match -> a one-line result.
export function matchResult(meta, log, cfg = CONFIG) {
  const us = ourScore(log, cfg);
  const them = oppScore(log, cfg);
  const result = us.total > them.total ? 'W' : us.total < them.total ? 'L' : 'D';
  return { us, them, result };
}

// The seasons there are matches for, newest first: ['2028', '2027'].
export const seasonYear = (meta) => (/^\d{4}/.exec(meta.date ?? '')?.[0] ?? String(new Date(meta.createdAt || 0).getFullYear()));
export const seasonYears = (metas) => [...new Set(metas.map(seasonYear))].sort().reverse();

const oneDecimal = (n, games) => (games ? Math.round((n / games) * 10) / 10 : null);

// matches: [{ meta, log }]. names: playerId -> display name.
// Scores count everything; percentages leave out "not confident" halves.
export function seasonSummary(matches, names = new Map(), cfg = CONFIG) {
  const out = {
    played: matches.length, won: 0, drawn: 0, lost: 0,
    for: { goals: 0, points: 0, total: 0 }, against: { goals: 0, points: 0, total: 0 },
  };
  const scorers = new Map();
  for (const { meta, log } of matches) {
    const r = matchResult(meta, log, cfg);
    out[{ W: 'won', D: 'drawn', L: 'lost' }[r.result]] += 1;
    for (const k of ['goals', 'points', 'total']) { out.for[k] += r.us[k]; out.against[k] += r.them[k]; }
    for (const ev of activeEvents(log).filter(isScore)) {
      const def = outcomeDef('attack', ev.outcome);
      const key = ev.playerId ?? (ev.player != null ? `#${ev.player}` : null);
      if (!key) continue;
      const s = scorers.get(key) ?? { key, name: names.get(ev.playerId) ?? (ev.player != null ? `#${ev.player}` : '?'), goals: 0, points: 0, total: 0 };
      if (def.score === 'goal') s.goals += 1; else s.points += cfg.SCORE_VALUES[def.score];
      s.total += cfg.SCORE_VALUES[def.score];
      scorers.set(key, s);
    }
  }
  // The same functions as the match reports, over every match's events together.
  const T = Object.fromEntries(['attacks', 'shots', 'kickouts_ours', 'kickouts_theirs'].map((k) => [k, trusted(matches, k)]));
  const attacks = attackSummary(T.attacks.log);
  const shots = shotSummary(T.shots.log);
  const ours = kickoutSummary(T.kickouts_ours.log, 'ours', 'all', cfg);
  const theirs = kickoutSummary(T.kickouts_theirs.log, 'theirs', 'all', cfg);
  const length = (d) => {
    const cells = ZONE_WIDTHS.map((w) => ours.zones[`${d}-${w}`]);
    return ratio(cells.reduce((n, c) => n + c.kept, 0), cells.reduce((n, c) => n + c.total, 0));
  };
  const breaks = [...T.kickouts_ours.log, ...T.kickouts_theirs.log].filter((ev) => outcomeDef('kickout', ev.outcome).contest === 'break');
  // Attacks a game: only whole matches, half a match would drag it down.
  const whole = T.attacks.matches.filter((m, i) => m.log.length === activeEvents(matches[i].log).filter((ev) => ev.type === 'attack').length);
  return {
    ...out,
    scoredPerGame: oneDecimal(out.for.total, out.played),
    concededPerGame: oneDecimal(out.against.total, out.played),
    conversion: attacks.conversion,
    noShot: ratio(attacks.noShot, attacks.attacks),
    shooting: shots.all,
    fromPlay: shots.fromPlay,
    fromFree: shots.fromFree,
    kickoutsKept: ours.kept,
    keptByLength: Object.fromEntries(ZONE_DEPTHS.map((d) => [d, length(d)])),
    theirKickoutsWon: theirs.weWon,
    breaksWon: ratio(breaks.filter(kickoutWeWon).length, breaks.length),
    attacksPerGame: oneDecimal(whole.reduce((n, m) => n + m.log.length, 0), whole.length),
    left: Object.fromEntries(Object.entries(T).map(([k, t]) => [k, t.left])),
    scorers: [...scorers.values()].sort((a, b) => b.total - a.total || b.goals - a.goals).slice(0, 10),
  };
}

// The last 3 matches beside every one before them. matches: newest first.
// Null with too few matches to say anything.
export const LAST_N = 3;
export function lastAndEarlier(matches, cfg = CONFIG) {
  if (matches.length <= LAST_N) return null;
  return { last: seasonSummary(matches.slice(0, LAST_N), new Map(), cfg), earlier: seasonSummary(matches.slice(LAST_N), new Map(), cfg), earlierN: matches.length - LAST_N };
}
