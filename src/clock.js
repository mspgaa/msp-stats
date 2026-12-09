// Match clock, stored as timestamps so it survives the app closing.
// elapsed = time banked before the last start + (now - startedAt) while running.
// Every function takes `now` so it can be tested without waiting.

import { CONFIG } from './config.js';

export const HALVES = [
  { half: 1, label: '1st half' },
  { half: 2, label: '2nd half' },
  { half: 3, label: 'ET 1st' },
  { half: 4, label: 'ET 2nd' },
];

export function newClock() {
  return { half: 1, runningSince: null, bankedMs: 0 };
}

export function isRunning(c) {
  return c.runningSince != null;
}

export function elapsedMs(c, now) {
  return Math.max(0, c.bankedMs + (isRunning(c) ? now - c.runningSince : 0));
}

export function start(c, now) {
  return isRunning(c) ? c : { ...c, runningSince: now };
}

export function stop(c, now) {
  return isRunning(c) ? { ...c, bankedMs: elapsedMs(c, now), runningSince: null } : c;
}

// ±1 minute to match the referee's watch.
export function nudge(c, deltaMs, now) {
  const target = Math.max(0, elapsedMs(c, now) + deltaMs);
  return { ...c, bankedMs: target - (isRunning(c) ? now - c.runningSince : 0) };
}

// Call on a stopped clock. played remembers how long each half really
// lasted (with added time), so a sin bin can run on across half time.
export function nextHalf(c) {
  return { half: Math.min(c.half + 1, HALVES.length), runningSince: null, bankedMs: 0, played: { ...(c.played ?? {}), [c.half]: c.bankedMs } };
}

// Full time: remember how long the last half ran (the clock is stopped).
export function endMatch(c) {
  return { ...c, played: { ...(c.played ?? {}), [c.half]: c.bankedMs } };
}

// Match time from throw-in to (half, timeMs): earlier halves as played
// (or their normal length if unknown) plus the time into this half.
export function matchMs(half, timeMs, played = {}, cfg = CONFIG) {
  let total = timeMs;
  for (let h = 1; h < half; h++) total += played?.[h] ?? halfLengthMs(h, cfg);
  return total;
}

export function halfLabel(half) {
  return HALVES.find((h) => h.half === half)?.label ?? `Half ${half}`;
}

export function halfLengthMs(half, cfg = CONFIG) {
  return (half <= 2 ? cfg.HALF_LENGTH_MIN : cfg.EXTRA_TIME_HALF_MIN) * 60000;
}

// "23:15", or "35:00 +2:10" once past the end of the half.
export function formatClock(ms, half, cfg = CONFIG) {
  const len = halfLengthMs(half, cfg);
  const fmt = (t) => {
    const s = Math.floor(t / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  return ms > len ? `${fmt(len)} +${fmt(ms - len)}` : fmt(ms);
}

// The clock on screen counts DOWN from the half length (35:00 -> 0:00),
// then shows added time as a minus: "-1:23".
export function formatCountdown(ms, half, cfg = CONFIG) {
  const left = halfLengthMs(half, cfg) - ms;
  const s = Math.floor(Math.abs(left) / 1000);
  const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return left < 0 ? `-${t}` : t;
}

// Minute shown in lists and the CSV, e.g. 23 or "35+2".
export function matchMinute(ms) {
  return Math.floor(ms / 60000);
}

// Match time since an event happened (e.g. the last score), counting
// across half time: the rest of that half, any full halves since, and
// the time so far in this half. Null if there's no event.
export function msSince(ev, c, now, cfg = CONFIG, played = c.played) {
  if (!ev) return null;
  const current = elapsedMs(c, now);
  if (ev.half === c.half) return Math.max(0, current - ev.timeMs);
  const len = (h) => played?.[h] ?? halfLengthMs(h, cfg);
  let total = Math.max(0, len(ev.half) - ev.timeMs) + current;
  for (let h = ev.half + 1; h < c.half; h++) total += len(h);
  return total;
}

export function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// "Still logging?" nudge: true when the clock is running and nothing has
// happened (event logged, clock started, nudge dismissed) for idleMin.
export function idleNudgeDue(c, lastActivityAt, now, cfg = CONFIG) {
  return isRunning(c) && lastActivityAt != null && now - lastActivityAt >= cfg.IDLE_PROMPT_MIN * 60000;
}
