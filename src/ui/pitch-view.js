// Draws the pitch and markers as SVG. Everything is in metres.
// Markings are drawn in normalised coords inside a group whose transform
// handles which way we're attacking; text is placed outside the group
// so it never appears mirrored.

import { CONFIG, longStartM } from '../config.js';
import { fromView, toView, ZONE_DEPTHS, ZONE_WIDTHS } from '../pitch.js';
import { kickoutWeWon, outcomeDef } from '../events.js';

const NS = 'http://www.w3.org/2000/svg';
const M = 4; // margin around the pitch, metres

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
}

function transformFor(dir, cfg) {
  const { lengthM: L, widthM: W } = cfg.PITCH;
  return dir === 'right' ? 'matrix(0,1,1,0,0,0)' : `matrix(0,-1,-1,0,${L},${W})`;
}

let pitchCount = 0;

function markings(g, cfg, clipId) {
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const line = (y, cls = 'line') => el('line', { x1: 0, y1: y, x2: W, y2: y, class: cls }, g);
  el('rect', { x: 0, y: 0, width: W, height: L, class: 'turf' }, g);
  for (const d of [13, 20, 45, 65]) { line(d); line(L - d); }
  line(L / 2);
  for (const [gy, s] of [[0, 1], [L, -1]]) {
    el('rect', { x: W / 2 - 9.5, y: s > 0 ? gy : gy - 13, width: 19, height: 13, class: 'line' }, g);
    el('rect', { x: W / 2 - 7, y: s > 0 ? gy : gy - 4.5, width: 14, height: 4.5, class: 'line' }, g);
    // 20 m arc (radius 13) and the 2-point arc
    const dY = gy + s * 20;
    el('path', { d: `M ${W / 2 - 13} ${dY} A 13 13 0 0 ${s > 0 ? 0 : 1} ${W / 2 + 13} ${dY}`, class: 'line' }, g);
    const r = cfg.TWO_POINT_ARC_M;
    el('path', { d: `M ${W / 2 - r} ${gy} A ${r} ${r} 0 0 ${s > 0 ? 0 : 1} ${W / 2 + r} ${gy}`, class: 'arc', 'clip-path': `url(#${clipId})` }, g);
  }
  el('rect', { x: 0, y: 0, width: W, height: L, class: 'line' }, g);
}

