// Attack chains module (optional, off by default; JJ trial 2026-12-17).
// How each attack STARTED (how we got the ball) and how it ENDED.
//
// Nothing extra is tapped: the start is worked out from the event log.
// Going through the match in order, we remember the last time we won the ball:
//   our kickout we kept       -> 'ko_ours'
//   their kickout we won      -> 'ko_theirs'
//   turnover won              -> 'turnover'
//   start of each half        -> 'throw_in'
// and forget it when they get the ball (kickout lost, turnover lost, they
// shoot or score). The next attack takes that start; then it is used up.
// An attack with nothing remembered gets 'unknown' ("start not logged"),
// usually a turnover won that wasn't logged. It is never guessed.

import { activeEvents, sortEvents, filterByHalf } from '../log.js';
import { kickoutWeWon, isScore, isShot, oppScoreEntry } from '../events.js';
import { ratio } from './util.js';

export const CHAIN_STARTS = Object.freeze([
  { id: 'ko_ours', label: 'Our kickout kept' },
  { id: 'ko_theirs', label: 'Their kickout won' },
  { id: 'turnover', label: 'Turnover won' },
  { id: 'throw_in', label: 'Throw-in' },
  { id: 'unknown', label: 'Start not logged' },
]);

// The end of an attack, in three groups: score / missed shot / turnover.
export function chainEnd(ev) {
  if (isScore(ev)) return 'score';
  if (isShot(ev)) return 'miss';
  return 'turnover';
}

// Map of attack event id -> start id, for the whole match (needs every half,
// so call it on the full log, not one half).
export function attackStarts(log) {
  const starts = new Map();
  let pending = null;
  let half = null;
  for (const ev of sortEvents(activeEvents(log))) {
    if (ev.half !== half) { half = ev.half; pending = 'throw_in'; }
    if (ev.type === 'kickout') {
      pending = kickoutWeWon(ev) ? (ev.team === 'ours' ? 'ko_ours' : 'ko_theirs') : null;
    } else if (ev.type === 'turnover') {
      pending = ev.outcome === 'won' ? 'turnover' : null;
    } else if (ev.type === 'opp_shot' || (ev.type === 'opp_score' && (oppScoreEntry(ev)?.n ?? 0) > 0)) {
      pending = null;
    } else if (ev.type === 'attack') {
      starts.set(ev.id, pending ?? 'unknown');
      pending = null;
    }
  }
  return starts;
}

// Per start: attacks, how they ended, and conversion = scores / attacks.
export function chainSummary(log, half = 'all') {
  const starts = attackStarts(log);
  const attacks = filterByHalf(activeEvents(log), half).filter((ev) => ev.type === 'attack');
  const rows = CHAIN_STARTS.map((s) => {
    const mine = attacks.filter((ev) => starts.get(ev.id) === s.id);
    const ends = { score: 0, miss: 0, turnover: 0 };
    for (const ev of mine) ends[chainEnd(ev)] += 1;
    return { ...s, attacks: mine.length, ...ends, conversion: ratio(ends.score, mine.length) };
  });
  const known = attacks.length - rows.find((r) => r.id === 'unknown').attacks;
  return {
    rows,
    attacks: attacks.length,
    // Share of attacks whose start we know: if this is low, the table can't be trusted.
    known: ratio(known, attacks.length),
  };
}
