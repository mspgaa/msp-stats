// "Not confident" flags: any stat can be marked unreliable for a half.
// The data is kept, never deleted; the flag goes in the match files so the
// laptop script can leave it out of trends by default.
// Stored on the match as unreliable: { statId: [half, ...] }.

import { CONFIG } from './config.js';
import { isShot } from './events.js';

export const FLAG_STATS = Object.freeze([
  { id: 'attacks', label: 'Attacks' },
  { id: 'shots', label: 'Shots' },
  { id: 'kickouts_ours', label: `${CONFIG.TEAM_NAME} kickouts`, tracked: 'kickouts_ours' },
  { id: 'kickouts_theirs', label: 'Their kickouts', tracked: 'kickouts_theirs' },
  { id: 'opp_shots', label: 'Their shots', tracked: 'opp_shots', optIn: true },
  { id: 'turnovers', label: 'Turnovers', tracked: 'turnovers', optIn: true },
  { id: 'cards', label: 'Cards' },
]);

// Only stats that were tracked this match can be flagged.
export function flaggableStats(tracked = {}) {
  return FLAG_STATS.filter((s) => !s.tracked || (s.optIn ? !!tracked[s.tracked] : tracked[s.tracked] !== false));
}

export function isFlagged(unreliable, stat, half) {
  return !!unreliable?.[stat]?.includes(Number(half));
}

// Returns a new object (the match info is never changed in place).
export function toggleFlag(unreliable = {}, stat, half) {
  const h = Number(half);
  const cur = unreliable[stat] ?? [];
  const next = cur.includes(h) ? cur.filter((x) => x !== h) : [...cur, h].sort((a, b) => a - b);
  const out = { ...unreliable, [stat]: next };
  if (!next.length) delete out[stat];
  return out;
}

// Which flaggable stats an event feeds.
export function eventStats(ev) {
  if (ev.type === 'attack') return isShot(ev) ? ['attacks', 'shots'] : ['attacks'];
  if (ev.type === 'kickout') return [ev.team === 'ours' ? 'kickouts_ours' : 'kickouts_theirs'];
  if (ev.type === 'card') return ['cards'];
  if (ev.type === 'turnover') return ['turnovers'];
  if (ev.type === 'opp_shot') return ['opp_shots'];
  return [];
}

export function eventUnreliable(ev, unreliable) {
  return eventStats(ev).some((s) => isFlagged(unreliable, s, ev.half));
}

// "MSP kickouts (1st), Shots (2nd)" for notes on screen and in reports.
export function flagSummary(unreliable, halfLabel = (h) => String(h)) {
  return FLAG_STATS.filter((s) => unreliable?.[s.id]?.length)
    .map((s) => `${s.label} (${unreliable[s.id].map(halfLabel).join(', ')})`).join(', ');
}
