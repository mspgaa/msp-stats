// Draws the manager report. Half time: ONE landscape page (pageHalfTime).
// Full time: 4 landscape A4 pages, +1 when their shots were tracked, +1 when
// attack chains were tracked.
//   1 Kickouts   2 Shooting   3 Half by half   4 Turnovers and cards
// All the numbers come from report-data.js; this file only draws.
// jsPDF is passed in, so the app can load it lazily (it's ~350 KB).

import { CONFIG, longStartM, matchConfig } from '../config.js';
import { filterByHalf, activeEvents } from '../log.js';
import { halfLabel, matchMinute, halfLengthMs, elapsedMs } from '../clock.js';
import { formatScore, kickoutSummary, chainSummary, turnoverSummary } from '../stats/index.js';
import { outcomeDef, TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';
import { ratio } from '../stats/util.js';
import { buildReport, kickoutBattle, keptByDepth, shootingProfile, oppShootingProfile, momentum, turnoverReport, turnoverHow, kickoutWho, kickoutFavourite, cardList, strengthSplit, matchEndMs } from './report-data.js';

const PW = 297; // A4 landscape, mm
const PH = 210;
const M = 10; // margin
const INK = '#141416';
const MUTED = '#66666b';
const DARK = '#2e2e33'; // half-time page: secondary text, still easy to read
const LINE = '#e3e2de';
const PAGE_BG = '#ffffff';
const KEPT = '#0b6b30';
const LOST = '#d81e12';
const GREY = '#8a949e';
const ORANGE = '#ff9a1f';
// Same look as the app (JJ, 2026-12-09): white paper, black rules,
// pitch green with white lines, dark-edged circle markers, no white edges.
const GRASS = '#86c191';
const PITCH_LINE = '#ffffff';

// ---------- small colour helpers ----------
function rgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const textOn = (hex) => (luminance(hex) > 0.45 ? INK : '#ffffff');
// A colour that shows up on white (for lines and bars): the main colour,
// else the second, else ink.
export function inkColour(pair) {
  return (pair ?? []).find((c) => c && luminance(c) < 0.75) ?? INK;
}

// Line/bar colours for both teams. If the two clash (e.g. both red),
// the opposition falls back to their second colour, then to grey/ink.
const dist = (a, b) => { const p = rgb(a); const q = rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
export function teamInks(colours) {
  const us = inkColour(colours.us);
  const options = [...(colours.them ?? []).filter((c) => c && luminance(c) < 0.75), INK, GREY];
  const them = options.find((c) => dist(c, us) > 120) ?? GREY;
  return { us, them };
}

// "1Y 1B" or "-"
const cardText = (c) => [['Y', c.yellow], ['B', c.black], ['R', c.red]].filter(([, n]) => n).map(([l, n]) => `${n}${l}`).join(' ') || '-';
const pc = (r) => (r && r.pct != null ? `${r.pct}%` : '-');
const nd = (r) => (r && r.d ? `${r.n}/${r.d}` : '-');
const ndp = (r) => (r && r.d ? `${r.n}/${r.d} (${r.pct}%)` : '-');

// ---------- drawing kit bound to one jsPDF doc ----------
function kit(doc) {
  const fill = (c) => doc.setFillColor(...rgb(c));
  const draw = (c) => doc.setDrawColor(...rgb(c));
  const ink = (c) => doc.setTextColor(...rgb(c));
  const font = (size, style = 'normal') => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const text = (s, x, y, opt = {}) => doc.text(String(s), x, y, opt);
  const box = (x, y, w, h, c, style = 'F') => { fill(c); doc.rect(x, y, w, h, style); };
  const poly = (pts, closed = false) => {
    for (let i = 1; i < pts.length; i++) doc.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    if (closed) doc.line(pts.at(-1)[0], pts.at(-1)[1], pts[0][0], pts[0][1]);
  };
  const fit = (s, w) => { let t = String(s); while (t.length > 1 && doc.getTextWidth(t) > w) t = t.slice(0, -1); return t === String(s) ? t : `${t.slice(0, -1)}.`; };
  return { doc, fill, draw, ink, font, text, box, poly, fit };
}

// Panel: dark title bar, white body. Returns the inner area.
// Panel: bold title over a black rule, no box.
function panel(k, x, y, w, h, title) {
  k.font(7.5, 'bold'); k.ink(INK);
  k.text(title.toUpperCase(), x, y + 4.6);
  k.draw(INK); k.doc.setLineWidth(0.5); k.doc.line(x, y + 6.5, x + w, y + 6.5);
  return { x, y: y + 10, w, h: h - 10 };
}

function notTracked(k, a, what) {
  k.font(9); k.ink(MUTED);
  k.text(`${what} weren't tracked this match.`, a.x + a.w / 2, a.y + a.h / 2, { align: 'center' });
}

// Table: first column is the label, rest right-aligned.
// rows: [label, ...cells]; opts.widths = fraction per column.
function table(k, a, head, rows, opts = {}) {
  const n = head.length;
  const widths = opts.widths ?? [0.4, ...Array(n - 1).fill(0.6 / (n - 1))];
  const xs = []; let acc = a.x;
  for (const f of widths) { xs.push(acc); acc += f * a.w; }
  const rh = opts.rowH ?? 6.2;
  let y = a.y;
  if (head.some(Boolean)) {
    k.font(opts.headFont ?? 7, 'bold'); k.ink(opts.headInk ?? MUTED);
    head.forEach((h, i) => (i === 0 ? k.text(h, xs[0], y + 3) : k.text(h, xs[i] + widths[i] * a.w - 1, y + 3, { align: 'right' })));
    y += opts.headFont ? opts.headFont * 0.6 : 4.5;
  } else y -= 2;
  k.draw(LINE); k.doc.setLineWidth(0.2);
  rows.forEach((r, ri) => {
    const bold = opts.boldLast && ri === rows.length - 1;
    k.font(opts.font ?? 8.5, bold ? 'bold' : 'normal');
    r.forEach((c, i) => {
      k.ink(i === 0 ? INK : (opts.colColours?.[i] ?? INK));
      if (i === 0) k.text(k.fit(c, widths[0] * a.w - 2), xs[0] + 1, y + rh / 2 + 1.3);
      else k.text(String(c), xs[i] + widths[i] * a.w - 1, y + rh / 2 + 1.3, { align: 'right' });
    });
    k.draw(LINE); k.doc.setLineWidth(0.2); k.doc.line(a.x, y + rh, a.x + a.w, y + rh);
    y += rh;
  });
  return y;
}

function header(k, R, pageNo, pageName) {
  const { doc } = k;
  k.box(0, 0, PW, PH, PAGE_BG);
  let tx = M;
  if (R.crest) { try { doc.addImage(R.crest, 'PNG', M, 5, 15, 15); tx = M + 19; } catch { /* no crest */ } }
  k.font(17, 'bold'); k.ink(INK);
  k.text(R.title, tx, 12);
  k.font(8.5); k.ink(MUTED);
  k.text([R.subtitle, `${R.stage} report`, R.pages === 1 ? pageName : `page ${pageNo} of ${R.pages ?? 4}: ${pageName}`].filter(Boolean).join('  ·  '), tx, 18);
  // Scores: plain, with a small two-colour team chip.
  const bw = 46;
  [[R.us, R.score.us, R.colours.us], [R.them, R.score.them, R.colours.them]].forEach(([name, score, cols], i) => {
    const x = PW - M - bw * 2 - 4 + i * (bw + 4);
    k.box(x, 6, 2.2, 2.2, cols[0] || INK);
    k.box(x + 2.2, 6, 2.2, 2.2, cols[1] || '#ffffff');
    k.draw('#999999'); doc.setLineWidth(0.15); doc.rect(x, 6, 4.4, 2.2, 'S');
    k.font(7.5, 'bold'); k.ink(MUTED); k.text(k.fit(name.toUpperCase(), bw - 7), x + 6, 8);
    k.font(15, 'bold'); k.ink(INK); k.text(score, x, 17.5);
  });
  k.draw(INK); doc.setLineWidth(0.8); doc.line(M, 23, PW - M, 23);
}

function footer(k, R, line) {
  k.draw(INK); k.doc.setLineWidth(0.3); k.doc.line(M, PH - 9, PW - M, PH - 9);
  k.font(7.5); k.ink(INK);
  k.text(line, M, PH - 4.5);
  k.ink(MUTED);
  k.text(`MSP Stats v${CONFIG.APP_VERSION}  ·  ${new Date().toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short' })}`, PW - M, PH - 4.5, { align: 'right' });
}

// ---------- pitch drawing (vertical, kicker's / our goal at the bottom) ----------
// toPage(a, d): a = metres across from the left, d = metres from the bottom goal line.
function pitchOutline(k, ox, oy, s, cfg, opts = {}) {
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const len = opts.lengthShown ?? L; // metres drawn up from the bottom line
  const top = opts.flip ? true : false; // flip: goal at the top instead (shot map)
  const P = (a, d) => [ox + a * s, top ? oy + d * s : oy + len * s - d * s];
  const { doc } = k;
  k.fill(GRASS); doc.rect(ox, oy, W * s, len * s, 'F');
  k.draw(PITCH_LINE); doc.setLineWidth(0.3);
  doc.rect(ox, oy, W * s, len * s, 'S');
  const hline = (d) => { if (d <= len) k.poly([P(0, d), P(W, d)]); };
  const lines = [13, 20, 45, 65, L / 2, L - 65, L - 45, L - 20, L - 13].filter((d, i, arr) => arr.indexOf(d) === i);
  for (const d of lines) hline(d);
  const ends = len >= L ? [0, L] : [0];
  for (const g of ends) {
    const dir = g === 0 ? 1 : -1;
    const rect = (half, depth) => k.poly([P(W / 2 - half, g), P(W / 2 - half, g + dir * depth), P(W / 2 + half, g + dir * depth), P(W / 2 + half, g)]);
    rect(7, 4.5); rect(9.5, 13);
    // 13 m arc beyond the 20 m line
    const arc = [];
    for (let t = 0; t <= 180; t += 10) {
      const a = W / 2 + 13 * Math.cos((t * Math.PI) / 180);
      const d = 20 + 13 * Math.sin((t * Math.PI) / 180);
      arc.push(P(a, g === 0 ? d : L - d));
    }
    k.poly(arc);
    // 40 m two-point arc, only the part beyond the 20 m line
    const R2 = cfg.TWO_POINT_ARC_M;
    const t0 = Math.asin(20 / R2);
    const two = [];
    for (let i = 0; i <= 40; i++) {
      const t = t0 + ((Math.PI - 2 * t0) * i) / 40;
      const a = W / 2 + R2 * Math.cos(t);
      if (a < 0 || a > W) continue;
      const d = R2 * Math.sin(t);
      two.push(P(a, g === 0 ? d : L - d));
    }
    k.draw(PITCH_LINE); doc.setLineDashPattern([0.9, 0.7], 0); k.poly(two); doc.setLineDashPattern([], 0);
  }
  return P;
}

function marker(k, kind, x, y, r = 1.3) {
  const { doc } = k;
  const EDGE = '#03301a';
  doc.setLineWidth(0.3);
  if (kind === 'kept') { k.fill(KEPT); k.draw(EDGE); doc.circle(x, y, r, 'FD'); }
  else if (kind === 'lost') { k.fill(LOST); k.draw('#6e0c06'); doc.circle(x, y, r, 'FD'); }
  else if (kind === 'out') { k.draw(INK); doc.setLineWidth(0.6); doc.line(x - r, y - r, x + r, y + r); doc.line(x - r, y + r, x + r, y - r); }
  else if (kind === 'goal') { k.fill(KEPT); k.draw(EDGE); doc.circle(x, y, r * 1.2, 'FD'); doc.setLineWidth(0.4); doc.circle(x, y, r * 1.2 + 0.6, 'S'); }
  else if (kind === 'two_point') { k.fill(ORANGE); k.draw(EDGE); doc.circle(x, y, r, 'FD'); }
  else if (kind === 'point') { k.fill(KEPT); k.draw(EDGE); doc.circle(x, y, r, 'FD'); }
  else { k.draw(LOST); doc.setLineWidth(0.5); doc.circle(x, y, r * 0.87, 'S'); } // wide / short / blocked: same overall size as a point
}

function legend(k, x, y, items, big = false) {
  k.font(big ? 8.5 : 7); let cx = x;
  for (const [kind, label] of items) {
    const pad = kind === 'goal' ? 1.2 : 0;
    marker(k, kind, cx + 1.4 + pad, y - 1, big ? 1.3 : 1.1);
    k.ink(big ? DARK : MUTED); k.text(label, cx + 3.6 + 2 * pad, y);
    cx += 6 + 2 * pad + k.doc.getTextWidth(label);
  }
}

// Horizontal split bar: share for us vs them.
function shareBar(k, x, y, w, h, n, d, cUs, cThem) {
  if (!d) { k.box(x, y, w, h, '#e9ecef'); return; }
  const f = n / d;
  k.box(x, y, w * f, h, cUs);
  k.box(x + w * f, y, w * (1 - f), h, cThem);
  k.font(7, 'bold');
  if (f > 0.12) { k.ink(textOn(cUs)); k.text(`${Math.round(f * 100)}%`, x + 2, y + h / 2 + 1.2); }
  if (f < 0.88) { k.ink(textOn(cThem)); k.text(`${100 - Math.round(f * 100)}%`, x + w - 2, y + h / 2 + 1.2, { align: 'right' }); }
}

// ---------- page 1: kickouts ----------
function pageKickouts(k, R, scope, halves, cfg) {
  const { us: cUs, them: cThem } = teamInks(R.colours);
  const tOurs = R.tracked?.kickouts_ours !== false;
  const tTheirs = R.tracked?.kickouts_theirs !== false;
  const B = kickoutBattle(scope, 'all', cfg);

  // Battle table
  let a = panel(k, M, 30, 104, 62, 'Kickout battle');
  const rows = [
    ['Kickouts taken', tOurs ? B.us.taken : '-', tTheirs ? B.them.taken : '-'],
    ['Kept (retention)', tOurs ? ndp(B.us.kept) : '-', tTheirs ? ndp(B.them.kept) : '-'],
    ['Won off the other team', tTheirs ? nd(B.us.oppWon) : '-', tOurs ? nd(B.them.oppWon) : '-'],
    ['Kicked out of play', tOurs ? B.us.out : '-', tTheirs ? B.them.out : '-'],
    ['Total restarts won', ndp(B.us.totalWon), ndp(B.them.totalWon)],
  ];
  let y = table(k, a, ['', R.us, R.them], rows, { widths: [0.44, 0.28, 0.28], boldLast: true, colColours: [INK, cUs, cThem] });
  k.font(7); k.ink(MUTED); k.text('Share of all restarts won', a.x, y + 5);
  shareBar(k, a.x + 36, y + 2, a.w - 36, 5, B.us.totalWon.n, B.total, cUs, cThem);

  // By half
  a = panel(k, M, 96, 104, 46, 'Kickouts by half');
  const hRows = halves.map((h) => {
    const b = kickoutBattle(scope, h, cfg);
    return [halfLabel(h), tOurs ? ndp(b.us.kept) : '-', tTheirs ? ndp(b.them.kept) : '-', b.total ? `${b.us.totalWon.pct}%` : '-'];
  });
  if (halves.length > 1) hRows.push(['Total', tOurs ? ndp(B.us.kept) : '-', tTheirs ? ndp(B.them.kept) : '-', B.total ? `${B.us.totalWon.pct}%` : '-']);
  table(k, a, ['', `${R.us} kept`, `${R.them} kept`, `${R.us} share`], hRows, { widths: [0.25, 0.27, 0.27, 0.21], boldLast: halves.length > 1, rowH: 5.6 });

  // Kept by depth
  a = panel(k, M, 146, 104, 49, 'Kept by length');
  const dOurs = keptByDepth(scope, 'ours', 'all', cfg);
  const dTheirs = keptByDepth(scope, 'theirs', 'all', cfg);
  const depthName = { short: `Short (<${cfg.KICKOUT.midStartM} m)`, mid: 'Mid', long: `Long (${longStartM(cfg)} m+)` };
  k.font(7, 'bold'); k.ink(MUTED);
  k.text(R.us, a.x + 30, a.y + 2); k.text(R.them, a.x + 30 + (a.w - 30) / 2 + 1, a.y + 2);
  ['short', 'mid', 'long'].forEach((z, i) => {
    const yy = a.y + 5 + i * 10.5;
    k.font(8); k.ink(INK); k.text(depthName[z], a.x, yy + 3.6);
    [[dOurs[z], cUs, tOurs], [dTheirs[z], cThem, tTheirs]].forEach(([r, c, on], j) => {
      const bx = a.x + 30 + j * ((a.w - 30) / 2 + 1);
      const bw = (a.w - 30) / 2 - 15;
      k.box(bx, yy, bw, 5, '#e9ecef');
      if (on && r.d) k.box(bx, yy, (bw * r.n) / r.d, 5, c);
      k.font(7.5); k.ink(INK);
      k.text(on ? (r.d ? `${r.n}/${r.d}` : '-') : 'n/t', bx + bw + 1.5, yy + 3.7);
    });
  });

  // Landing maps
  const maps = [['ours', `${R.us} kickouts`, tOurs], ['theirs', `${R.them} kickouts`, tTheirs]];
  const lastOn = maps.map((m) => m[2]).lastIndexOf(true);
  maps.forEach(([team, title, on], i) => {
    const x = 118 + i * 86;
    const p = panel(k, x, 30, 83, 165, `${title} - where they landed`);
    if (!on) { notTracked(k, p, `${team === 'ours' ? R.us : R.them} kickouts`); return; }
    const { lengthM: L, widthM: W } = cfg.PITCH;
    // leave a gutter on the right for the SHORT / MID / LONG labels
    const s = Math.min((p.w - 8) / W, (p.h - 10) / L);
    const ox = p.x;
    const P = pitchOutline(k, ox, p.y, s, cfg);
    // zone lines from the kicker's goal
    k.draw('#5a6b7a'); k.doc.setLineWidth(0.35); k.doc.setLineDashPattern([1.5, 1], 0);
    for (const d of [cfg.KICKOUT.midStartM, longStartM(cfg)]) k.poly([P(0, d), P(W, d)]);
    k.doc.setLineDashPattern([], 0);
    k.font(6, 'bold'); k.ink('#5a6b7a');
    if (i === lastOn) {
    k.text('SHORT', P(W, 2)[0] + 0.8, P(W, 2)[1]);
    k.text('MID', P(W, cfg.KICKOUT.midStartM + 2)[0] + 0.8, P(W, cfg.KICKOUT.midStartM + 2)[1]);
    k.text('LONG', P(W, longStartM(cfg) + 2)[0] + 0.8, P(W, longStartM(cfg) + 2)[1]);
    }
    // Where the kickout is taken from: a small white ball on the middle of the kicker's 20 m line
    const [bx, by] = P(W / 2, 20);
    k.fill('#ffffff'); k.draw(INK); k.doc.setLineWidth(0.35); k.doc.circle(bx, by, 1.0, 'FD');
    const evs = R.kickouts[team];
    for (const ev of evs) {
      if (ev.x == null) continue;
      const d = team === 'ours' ? ev.y : L - ev.y;
      const acr = team === 'ours' ? ev.x : W - ev.x;
      const def = outcomeDef('kickout', ev.outcome);
      const [px, py] = P(acr, d);
      marker(k, def.contest === 'out' ? 'out' : def.won ? 'kept' : 'lost', px, py, 1.4);
    }
    const noSpot = evs.filter((e) => e.x == null).length;
    const below = p.y + L * s + 6;
    legend(k, p.x, below, [['kept', 'Kept'], ['lost', 'Lost'], ['out', 'Out']]);
    k.font(6.5); k.ink(MUTED);
    if (noSpot) k.text(`${noSpot} not placed`, p.x + p.w, below, { align: 'right' });
    const ks = kickoutSummary(scope, team, 'all', cfg);
    k.font(8, 'bold'); k.ink(INK);
    k.text(`Kept ${ndp(ks.kept)}`, p.x, below + 8);
    k.font(8); k.ink(MUTED);
    k.text(`Clean ${ks.clean}  ·  Breaks ${ks.break}  ·  Out ${ks.out}`, p.x + p.w, below + 8, { align: 'right' });
  });

  footer(k, R, `Kickouts: ${R.us} kept ${ndp(B.us.kept)}  ·  ${R.them} kept ${ndp(B.them.kept)}  ·  ${R.us} won ${ndp(B.us.totalWon)} of all restarts`);
}

// ---------- page 2: shooting ----------
function pageShooting(k, R, scope, cfg) {
  const S = shootingProfile(scope, 'all', cfg);
  const A = R.total.attacks;
  const cUs = inkColour(R.colours.us);

  // KPI tiles
  const tiles = [
    ['Points per shot', S.ptsPerShot == null ? '-' : S.ptsPerShot.toFixed(2)],
    ['Shooting accuracy', pc(S.accuracy)],
    ['Scores from shots', S.shots ? `${S.scores}/${S.shots}` : '-'],
    ['Attack conversion', pc(A.conversion)],
  ];
  tiles.forEach(([label, val], i) => {
    const x = M + (i % 2) * 52.5;
    const y = 30 + Math.floor(i / 2) * 19;
    k.draw(LINE); k.doc.setLineWidth(0.25); k.doc.rect(x, y, 51.5, 17, 'S');
    k.font(16, 'bold'); k.ink(INK); k.text(val, x + 5, y + 9.5);
    k.font(7); k.ink(MUTED); k.text(label.toUpperCase(), x + 5, y + 14.2);
  });

  let a = panel(k, M, 70, 104, 125, `${R.us} attacking output`);
  const rows = [
    ['Attacks', A.attacks],
    ['Shots', S.shots],
    ['Attacks ending without a shot', A.noShot],
    ['Scores', `${R.score.us}`],
    ['Two-pointers (from attempts beyond 40 m)', S.twoPointers.d ? `${S.twoPointers.n}/${S.twoPointers.d}` : S.twoPointers.n || '-'],
    ['Accuracy inside the arc', ndp(S.inside)],
    ['Accuracy beyond the arc', ndp(S.outside)],
    ['From play', ndp(S.fromPlay)],
    ['From frees', ndp(S.fromFree)],
    ['Wide or short', S.wideShort],
    ['Blocked', S.blocked],
    ['Turnovers in attack', A.byOutcome.turnover ?? 0],
  ];
  table(k, a, ['', ''], rows, { widths: [0.68, 0.32], rowH: 8.5 });

  // Shot map: half pitch, their goal at the top
  shotMap(k, panel(k, 118, 30, 124, 120, `${R.us} shot map`), R.shots, cfg);

  // Distance bands
  distanceBands(k, panel(k, 118, 154, 169, 41, 'Shooting by distance'), S.bands, cUs);

  // Scorers
  a = panel(k, 246, 30, 41, 120, 'Scorers');
  if (!R.scorers.length) { k.font(9); k.ink(MUTED); k.text('No scores yet.', a.x, a.y + 4); }
  const top = R.scorers[0]?.total || 1;
  R.scorers.slice(0, 8).forEach((r, i) => {
    const yy = a.y + i * 13;
    k.font(8, 'bold'); k.ink(INK);
    k.text(k.fit(r.name, a.w), a.x, yy + 3);
    k.font(8); k.text(r.text, a.x, yy + 7.3);
    k.box(a.x, yy + 8.8, (a.w * r.total) / top, 1.4, cUs);
  });
  if (R.scorers.length > 8) { k.font(7); k.ink(MUTED); k.text(`+${R.scorers.length - 8} more`, a.x, a.y + 8 * 13 + 2); }

  footer(k, R, `Shooting: ${S.scores} scores from ${S.shots} shots (${pc(S.accuracy)})  ·  ${S.points} points  ·  ${S.ptsPerShot == null ? '-' : S.ptsPerShot.toFixed(2)} points per shot`);
}

// Half-pitch shot map in panel area a; shots in the attacking frame (target goal at y = L).
function shotMap(k, a, shotsIn, cfg, opts = {}) {
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const shown = 68;
  const s = Math.min(a.w / W, (a.h - 12) / shown);
  const ox = a.x + (a.w - W * s) / 2;
  // draw a full pitch flipped so their goal (y = L) is at the top, clipped to `shown` metres
  const Pflip = pitchOutline(k, ox, a.y, s, cfg, { lengthShown: shown, flip: true });
  const toPg = (x, y) => Pflip(x, L - y);
  const order = { wide: 0, short: 0, blocked: 0, point: 1, two_point: 2, goal: 3 };
  const shots = [...shotsIn].filter((sh) => sh.x != null && L - sh.y <= shown).sort((p, q) => order[p.outcome] - order[q.outcome]);
  for (const sh of shots) { const [px, py] = toPg(sh.x, sh.y); marker(k, sh.outcome, px, py, 1.6); }
  const offMap = shotsIn.filter((sh) => sh.x == null || L - sh.y > shown).length;
  legend(k, a.x, a.y + shown * s + 6, [['goal', 'Goal'], ['two_point', '2-pointer'], ['point', 'Point'], ['wide', opts.shortLegend ? 'Miss' : 'Miss (wide, short, blocked)']], !!opts.shortLegend);
  if (offMap) { k.font(6.5); k.ink(MUTED); k.text(`${offMap} not shown (no spot or past 65 m)`, a.x + a.w, a.y + shown * s + 12, { align: 'right' }); }
}

function distanceBands(k, a, bands, colour) {
  const max = Math.max(1, ...bands.map((b) => b.d));
  bands.forEach((b, i) => {
    const yy = a.y - 1 + i * 9.4;
    k.font(8, 'bold'); k.ink(INK); k.text(b.label, a.x, yy + 3.6);
    const bx = a.x + 26; const bw = a.w - 26 - 44;
    k.box(bx, yy, (bw * b.d) / max, 5, '#d7dde3');
    if (b.n) k.box(bx, yy, (bw * b.n) / max, 5, colour);
    k.font(8); k.ink(INK);
    k.text(b.d ? `${b.n}/${b.d}  (${b.pct}%)` : '-', a.x + a.w - 16, yy + 3.6, { align: 'right' });
    k.ink(MUTED); k.text(b.d ? `${b.points} pts` : '', a.x + a.w, yy + 3.6, { align: 'right' });
  });
}

// ---------- opposition shooting (only when their shots were tracked) ----------
// JJ, 2026-12-13: where they shot from, wides, no players.
function pageOppShooting(k, R, scope, halves, cfg) {
  const S = oppShootingProfile(scope, 'all', cfg);
  const cThem = inkColour(R.colours.them);
  const tiles = [
    ['Points per shot', S.ptsPerShot == null ? '-' : S.ptsPerShot.toFixed(2)],
    ['Shooting accuracy', pc(S.accuracy)],
    ['Scores from shots', S.shots ? `${S.scores}/${S.shots}` : '-'],
    ['Wides', S.shots ? String(S.wide) : '-'],
  ];
  tiles.forEach(([label, val], i) => {
    const x = M + (i % 2) * 52.5;
    const y = 30 + Math.floor(i / 2) * 19;
    k.draw(LINE); k.doc.setLineWidth(0.25); k.doc.rect(x, y, 51.5, 17, 'S');
    k.font(16, 'bold'); k.ink(INK); k.text(val, x + 5, y + 9.5);
    k.font(7); k.ink(MUTED); k.text(label.toUpperCase(), x + 5, y + 14.2);
  });

  // Score from the +/- buttons (no spot) is still part of their score, so say so.
  const fromShots = S.points;
  const total = R.total.score.them.total;
  let a = panel(k, M, 70, 104, 125, `${R.them} shooting`);
  const rows = [
    ['Shots', S.shots],
    ['Scores', R.score.them],
    ['Two-pointers (from attempts beyond 40 m)', S.twoPointers.d ? `${S.twoPointers.n}/${S.twoPointers.d}` : S.twoPointers.n || '-'],
    ['Accuracy inside the arc', ndp(S.inside)],
    ['Accuracy beyond the arc', ndp(S.outside)],
    ['From play', ndp(S.fromPlay)],
    ['From frees', ndp(S.fromFree)],
    ['Wides', S.wide],
    ['Dropped short', S.short],
    ['Blocked or saved', S.blocked],
  ];
  if (total !== fromShots) rows.push(['Points with no shot logged (+ Score)', total - fromShots]);
  table(k, a, ['', ''], rows, { widths: [0.68, 0.32], rowH: 8.5 });

  shotMap(k, panel(k, 118, 30, 124, 120, `${R.them} shot map (shooting at our goal)`), S.shotList, cfg);
  distanceBands(k, panel(k, 118, 154, 169, 41, 'Shooting by distance'), S.bands, cThem);

  // By half
  a = panel(k, 246, 30, 41, 120, 'By half');
  halves.forEach((h, i) => {
    const P = oppShootingProfile(scope, h, cfg);
    const yy = a.y + i * 22;
    k.font(8, 'bold'); k.ink(INK); k.text(halfLabel(h), a.x, yy + 3);
    k.font(8);
    k.text(`${P.scores}/${P.shots} scored`, a.x, yy + 8);
    k.text(`${P.wide} wide${P.wide === 1 ? '' : 's'}`, a.x, yy + 12.5);
    k.ink(MUTED); k.text(pc(P.accuracy), a.x + a.w, yy + 3, { align: 'right' });
  });

  footer(k, R, `${R.them} shooting: ${S.scores} scores from ${S.shots} shots (${pc(S.accuracy)})  ·  ${S.wide} wide${S.wide === 1 ? '' : 's'}  ·  ${S.ptsPerShot == null ? '-' : S.ptsPerShot.toFixed(2)} points per shot`);
}

// ---------- page 3: half by half ----------
function pageHalves(k, R, scope, halves, cfg) {
  const { us: cUs, them: cThem } = teamInks(R.colours);
  const mo = momentum(scope, cfg, R.played);
  const { doc } = k;

  // Momentum chart
  let a = panel(k, M, 30, 185, 88, 'Scoreboard through the match (points)');
  const cx = a.x + 8; const cw = a.w - 22; const cy = a.y + 2; const ch = a.h - 12;
  const maxP = Math.max(4, mo.final.us, mo.final.them);
  const step = maxP > 30 ? 10 : maxP > 12 ? 5 : 2;
  const X = (t) => cx + (cw * t) / mo.end;
  const Y = (p) => cy + ch - (ch * p) / (Math.ceil(maxP / step) * step);
  k.font(6.5); k.ink(MUTED); k.draw('#e3e7eb'); doc.setLineWidth(0.2);
  for (let p = 0; p <= Math.ceil(maxP / step) * step; p += step) { doc.line(cx, Y(p), cx + cw, Y(p)); k.text(String(p), cx - 2, Y(p) + 1, { align: 'right' }); }
  for (let m = 0; m * 60000 <= mo.end; m += 10) k.text(`${m}'`, X(m * 60000), cy + ch + 4, { align: 'center' });
  k.draw('#9aa5b1'); doc.setLineDashPattern([1, 1], 0);
  for (const hm of mo.halfMarks) { doc.line(X(hm.t), cy, X(hm.t), cy + ch); k.text(halfLabel(hm.half), X(hm.t) + 1, cy + 3); }
  doc.setLineDashPattern([], 0);
  const stepLine = (pts, c) => {
    k.draw(c); doc.setLineWidth(0.8);
    const path = [];
    pts.forEach((p, i) => { if (i) path.push([X(p.t), Y(pts[i - 1].pts)]); path.push([X(p.t), Y(p.pts)]); });
    path.push([X(mo.end), Y(pts.at(-1).pts)]);
    k.poly(path);
    k.font(8, 'bold'); k.ink(c); k.text(String(pts.at(-1).pts), X(mo.end) + 1.5, Y(pts.at(-1).pts) + 1);
  };
  stepLine(mo.them, cThem);
  stepLine(mo.us, cUs);
  // legend
  [[R.us, cUs], [R.them, cThem]].forEach(([n, c], i) => {
    const lx = a.x + 12 + i * 40;
    k.box(lx, a.y - 2.6 + 0.2, 0.1, 0.1, '#ffffff');
    k.draw(c); doc.setLineWidth(0.8); doc.line(lx, a.y + 0.2, lx + 5, a.y + 0.2);
    k.font(7.5, 'bold'); k.ink(INK); k.text(n, lx + 6.5, a.y + 1.3);
  });

  // Period table
  a = panel(k, M, 122, 185, 73, 'Half by half');
  const cols = [...halves, ...(halves.length > 1 ? ['all'] : [])];
  const head = ['', ...cols.map((h) => (h === 'all' ? 'Total' : halfLabel(h)))];
  const per = cols.map((h) => {
    const sum = R.cols.find((c) => c.label === (h === 'all' ? 'Total' : halfLabel(h)))?.sum;
    const sp = shootingProfile(scope, h, cfg);
    const kb = kickoutBattle(scope, h, cfg);
    const to = h === 'all' ? turnoverReport(scope, []).total : turnoverReport(scope, [h]).halves[0];
    return { sum, sp, kb, to };
  });
  const rows = [
    [`${R.us} score`, ...per.map((p) => formatScore(p.sum.score.us))],
    [`${R.them} score`, ...per.map((p) => formatScore(p.sum.score.them))],
    [`${R.us} attacks`, ...per.map((p) => p.sum.attacks.attacks)],
    ['Shots (scored)', ...per.map((p) => (p.sp.shots ? `${p.sp.shots} (${p.sp.scores})` : '-'))],
    ['Shooting accuracy', ...per.map((p) => pc(p.sp.accuracy))],
    ['Points per shot', ...per.map((p) => (p.sp.ptsPerShot == null ? '-' : p.sp.ptsPerShot.toFixed(2)))],
    ...(R.tracked?.opp_shots ? [[`${R.them} shots (scored)`, ...cols.map((h) => { const o = oppShootingProfile(scope, h, cfg); return o.shots ? `${o.shots} (${o.scores})` : '-'; })]] : []),
    [`${R.us} kickouts kept`, ...per.map((p) => (R.tracked?.kickouts_ours === false ? 'n/t' : nd(p.kb.us.kept)))],
    [`${R.us} share of restarts`, ...per.map((p) => pc(p.kb.us.totalWon))],
    [R.tracked?.turnovers ? 'Turnovers won / lost' : 'Turnovers in attack', ...per.map((p) => (R.tracked?.turnovers ? `${p.to.won} / ${p.to.lost}` : p.to.inAttack))],
    [`Cards ${R.us} / ${R.them}`, ...per.map((p) => `${cardText(p.sum.cards.ours)} / ${cardText(p.sum.cards.theirs)}`)],
  ];
  table(k, a, head, rows, { widths: [0.31, ...cols.map(() => 0.69 / cols.length)], rowH: rows.length > 10 ? 5.1 : 5.6 });

  // Big scores
  a = panel(k, 199, 30, 88, 88, 'Goals and 2-pointers');
  if (!mo.big.length) { k.font(8.5); k.ink(MUTED); k.text('None yet.', a.x, a.y + 4); }
  if (mo.big.length > 11) { k.font(7); k.ink(MUTED); k.text(`+${mo.big.length - 11} more`, a.x, a.y + 11 * 6.6 + 2); }
  mo.big.slice(0, 11).forEach((b, i) => {
    const yy = a.y + i * 6.6;
    const c = b.team === 'us' ? cUs : cThem;
    k.box(a.x, yy, 1.4, 5, c);
    const who = b.team === 'us' ? R.us : R.them;
    const p = b.player != null ? R.lineupName(b.player) : '';
    k.font(8, 'bold'); k.ink(INK);
    k.text(`${halfLabel(b.half).split(' ')[0]} ${matchMinute(b.timeMs)}'`, a.x + 3, yy + 3.6);
    k.font(8); k.text(k.fit(`${who} ${b.kind === 'goal' ? 'goal' : '2-pointer'}${p ? `, ${p}` : ''}`, a.w - 32), a.x + 16, yy + 3.6);
    k.ink(MUTED); k.text(b.running, a.x + a.w, yy + 3.6, { align: 'right' });
  });

  // Subs
  a = panel(k, 199, 122, 88, 73, 'Substitutions');
  if (!R.subs.length) { k.font(8.5); k.ink(MUTED); k.text('None.', a.x, a.y + 4); }
  if (R.subs.length > 10) { k.font(7); k.ink(MUTED); k.text(`+${R.subs.length - 10} more`, a.x, a.y + 10 * 6 + 2); }
  R.subs.slice(0, 10).forEach((s, i) => { k.font(8); k.ink(INK); k.text(k.fit(s.replace("'  ", "'   "), a.w), a.x, a.y + 3.5 + i * 6); });

  const byHalf = halves.map((h) => { const c = R.cols.find((x) => x.label === halfLabel(h)); return `${halfLabel(h)} ${formatScore(c.sum.score.us)} v ${formatScore(c.sum.score.them)}`; });
  footer(k, R, byHalf.join('   ·   '));
}

// ---------- page 4: turnovers and cards ----------
const CARD_COL = { yellow: '#f2c200', black: INK, red: LOST };
const CARD_NAME = { yellow: 'Yellow', black: 'Black', red: 'Red' };

// Match ms -> "2nd 5'" using the real length of past halves.
function atText(ms, played, cfg) {
  let t = ms;
  for (let h = 1; h < 4; h++) {
    const len = played?.[h] ?? halfLengthMs(h, cfg);
    if (t < len) return `${halfLabel(h).split(' ')[0]} ${matchMinute(t)}'`;
    t -= len;
  }
  return `${halfLabel(4).split(' ')[0]} ${matchMinute(t)}'`;
}

function pageDiscipline(k, R, scope, halves, meta, stage, cfg) {
  const { us: cUs, them: cThem } = teamInks(R.colours);
  const { doc } = k;
  const tracked = !!R.tracked?.turnovers;
  const T = turnoverReport(scope, halves, meta.lineup ?? [], tracked);
  const played = meta.clock?.played ?? {};
  const signed = (n) => (n > 0 ? `+${n}` : String(n));

  // Turnover tiles
  const tiles = tracked
    ? [['Won', T.total.won], ['Lost', T.total.lost], ['Balance', signed(T.total.balance)], ['Lost in attack', T.total.inAttack]]
    : [['Lost in attack', T.total.inAttack]];
  tiles.forEach(([label, val], i) => {
    const x = M + i * 34;
    k.draw(LINE); doc.setLineWidth(0.25); doc.rect(x, 30, 33, 17, 'S');
    k.font(16, 'bold'); k.ink(INK); k.text(String(val), x + 4, 39.5);
    k.font(7); k.ink(MUTED); k.text(label.toUpperCase(), x + 4, 44.2);
  });
  if (!tracked) {
    k.font(8); k.ink(MUTED);
    doc.text(doc.splitTextToSize('Turnovers won, and lost outside an attack, weren\'t tracked this match. Lost in attack = attacks that ended in a turnover.', 95), M + 38, 35);
  }

  // By half
  let a = panel(k, M, 52, 135, 42, `${R.us} turnovers by half`);
  const tRow = (label, c) => (tracked ? [label, c.won, c.inAttack, c.other, signed(c.balance)] : [label, c.inAttack]);
  const tRows = T.halves.map((h) => tRow(halfLabel(h.half), h));
  if (halves.length > 1) tRows.push(tRow('Total', T.total));
  table(k, a, tracked ? ['', 'Won', 'Lost in attack', 'Lost other', 'Balance'] : ['', 'Lost in attack'], tRows,
    { widths: tracked ? [0.28, 0.16, 0.2, 0.18, 0.18] : [0.6, 0.4], rowH: 5.6, boldLast: halves.length > 1 });

  // By player
  a = panel(k, M, 98, 135, 97, `${R.us} turnovers by player`);
  if (!T.players.length) { k.font(9); k.ink(MUTED); k.text('No turnovers logged.', a.x, a.y + 4); }
  else {
    const max = 13;
    const pRows = T.players.slice(0, max).map((p) => (tracked ? [p.name, p.lost, p.won, signed(p.net)] : [p.name, p.lost]));
    const y = table(k, a, tracked ? ['Player', 'Lost', 'Won', 'Net'] : ['Player', 'Lost in attack'], pRows,
      { widths: tracked ? [0.55, 0.15, 0.15, 0.15] : [0.6, 0.4], rowH: 5.8 });
    if (T.players.length > max) { k.font(7); k.ink(MUTED); k.text(`+${T.players.length - max} more`, a.x, y + 4); }
  }

  // How the ball was lost (optional tap): squeezes in between cards and men
  // on the pitch, only when some types were tapped.
  const H = turnoverHow(scope, halves);
  const maxCards = H.tapped ? 5 : 8;

  // Cards list
  const cards = cardList(scope, meta.lineup ?? [], played, cfg);
  a = panel(k, 152, 30, 135, H.tapped ? 52 : 70, 'Cards');
  if (!cards.length) { k.font(9); k.ink(MUTED); k.text('No cards.', a.x, a.y + 4); }
  const shown = cards.slice(0, maxCards);
  shown.forEach((c, i) => {
    const yy = a.y + i * 6.4;
    k.font(8, 'bold'); k.ink(INK); k.text(`${halfLabel(c.half).split(' ')[0]} ${matchMinute(c.timeMs)}'`, a.x, yy + 3.6);
    k.box(a.x + 15, yy + 0.4, 2.6, 3.8, CARD_COL[c.colour]);
    if (c.colour === 'yellow') { k.draw('#b08d00'); doc.setLineWidth(0.15); doc.rect(a.x + 15, yy + 0.4, 2.6, 3.8, 'S'); }
    k.font(8); k.ink(INK);
    const who = c.team === 'ours' ? `${R.us} ${c.who}` : `${R.them}${c.who ? ` ${c.who}` : ''}`;
    k.text(k.fit(`${CARD_NAME[c.colour]}  ${who}`, 80), a.x + 20, yy + 3.6);
    k.ink(MUTED);
    const note = c.colour === 'red' ? 'off for the match' : c.binUntilMs != null ? `sin bin to ${atText(c.binUntilMs, played, cfg)}` : '';
    k.text(note, a.x + a.w, yy + 3.6, { align: 'right' });
    k.draw(LINE); doc.setLineWidth(0.2); doc.line(a.x, yy + 5.6, a.x + a.w, yy + 5.6);
  });
  if (cards.length > shown.length) { k.font(7); k.ink(MUTED); k.text(`+${cards.length - shown.length} more`, a.x, a.y + shown.length * 6.4 + 3); }
  const tot = R.total.cards;
  if (cards.length) {
    k.font(8, 'bold'); k.ink(INK);
    k.text(`Total  ${R.us} ${cardText(tot.ours)}  ·  ${R.them} ${cardText(tot.theirs)}`, a.x, a.y + Math.min(cards.length, maxCards) * 6.4 + (cards.length > maxCards ? 8 : 4));
  }

  if (H.tapped) {
    a = panel(k, 152, 84, 135, 50, `How ${R.us} lost the ball`);
    const cols = halves.length > 1 ? [...H.halves, { half: 'all', ...H.total }] : H.halves;
    const types = [...Object.entries(TURNOVER_LOST_HOW), ...(H.total.unset ? [['unset', { label: 'Not recorded' }]] : [])];
    const y = table(k, a, ['', ...cols.map((c) => (c.half === 'all' ? 'Total' : halfLabel(c.half)))],
      types.map(([id, t]) => [t.label, ...cols.map((c) => c[id])]), { widths: [0.4, ...cols.map(() => 0.6 / cols.length)], rowH: 5 });
    const w = Object.entries(TURNOVER_HOW).map(([id, t]) => `${t.label.toLowerCase()} ${H.won[id]}`).join(', ');
    k.font(7); k.ink(MUTED);
    k.text(k.fit(`Won: ${w}${H.won.unset ? `, not recorded ${H.won.unset}` : ''}`, a.w), a.x, y + 4);
  }

  // Men on the pitch
  a = H.tapped ? panel(k, 152, 138, 135, 57, 'Score by men on the pitch') : panel(k, 152, 104, 135, 91, 'Score by men on the pitch');
  // Clock as it stands now (it may still be running when the report is made).
  const clock = meta.clock ? { ...meta.clock, bankedMs: elapsedMs(meta.clock, Date.now()) } : { half: 1, bankedMs: 0, played };
  const end = stage === 'half' ? matchEndMs(scope, { half: 1, bankedMs: played[1] ?? (clock.half === 1 ? clock.bankedMs : 0), played }, cfg) : matchEndMs(scope, clock, cfg);
  const split = strengthSplit(scope, played, end, cfg);
  const sRows = split.map((r) => [r.key, `${Math.round(r.ms / 60000)} min`, r.us, r.them, signed(r.us - r.them)]);
  const y = table(k, a, [`${R.us} v ${R.them}`, 'Time', `${R.us} pts`, `${R.them} pts`, 'Diff'], sRows,
    { widths: [0.32, 0.17, 0.17, 0.17, 0.17], rowH: 6.2, colColours: [INK, INK, cUs, cThem, INK] });
  k.font(7); k.ink(MUTED);
  doc.text(doc.splitTextToSize('Players on the pitch for each team, from black and red cards. Time is match time; a score counts at the numbers when it was logged.', a.w), a.x, y + 5);

  const most = T.mostLost ? `Most ball lost: ${T.mostLost.name}, ${T.mostLost.lost}` : 'No turnovers by a named player';
  footer(k, R, `${tracked ? `Turnovers won ${T.total.won}, lost ${T.total.lost} (${signed(T.total.balance)})` : `Turnovers in attack ${T.total.inAttack}`}  ·  ${most}  ·  Cards ${R.us} ${cardText(tot.ours)}, ${R.them} ${cardText(tot.theirs)}`);
}

// ---------- attack chains (only when tracked) ----------
// How each attack started -> how it ended. Conversion = scores / attacks.
function pageChains(k, R, scope, halves) {
  const { doc } = k;
  const cols = [...halves, ...(halves.length > 1 ? ['all'] : [])];
  const per = cols.map((h) => chainSummary(scope, h));
  const tot = chainSummary(scope);
  const shown = tot.rows.filter((r) => r.id !== 'unknown' || r.attacks);
  const sum = (e) => tot.rows.reduce((n, r) => n + r[e], 0);

  // Turnover-won starts split by how the ball was won (only types that happened).
  const hows = tot.byHow.filter((h) => h.attacks);
  const lines = shown.flatMap((r) => [{ ...r, key: 'rows' }, ...(r.id === 'turnover' ? hows.map((h) => ({ ...h, key: 'byHow', label: `   - ${h.label}` })) : [])]);
  const rowH = lines.length > 7 ? 5.6 : 7.4;
  let a = panel(k, M, 30, 185, 62, 'Scores / attacks, by how the attack started');
  table(k, a, ['', ...cols.map((h) => (h === 'all' ? 'Total' : halfLabel(h)))],
    lines.map((r) => [r.label, ...per.map((p) => ndp(p[r.key].find((x) => x.id === r.id).conversion))]),
    { widths: [0.31, ...cols.map(() => 0.69 / cols.length)], rowH });

  a = panel(k, M, 98, 185, 68, 'How they ended (whole report)');
  table(k, a, ['Started from', 'Attacks', 'Scores', 'Missed shots', 'Turnovers', 'Conversion'],
    [...lines.map((r) => [r.label, r.attacks, r.score, r.miss, r.turnover, pc(r.conversion)]),
      ['All attacks', tot.attacks, ...['score', 'miss', 'turnover'].map(sum), pc(ratio(sum('score'), tot.attacks))]],
    { widths: [0.3, 0.14, 0.14, 0.14, 0.14, 0.14], rowH, boldLast: true });

  // Bars: one per start, length = attacks, split by how they ended.
  a = panel(k, 199, 30, 88, 130, 'Attacks by start');
  const max = Math.max(1, ...shown.map((r) => r.attacks));
  const bw = a.w - 4;
  shown.forEach((r, i) => {
    const y = a.y + i * 21;
    k.font(8, 'bold'); k.ink(r.id === 'unknown' ? MUTED : INK); k.text(r.label, a.x, y + 3);
    k.font(8); k.ink(MUTED); k.text(`${r.attacks} att · ${pc(r.conversion)} scored`, a.x + a.w, y + 3, { align: 'right' });
    let x = a.x;
    for (const [n, c] of [[r.score, KEPT], [r.miss, LOST], [r.turnover, GREY]]) {
      const w = (bw * n) / max;
      if (w) { k.box(x, y + 5, w, 6, c); if (w > 5) { k.font(7, 'bold'); k.ink('#ffffff'); k.text(String(n), x + w / 2, y + 9.3, { align: 'center' }); } }
      x += w;
    }
    if (!r.attacks) { k.draw(LINE); doc.setLineWidth(0.2); doc.line(a.x, y + 8, a.x + bw, y + 8); }
  });
  const ly = a.y + shown.length * 21 + 2;
  [[KEPT, 'score'], [LOST, 'missed shot'], [GREY, 'turnover']].forEach(([c, l], i) => {
    k.box(a.x + i * 26, ly, 3, 3, c); k.font(7); k.ink(MUTED); k.text(l, a.x + i * 26 + 4.5, ly + 2.6);
  });

  k.font(7.5); k.ink(MUTED);
  doc.text(doc.splitTextToSize('Worked out from the log: an attack starts from the last time we won the ball before it (our kickout kept, their kickout won, a turnover won, or the throw-in at the start of a half). "Start not logged" means no ball won was logged before that attack, usually a turnover won that was missed. It is never guessed. Turnover reasons (tackle/block, their error, free/sideline) are optional after a T/O won.', 185), M, 172);

  footer(k, R, `Attack starts known for ${nd(tot.known)} attacks (${pc(tot.known)})${tot.known.pct != null && tot.known.pct < 80 ? '  ·  under 80%: treat the split with care' : ''}`);
}

// Build the whole document. Returns the jsPDF doc.
// crest: optional PNG data URL of the club crest for the page header.
// ---------- half time: one page (JJ 2026-12-18) ----------
// "Where are we doing badly?" Big numbers on top, both shot maps on the
// left, how we lost the ball and the kickout battle on the right. No flags.
function pageHalfTime(k, R, scope, meta, cfg) {
  const { doc } = k;
  const tr = meta.tracked ?? {};
  const B = kickoutBattle(scope, 'all', cfg);
  const T = turnoverSummary(scope);
  const S = shootingProfile(scope, 'all', cfg);
  const O = tr.opp_shots ? oppShootingProfile(scope, 'all', cfg) : null;
  const lostHow = T.lostHow;
  const tapped = T.lost - lostHow.unset;
  const signed = (n) => (n > 0 ? `+${n}` : String(n));

  // Top strip: 4 big numbers.
  const tiles = [
    ['Kickouts won (all)', B.total ? `${B.us.totalWon.pct}%` : '-', B.total ? [`${B.us.totalWon.n} of ${B.total} restarts`, `own kept ${nd(B.us.kept)}  ·  theirs won ${nd(B.us.oppWon)}`] : [tr.kickouts_ours === false && tr.kickouts_theirs === false ? 'not tracked this match' : 'none logged']],
    tr.turnovers
      ? ['Turnovers won v lost', `${T.won} v ${T.lost}`, [`balance ${signed(T.balance)}`, ...(T.mostLost ? [`most lost: ${turnoverReport(scope, [], meta.lineup ?? []).mostLost?.name ?? `#${T.mostLost.player}`}, ${T.mostLost.n}`] : [])]]
      : ['Turnovers lost in attack', String(T.lost), ['won / lost outside attacks', 'not tracked']],
    ['Shots scored', S.shots ? `${S.scores}/${S.shots}` : '-', S.shots ? [`${pc(S.accuracy)} of shots`, `attacks scored ${nd(R.total.attacks.conversion)}`] : ['no shots yet']],
    ['Frees given away', tapped ? String(lostHow.free) : '-', [tapped ? 'in possession' : 'reasons not recorded', ...(O ? [`${R.them} shots from frees: ${O.fromFree.d}`] : [])]],
  ];
  const tw = (PW - 2 * M - 3 * 4) / 4;
  tiles.forEach(([label, val, sub], i) => {
    const x = M + i * (tw + 4);
    k.draw(LINE); doc.setLineWidth(0.25); doc.rect(x, 27, tw, 31, 'S');
    k.font(9, 'bold'); k.ink(DARK); k.text(label.toUpperCase(), x + 4, 32.5);
    k.font(24, 'bold'); k.ink(INK); k.text(val, x + 4, 43.5);
    k.font(9.5); k.ink(DARK); sub.forEach((line, j) => k.text(k.fit(line, tw - 8), x + 4, 49.5 + j * 4.4));
  });

  // Panel with a bigger title (this page is read at a glance).
  const hpanel = (x, y, w, h, title) => {
    k.font(10, 'bold'); k.ink(INK); k.text(title.toUpperCase(), x, y + 5);
    k.draw(INK); doc.setLineWidth(0.5); doc.line(x, y + 7, x + w, y + 7);
    return { x, y: y + 11, w, h: h - 11 };
  };
  const big = { font: 11, headFont: 9, headInk: DARK };

  // Left: shot maps, ours and theirs (theirs turned to shoot at the top too).
  const maps = [[`${R.us} shots`, R.shots, S], ...(O ? [[`${R.them} shots (at our goal)`, O.shotList, O]] : [])];
  const mw = O ? 68 : 140;
  maps.forEach(([title, shots, P], i) => {
    const a = hpanel(M + i * (mw + 4), 63, mw, 133, title);
    const W = cfg.PITCH.widthM;
    const s = Math.min(a.w / W, O ? 0.8 : 1.05);
    const sub = { ...a, x: a.x + (a.w - W * s) / 2, w: W * s };
    shotMap(k, { ...sub, h: 68 * s + 12 }, shots, cfg, { shortLegend: !!O });
    const rows = [
      ['Inside the arc', ndp(P.inside)],
      ['Beyond the arc', ndp(P.outside)],
      ['From play', ndp(P.fromPlay)],
      ['From frees', ndp(P.fromFree)],
      ['Wide / short / blocked', P.shots ? `${P.wide ?? 0} / ${P.short ?? 0} / ${P.blocked ?? 0}` : '-'],
    ];
    table(k, { ...a, y: a.y + 68 * s + 17 }, ['', ''], rows, { ...big, widths: [0.6, 0.4], rowH: 7.6 });
  });
  if (!O && !S.shots) { k.font(11); k.ink(DARK); k.text('No shots yet.', M, 84); }

  // Right: how we lost the ball.
  const rx = 158; const rw = PW - M - rx;
  let a = hpanel(rx, 63, rw, 60, `How ${R.us} lost the ball (${T.lost})`);
  const types = [...Object.entries(TURNOVER_LOST_HOW), ['unset', { label: 'Not recorded' }]];
  const max = Math.max(1, ...types.map(([id]) => lostHow[id]));
  types.forEach(([id, t], i) => {
    const yy = a.y + i * 9.4;
    k.font(11, 'bold'); k.ink(id === 'unset' ? DARK : INK); k.text(t.label, a.x, yy + 4.4);
    const bx = a.x + 40; const bw = a.w - 40 - 12;
    k.box(bx, yy + 0.4, bw, 5.6, '#eef0f2');
    if (lostHow[id]) k.box(bx, yy + 0.4, (bw * lostHow[id]) / max, 5.6, id === 'unset' ? GREY : LOST);
    k.font(12, 'bold'); k.ink(INK); k.text(String(lostHow[id]), a.x + a.w, yy + 4.8, { align: 'right' });
  });
  if (!tr.turnovers) { k.font(8.5); k.ink(DARK); k.text('Only attacks that ended in a turnover (turnovers module off).', a.x, a.y + 5 * 9.4 + 3); }

  // Right: kickouts, ours and theirs, who won them.
  a = hpanel(rx, 127, rw, 69, 'Kickouts: who won them');
  const ko = { ours: kickoutWho(scope, 'ours'), theirs: kickoutWho(scope, 'theirs') };
  const on = { ours: tr.kickouts_ours !== false, theirs: tr.kickouts_theirs !== false };
  const col = (f) => ['ours', 'theirs'].map((t) => (on[t] ? f(ko[t]) : '-'));
  table(k, a, ['', `${R.us} kickouts`, `${R.them} kickouts`], [
    ['Taken', ...col((x) => x.taken)],
    [`${R.us} won`, ...col((x) => ndp(x.usWon))],
    [`   clean / break`, ...col((x) => `${x.usClean} / ${x.usBreak}`)],
    [`${R.them} won clean / break`, ...col((x) => `${x.themClean} / ${x.themBreak}`)],
    ['Kicked out of play', ...col((x) => x.out)],
  ], { ...big, widths: [0.44, 0.28, 0.28], rowH: 7.6 });
  // Where their kickouts go most (one plain line, JJ 2026-12-22).
  if (on.theirs) {
    const F = kickoutFavourite(scope, 'theirs', cfg);
    const side = (s) => (s === 'centre' ? 'down the middle' : `to our ${s}`);
    const txt = F.zone ? `${R.them} kickouts: most often ${F.zone.depth} ${side(F.zone.side)} (${F.n} of ${F.d})` : `${R.them} kickouts: no clear favourite yet (${F.d} with a spot)`;
    k.font(11.5, 'bold'); k.ink(INK); k.text(k.fit(txt, a.w), a.x, a.y + 50.5);
    k.font(9); k.ink(DARK); k.text('Our right = the side of our 10 and 13, as we attack their goal.', a.x, a.y + 56);
  }

  footer(k, R, ''); // the top numbers already say it
}

export function makeReportPdf(JsPDF, meta, log, stage, cfgIn = CONFIG, crest = null) {
  const cfg = matchConfig(meta, cfgIn); // this match's half length
  const R = buildReport(meta, log, stage, cfg);
  R.crest = crest;
  R.played = meta.clock?.played ?? {};
  const scope = stage === 'half' ? filterByHalf(activeEvents(log), 1) : activeEvents(log);
  const halves = R.cols.filter((c) => c.label !== 'Total').map((c) => [1, 2, 3, 4].find((h) => halfLabel(h) === c.label));
  R.lineupName = (num) => {
    const s = R.scorers.find((r) => r.player === num);
    return s ? s.name : `#${num}`;
  };
  const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setProperties({ title: `${R.title} - ${R.stage} report`, creator: 'MSP Stats' });
  const k = kit(doc);
  if (stage === 'half') { // one page (JJ 2026-12-18)
    R.pages = 1;
    header(k, R, 1, 'Where we stand');
    pageHalfTime(k, R, scope, meta, cfg);
    return doc;
  }
  const opp = !!meta.tracked?.opp_shots;
  const chains = !!meta.tracked?.attack_chains;
  R.pages = 4 + (opp ? 1 : 0) + (chains ? 1 : 0);
  let n = 1;
  header(k, R, n, 'Kickouts'); pageKickouts(k, R, scope, halves, cfg);
  doc.addPage(); header(k, R, ++n, 'Shooting'); pageShooting(k, R, scope, cfg);
  if (opp) { doc.addPage(); header(k, R, ++n, `${R.them} shooting`); pageOppShooting(k, R, scope, halves, cfg); }
  if (chains) { doc.addPage(); header(k, R, ++n, 'Attack chains'); pageChains(k, R, scope, halves); }
  doc.addPage(); header(k, R, ++n, 'Half by half'); pageHalves(k, R, scope, halves, cfg);
  doc.addPage(); header(k, R, ++n, 'Turnovers and cards'); pageDiscipline(k, R, scope, halves, meta, stage, cfg);
  return doc;
}

export function reportFileName(meta, stage, cfg = CONFIG) {
  const opp = (meta.opposition || 'Opposition').replace(/[^a-z0-9]+/gi, '-');
  return `${cfg.TEAM_NAME}-v-${opp}_${stage === 'half' ? 'HT' : 'FT'}_report.pdf`;
}