// half: true shows only the half we attack, goal at the top, for shot maps.
export function createPitch(container, { onTap, half = false }) {
  const cfg = CONFIG;
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const box = half ? `${-M} ${-M} ${W + 2 * M} ${L / 2 + 1 + M}` : `${-M} ${-M} ${L + 2 * M} ${W + 2 * M}`;
  const svg = el('svg', { viewBox: box, class: 'pitch', role: 'img', 'aria-label': 'Pitch. Tap to place.' });
  const defs = el('defs', {}, svg);
  // The 2-point arc stops at each 20 m line. Each pitch needs its own clip
  // id: a clip inside a hidden pitch doesn't work for the other one.
  const clipId = `arc-clip-${++pitchCount}`;
  el('rect', { x: 0, y: 20, width: W, height: L - 40 }, el('clipPath', { id: clipId }, defs));
  const field = el('g', {}, svg);
  markings(field, cfg, clipId);
  const zoneLines = el('g', { class: 'zones' }, field);
  const marks = el('g', {}, field);
  const labels = el('g', {}, svg);
  container.appendChild(svg);
  let dir = 'right';

  svg.addEventListener('pointerdown', (e) => {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    // Taps just off the pitch (e.g. a kickout over the sideline) snap to the line.
    if (pt.x < -M || pt.x > L + M || pt.y < -M || pt.y > W + M) return;
    onTap(fromView(pt.x, pt.y, dir, cfg));
  });

  function label(x, y, text, cls) {
    const { vx, vy } = toView(x, y, dir, cfg);
    const t = el('text', { x: vx, y: vy, class: cls }, labels);
    t.textContent = text;
  }

  function drawKickout(k, size = 1) {
    if (k.x == null) return;
    const won = kickoutWeWon(k);
    const contest = outcomeDef('kickout', k.outcome).contest;
    if (contest === 'out') {
      el('path', { d: `M ${k.x - 1.4} ${k.y - 1.4} L ${k.x + 1.4} ${k.y + 1.4} M ${k.x - 1.4} ${k.y + 1.4} L ${k.x + 1.4} ${k.y - 1.4}`, class: 'ko-out' }, marks);
      return;
    }
    const clean = contest === 'clean';
    // Lost is a ring: a little smaller, so its edge ends up the same size.
    const r = ((clean ? 1.7 : 1.1) - (won ? 0 : 0.3)) * size; // bigger on a small map
    el('circle', { cx: k.x, cy: k.y, r, class: `ko ${won ? 'won' : 'lost'} ${clean ? 'clean' : 'break'}` }, marks);
  }

  // Among shots, a kickout gets a line from the kick so it can't pass for one.
  function lastKickout(k) {
    if (k.x == null) return;
    el('line', { x1: W / 2, y1: k.team === 'ours' ? 20 : L - 20, x2: k.x, y2: k.y, class: 'ko-line' }, marks);
    drawKickout(k);
  }

  // view: { dir, mode: 'attack'|'kickout'|'both', shots, kickouts, koTeam, koZones, pending, markSize }
  function render(view) {
    dir = view.dir;
    // Half view: attacking goal (far end) at the top, attacker's left on the left.
    field.setAttribute('transform', half ? `matrix(1,0,0,-1,0,${L})` : transformFor(dir, cfg));
    marks.replaceChildren();
    labels.replaceChildren();
    zoneLines.replaceChildren();

    if (view.mode !== 'kickout') {
      for (const s of view.shots) {
        if (s.x == null) continue;
        // Goal: big ringed marker. 2-pointer: point marker with an orange centre.
        const goal = s.outcome === 'goal';
        // Misses are drawn a little smaller so the red ring ends up the same
        // overall size as a point (JJ, 2026-12-09).
        const r = goal ? 1.8 : s.scored ? 1.5 : 1.3;
        el('circle', { cx: s.x, cy: s.y, r, class: s.scored ? 'shot-score' : 'shot-miss' }, marks);
        if (goal) el('circle', { cx: s.x, cy: s.y, r: r + 0.9, class: 'shot-ring' }, marks);
        if (s.outcome === 'two_point') el('circle', { cx: s.x, cy: s.y, r: 1.3, class: 'shot-two' }, marks);
      }
      if (view.mode === 'attack') for (const k of view.kickouts ?? []) lastKickout(k);
    }
    if (view.mode !== 'attack') {
      // Kickout zones: thirds across the pitch, depth lines from the kicking goal.
      const team = view.koTeam;
      const fromGoal = (d) => (team === 'ours' ? d : L - d);
      const depthEdges = [0, cfg.KICKOUT.midStartM, longStartM(cfg), L];
      // Zone lines and won/total counts only when asked (kept off the logging screen)
      if (view.showZones) for (const d of [cfg.KICKOUT.midStartM, longStartM(cfg)]) el('line', { x1: 0, y1: fromGoal(d), x2: W, y2: fromGoal(d), class: 'zone-line' }, zoneLines);
      if (view.showZones) for (const f of [1 / 3, 2 / 3]) el('line', { x1: W * f, y1: 0, x2: W * f, y2: L, class: 'zone-line' }, zoneLines);
      // Where the kickout is taken from: middle of the kicking team's 20 m line
      if (team) el('circle', { cx: W / 2, cy: fromGoal(20), r: 1.2, class: 'ko-spot' }, marks);
      for (const k of view.kickouts) if (view.mode === 'both') lastKickout(k); else drawKickout(k, view.markSize);
      ZONE_DEPTHS.forEach((depth, di) => ZONE_WIDTHS.forEach((width, wi) => {
        const z = view.koZones[`${depth}-${width}`];
        if (!view.showZones || !z?.total) return;
        const mid = (depthEdges[di] + depthEdges[di + 1]) / 2;
        const acrossFrac = (wi + 0.5) / 3;
        const x = team === 'ours' ? W * acrossFrac : W * (1 - acrossFrac);
        label(x, fromGoal(mid), `${z.weWon}/${z.total}`, 'zone-count');
      }));
    }

    if (view.pending) {
      const { x, y } = view.pending;
      el('circle', { cx: x, cy: y, r: 2.4, class: 'pending' }, marks);
      el('path', { d: `M ${x - 3.5} ${y} H ${x + 3.5} M ${x} ${y - 3.5} V ${y + 3.5}`, class: 'pending-cross' }, marks);
    }
  }

  // Where a spot (metres) is on the screen, in px.
  function toScreen(x, y) {
    const { vx, vy } = toView(x, y, dir, cfg);
    return new DOMPoint(vx, vy).matrixTransform(svg.getScreenCTM());
  }

  return { render, toScreen };
}
