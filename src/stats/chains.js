// Attack chains module (optional, off by default; JJ trial 2026-12-17).
// How each attack STARTED (how we got the ball) and how it ENDED.
//
// Nothing extra is tapped: the start is worked out from the event log.
// Going through the match in order, we remember the last time we won the ball:
//   our kickout we kept       -> 'ko_ours'
//   their kickout we won      -> 'ko_theirs'
//   turnover won              -> 'turnover'
//   start of each half        -> 'throw_in' (unless a throw-in lost was tapped)
// and forget it when they get the ball (kickout lost, turnover lost, they
// shoot or score). The next attack takes that start; then it is used up.
// An attack with nothing remembered gets 'unknown' ("start not logged"),
// usually a turnover won that wasn't logged. It is never guessed.

import { activeEvents, sortEvents, filterByHalf } from '../log.js';
import { kickoutWeWon, isScore, isShot, oppScoreEntry, TURNOVER_HOW } from '../events.js';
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

// Map of attack event id -> { start, from }: start id, and the event that
// won us the ball (null for a throw-in or unknown). Needs every half in order,
// but starts reset each half, so one half's events also work.
export function attackChainStarts(log) {
  const starts = new Map();
  let pending = null;
  let from = null;
  let half = null;
  const set = (p, ev = null) => { pending = p; from = ev; };
  for (const ev of sortEvents(activeEvents(log))) {
    if (ev.half !== half) { half = ev.half; set('throw_in'); }
    if (ev.type === 'kickout') {
      set(kickoutWeWon(ev) ? (ev.team === 'ours' ? 'ko_ours' : 'ko_theirs') : null, ev);
    } else if (ev.type === 'turnover') {
      set(ev.outcome === 'won' ? 'turnover' : null, ev);
    } else if (ev.type === 'throw_in') {
      // Tapped: replaces the "start of half = throw-in" default.
      set(ev.outcome === 'won' ? 'throw_in' : null, ev);
    } else if (ev.type === 'opp_shot' || (ev.type === 'opp_score' && (oppScoreEntry(ev)?.n ?? 0) > 0)) {
      set(null);
    } else if (ev.type === 'attack') {
      starts.set(ev.id, { start: pending ?? 'unknown', from: pending ? from : null });
      set(null);
    }
  }
  return starts;
}

// Map of attack event id -> start id.
export function attackStarts(log) {
  return new Map([...attackChainStarts(log)].map(([id, c]) => [id, c.start]));
}

function startRow(base, attacks) {
  const ends = { score: 0, miss: 0, turnover: 0 };
  for (const ev of attacks) ends[chainEnd(ev)] += 1;
  return { ...base, attacks: attacks.length, ...ends, conversion: ratio(ends.score, attacks.length) };
}

// Per start: attacks, how they ended, and conversion = scores / attacks.
// byHow: the turnover-won starts split by how the ball was won.
export function chainSummary(log, half = 'all') {
  const starts = attackChainStarts(log);
  const attacks = filterByHalf(activeEvents(log), half).filter((ev) => ev.type === 'attack');
  const rows = CHAIN_STARTS.map((s) => startRow(s, attacks.filter((ev) => starts.get(ev.id)?.start === s.id)));
  const fromTo = attacks.filter((ev) => starts.get(ev.id)?.start === 'turnover');
  const byHow = [...Object.entries(TURNOVER_HOW).map(([id, h]) => ({ id, label: h.label })), { id: 'unset', label: 'Reason not recorded' }]
    .map((h) => startRow(h, fromTo.filter((ev) => (starts.get(ev.id).from?.how ?? 'unset') === h.id)));
  const known = attacks.length - rows.find((r) => r.id === 'unknown').attacks;
  return {
    rows,
    byHow,
    attacks: attacks.length,
    // Share of attacks whose start we know: if this is low, the table can't be trusted.
    known: ratio(known, attacks.length),
  };
}
