// Cards module: who is in the sin bin or sent off, and how many men each
// team has on the pitch at any moment. Pure: log in, numbers out.

import { CONFIG } from '../config.js';
import { activeEvents, sortEvents } from '../log.js';
import { matchMs } from '../clock.js';

const who = (ev) => ev.playerId ?? (ev.player != null ? `#${ev.player}` : `card-${ev.id}`);

// State at (half, timeMs). played = clock.played (real length of past halves).
// Returns { ours, theirs }, each { binned: [{ ev, leftMs }], off: [ev], men, counts }.
export function cardState(log, half, timeMs, played = {}, cfg = CONFIG) {
  const now = matchMs(half, timeMs, played, cfg);
  const binMs = cfg.SIN_BIN_MIN * 60000;
  const out = {};
  for (const team of ['ours', 'theirs']) {
    const cards = sortEvents(activeEvents(log))
      .filter((ev) => ev.type === 'card' && ev.team === team && matchMs(ev.half, ev.timeMs, played, cfg) <= now);
    const off = cards.filter((ev) => ev.outcome === 'red');
    const offIds = new Set(off.map(who));
    const binned = cards
      .filter((ev) => cfg.SIN_BIN_CARDS.includes(ev.outcome) && !offIds.has(who(ev)))
      .map((ev) => ({ ev, leftMs: binMs - (now - matchMs(ev.half, ev.timeMs, played, cfg)) }))
      .filter((b) => b.leftMs > 0);
    const counts = { yellow: 0, black: 0, red: 0 };
    for (const ev of cards) counts[ev.outcome] += 1;
    out[team] = { binned, off, men: Math.max(0, cfg.PLAYERS_ON_PITCH - binned.length - off.length), counts };
  }
  return out;
}

// Men on the pitch when an event happened: { us, them }.
// A card counts from its own moment, so the card event itself shows the drop.
export function menAt(log, ev, played = {}, cfg = CONFIG) {
  const s = cardState(log, ev.half, ev.timeMs, played, cfg);
  return { us: s.ours.men, them: s.theirs.men };
}

// Card counts for a set of events (e.g. one half): { ours: {yellow,black,red}, theirs: {...} }
export function cardCounts(events) {
  const c = { ours: { yellow: 0, black: 0, red: 0 }, theirs: { yellow: 0, black: 0, red: 0 } };
  for (const ev of activeEvents(events)) if (ev.type === 'card') c[ev.team][ev.outcome] += 1;
  return c;
}
