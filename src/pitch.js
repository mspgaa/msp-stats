// Pitch geometry, all in metres.
// Stored positions are normalised so we ALWAYS attack the same way:
//   y = distance from OUR goal line (0) to THEIR goal line (pitch length)
//   x = distance from the left touchline, facing their goal (0 .. width)
// That way shot maps from every match overlay, whatever end we played.

import { CONFIG, longStartM } from './config.js';

export function clampToPitch(x, y, cfg = CONFIG) {
  const { lengthM, widthM } = cfg.PITCH;
  return { x: Math.min(widthM, Math.max(0, x)), y: Math.min(lengthM, Math.max(0, y)) };
}

// Screen view: pitch drawn sideways. dir 'right' = we attack to the right.
// View coords are metres too: vx along the length, vy across the width.
export function toView(x, y, dir, cfg = CONFIG) {
  const { lengthM, widthM } = cfg.PITCH;
  return dir === 'right' ? { vx: y, vy: x } : { vx: lengthM - y, vy: widthM - x };
}

export function fromView(vx, vy, dir, cfg = CONFIG) {
  const { lengthM, widthM } = cfg.PITCH;
  const p = dir === 'right' ? { x: vy, y: vx } : { x: widthM - vy, y: lengthM - vx };
  return clampToPitch(p.x, p.y, cfg);
}

// Distance from the centre of THEIR goal (the one we shoot at).
export function distanceToGoal(x, y, cfg = CONFIG) {
  const { lengthM, widthM } = cfg.PITCH;
  return Math.hypot(x - widthM / 2, lengthM - y);
}

export function beyondTwoPointArc(x, y, cfg = CONFIG) {
  return distanceToGoal(x, y, cfg) >= cfg.TWO_POINT_ARC_M;
}

// Does the spot fit the score? A 2-pointer inside the arc, or a point from play
// outside it, is probably a wrong button or a wrong spot. Only ever asked,
// never changed. Spots within a metre of the arc are too close to call.
export function arcDoubt(ev, cfg = CONFIG) {
  if (ev.x == null || (ev.type !== 'attack' && ev.type !== 'opp_shot')) return null;
  const { lengthM, widthM } = cfg.PITCH;
  const m = ev.type === 'opp_shot' ? distanceToGoal(widthM - ev.x, lengthM - ev.y, cfg) : distanceToGoal(ev.x, ev.y, cfg);
  if (ev.outcome === 'two_point' && m < cfg.TWO_POINT_ARC_M - 1) return 'Inside the arc?';
  if (ev.outcome === 'point' && !ev.fromFree && m > cfg.TWO_POINT_ARC_M + 1) return 'Outside the arc?';
  return null;
}

// A shot spot tapped at the wrong end (JJ, 2026-12-14). team 'ours' shoots at
// y = length, 'theirs' at y = 0. A spot more than SHOT_MAX_M from that end line
// is in the shooter's own half: nobody shoots from there, so the logger tapped
// the wrong end. Turn it round (same as reading the pitch the other way).
export function shotSpotFix(x, y, team, cfg = CONFIG) {
  if (x == null || y == null) return { x, y, flipped: false };
  const { lengthM, widthM } = cfg.PITCH;
  const fromEnd = team === 'theirs' ? y : lengthM - y;
  if (fromEnd <= cfg.SHOT_MAX_M) return { x, y, flipped: false };
  return { x: widthM - x, y: lengthM - y, flipped: true };
}

// Kickout zone, measured from the KICKING team's goal line, as the
// kicking team faces up the pitch. team: 'ours' or 'theirs'.
// Returns { depth: 'short'|'mid'|'long', width: 'left'|'centre'|'right' }.
export function kickoutZone(x, y, team, cfg = CONFIG) {
  if (x == null || y == null) return null;
  const { lengthM, widthM } = cfg.PITCH;
  const dist = team === 'ours' ? y : lengthM - y;
  const across = team === 'ours' ? x : widthM - x;
  const depth = dist < cfg.KICKOUT.midStartM ? 'short' : dist < longStartM(cfg) ? 'mid' : 'long';
  const third = Math.min(2, Math.floor((across / widthM) * 3));
  return { depth, width: ['left', 'centre', 'right'][third] };
}

export const ZONE_DEPTHS = ['short', 'mid', 'long'];
export const ZONE_WIDTHS = ['left', 'centre', 'right'];
