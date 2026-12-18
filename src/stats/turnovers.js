// Turnovers module (optional, off by default).
// Lost = an attack that ended in a turnover + a turnover lost outside an attack.
// Won = a turnover won (we got the ball back). Players only, no spot.

import { activeEvents } from '../log.js';
import { TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';

export function turnoversLost(events) {
  return activeEvents(events).filter((ev) => (ev.type === 'attack' && ev.outcome === 'turnover') || (ev.type === 'turnover' && ev.outcome === 'lost'));
}

export function turnoversWon(events) {
  return activeEvents(events).filter((ev) => ev.type === 'turnover' && ev.outcome === 'won');
}

// Half-time view item 4: balance (won − lost) and the player losing the most.
export function turnoverSummary(events) {
  const lost = turnoversLost(events);
  const won = turnoversWon(events);
  const byPlayer = new Map();
  for (const ev of lost) if (ev.player != null) byPlayer.set(ev.player, (byPlayer.get(ev.player) ?? 0) + 1);
  let mostLost = null;
  for (const [player, n] of byPlayer) if (!mostLost || n > mostLost.n || (n === mostLost.n && player < mostLost.player)) mostLost = { player, n };
  return { won: won.length, lost: lost.length, balance: won.length - lost.length, mostLost, lostHow: howCounts(lost, TURNOVER_LOST_HOW), wonHow: howCounts(won, TURNOVER_HOW) };
}

// How the ball was lost / won (optional tap): count per type + 'unset' (not tapped).
export function howCounts(evs, opts) {
  const out = Object.fromEntries([...Object.keys(opts), 'unset'].map((k) => [k, 0]));
  for (const ev of evs) out[opts[ev.how] ? ev.how : 'unset'] += 1;
  return out;
}
