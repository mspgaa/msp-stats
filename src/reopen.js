// Back into a finished match: "Reopen match" on a past match.

import { activeEvents } from './log.js';

// The match goes back to being in progress with the clock STOPPED where the
// last half ended. Imported matches only know how long each half ran, so the
// clock is rebuilt from that, or from the last event.
export function reopenMatch(meta, log, now) {
  const c = meta.clock ?? {};
  const evs = activeEvents(log);
  const half = evs.reduce((h, ev) => Math.max(h, ev.half ?? 1), c.half ?? 1);
  const last = evs.reduce((t, ev) => (ev.half === half ? Math.max(t, ev.timeMs ?? 0) : t), 0);
  const { [half]: ran, ...played } = c.played ?? {};
  const bankedMs = Math.max((half === c.half && c.bankedMs) || ran || 0, last);
  return { ...meta, status: 'live', changedAt: now, clock: { ...c, half, runningSince: null, bankedMs, played } };
}

// Changes to a finished match's details. Returns { problem } or { meta }.
export function editDetails(meta, d, now) {
  const opposition = String(d.opposition ?? '').trim().replace(/\s+/g, ' ');
  if (!opposition) return { problem: 'Opposition can\'t be blank.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date ?? '')) return { problem: 'Pick a date.' };
  return { meta: { ...meta, opposition, date: d.date, venue: String(d.venue ?? '').trim().replace(/\s+/g, ' '), competition: d.competition || meta.competition, changedAt: now } };
}
