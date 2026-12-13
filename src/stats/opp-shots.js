// Opposition shots module (JJ, 2026-12-13): where they shot from, scores and
// wides. No player. Their shots are stored in our normalised frame (near
// y = 0, our goal). mirrored() turns them round so they read like our own
// shots (their target goal at the far end), for maps and distances.

import { CONFIG } from '../config.js';
import { activeEvents, filterByHalf } from '../log.js';
import { outcomeDef } from '../events.js';
import { ratio } from './util.js';

export const oppShotScored = (ev) => !!outcomeDef('opp_shot', ev.outcome)?.score;

export function mirrored(ev, cfg = CONFIG) {
  if (ev.x == null) return { ...ev };
  return { ...ev, x: cfg.PITCH.widthM - ev.x, y: cfg.PITCH.lengthM - ev.y };
}

// filters: { half, source: 'all'|'play'|'free' }. Raw coords (not mirrored).
export function oppShotList(log, filters = {}) {
  let shots = filterByHalf(activeEvents(log), filters.half).filter((ev) => ev.type === 'opp_shot');
  if (filters.source === 'play') shots = shots.filter((ev) => !ev.fromFree);
  if (filters.source === 'free') shots = shots.filter((ev) => ev.fromFree);
  return shots.map((ev) => ({ ...ev, scored: oppShotScored(ev) }));
}

export function oppShotSummary(log, half = 'all') {
  const shots = oppShotList(log, { half });
  const acc = (s) => ratio(s.filter(oppShotScored).length, s.length);
  const count = (o) => shots.filter((s) => s.outcome === o).length;
  return {
    shots: shots.length,
    all: acc(shots),
    fromPlay: acc(shots.filter((s) => !s.fromFree)),
    fromFree: acc(shots.filter((s) => s.fromFree)),
    wides: count('wide'),
    short: count('short'),
    blocked: count('blocked'),
  };
}
