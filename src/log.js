// The event log is the single source of truth.
// These functions never change the log in place: they return a new one.
// Deleting is a soft delete (deleted: true) so nothing is ever truly lost.

import { howOptions } from './events.js';

export function appendEvent(log, ev) {
  return [...log, ev];
}

export function updateEvent(log, id, patch, now) {
  return log.map((ev) => {
    if (ev.id !== id) return ev;
    const next = { ...ev, ...patch, editedAt: now };
    // A turnover "how" only stays if it still fits (e.g. outcome changed won -> lost).
    if (next.how && !howOptions(next.type, next.outcome)?.[next.how]) next.how = null;
    if (next.player != null || !howOptions(next.type, next.outcome)) next.noPlayer = false; // a player, or no longer a turnover
    return next;
  });
}

export function deleteEvent(log, id, now) {
  return updateEvent(log, id, { deleted: true }, now);
}

export function activeEvents(log) {
  return log.filter((ev) => !ev.deleted);
}

// Match order: half, then the order they were tapped. Not the match time:
// moving the clock back to match the referee would put later events first and
// mix up subs, attack numbers and chains. So correcting an event's minute
// moves it on the timeline and in "14'" labels, never in this order.
export function sortEvents(events) {
  return [...events].sort((a, b) => a.half - b.half || a.seq - b.seq);
}

// Did a come before b in the match? (same rule as sortEvents)
export function isBefore(a, b) {
  return a.half < b.half || (a.half === b.half && a.seq < b.seq);
}

// Correct an event's minute. lastMs = how far that half has got.
export function shiftTime(ev, deltaMs, lastMs) {
  return { timeMs: Math.min(Math.max(lastMs, ev.timeMs), Math.max(0, ev.timeMs + deltaMs)) };
}

// Put an event in another half. It becomes the first or last thing in that
// half (the tap order says so), so its time goes to the start or the end.
export function moveToHalf(ev, half, lastMs) {
  if (half === ev.half) return {};
  return { half, timeMs: half > ev.half ? 0 : lastMs };
}

export function lastActive(log) {
  const active = activeEvents(log);
  return active.reduce((best, ev) => (!best || ev.seq > best.seq ? ev : best), null);
}

// Two kickouts by the same team with no play between them (subs and cards
// don't count) is almost always a double log (Oola, 2026-12-13). Returns the
// earlier kickout, or null.
const PLAY_TYPES = new Set(['attack', 'opp_shot', 'turnover', 'opp_score', 'kickout']);
export function repeatKickout(log, team) {
  const last = activeEvents(log).filter((e) => PLAY_TYPES.has(e.type))
    .reduce((best, ev) => (!best || ev.seq > best.seq ? ev : best), null);
  return last && last.type === 'kickout' && last.team === team ? last : null;
}

export function nextSeq(log) {
  return log.reduce((m, ev) => Math.max(m, ev.seq), 0) + 1;
}

// Attack numbers are worked out from the log, never stored,
// so deleting or editing an attack can't leave gaps or duplicates.
// Returns a Map of event id -> attack number (1, 2, 3...).
export function attackNumbers(log) {
  const map = new Map();
  sortEvents(activeEvents(log))
    .filter((ev) => ev.type === 'attack')
    .forEach((ev, i) => map.set(ev.id, i + 1));
  return map;
}

export function filterByHalf(events, half) {
  return half == null || half === 'all' ? events : events.filter((ev) => ev.half === Number(half));
}
