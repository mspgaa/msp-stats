// Shared drawing for the PDF reports: colours, text that fits, tables, pitches
// and markers. The pages are in pdf.js (A4) and pdf-phone.js (phone version).

import { CONFIG, longStartM } from '../config.js';
import { outcomeDef, kickoutWeWon } from '../events.js';
import { kickoutWho } from './report-data.js';

export const PW = 297; // A4 landscape, mm
export const PH = 210;
export const M = 10; // margin
export const INK = '#141416';
export const MUTED = '#66666b';
export const DARK = '#2e2e33'; // half-time page: secondary text, still easy to read
export const LINE = '#e3e2de';
export const KEPT = '#0b6b30';
export const LOST = '#d81e12';
export const GREY = '#8a949e';
export const ORANGE = '#ff9a1f';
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
// Pale colours (yellow, sky blue) are darkened until they show up on white.
function darken(hex) {
  let c = hex;
  while (luminance(c) > 0.3) c = `#${rgb(c).map((v) => Math.round(v * 0.92).toString(16).padStart(2, '0')).join('')}`;
  return c;
}
// A colour for lines and bars on white: the main colour, else the second, else ink.
export function inkColour(pair) {
  const c = (pair ?? []).find((x) => x && luminance(x) < 0.75);
  return c ? darken(c) : INK;
}

// Line/bar colours for both teams. If the two clash (e.g. both red),
// the opposition falls back to their second colour, then to grey/ink.
const dist = (a, b) => { const p = rgb(a); const q = rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
export function teamInks(colours) {
  const us = inkColour(colours.us);
  const options = [...(colours.them ?? []).filter((c) => c && luminance(c) < 0.75).map(darken), INK, GREY];
  const them = options.find((c) => dist(c, us) > 120) ?? GREY;
  return { us, them };
}

// "1Y 1B" or "-"
export const cardText = (c) => [['Y', c.yellow], ['B', c.black], ['R', c.red]].filter(([, n]) => n).map(([l, n]) => `${n}${l}`).join(' ') || '-';
export const pc = (r) => (r && r.pct != null ? `${r.pct}%` : '-');
export const nd = (r) => (r && r.d ? `${r.n}/${r.d}` : '-');
export const ndp = (r) => (r && r.d ? `${r.n}/${r.d} (${r.pct}%)` : '-');

// ---------- drawing kit bound to one jsPDF doc ----------
export function kit(doc) {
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
  // Cut to width w. A shirt number at the end, "Name (12)", is never cut.
  const fit = (s, w) => {
    const full = String(s);
    if (doc.getTextWidth(full) <= w) return full;
    const end = /\.? \(\d+\)$/.exec(full)?.[0] ?? '';
    let t = full.slice(0, full.length - end.length);
    while (t.length > 1 && doc.getTextWidth(`${t}.${end}`) > w) t = t.slice(0, -1);
    return `${t}.${end}`;
  };
  // Text that must fit in w: smaller first (down to min pt), cut only if that isn't enough.
  const textFit = (s, x, y, w, opt = {}) => {
    const full = doc.getFontSize();
    const { min = full * 0.75, ...rest } = opt;
    let size = full;
    while (size > min && doc.getTextWidth(String(s)) > w) { size = Math.max(min, size - 0.5); doc.setFontSize(size); }
    text(fit(s, w), x, y, rest);
    doc.setFontSize(full);
  };
  // Opposition name in a line of text: the full name if it all fits, else the short one.
  const withName = (R, make, w) => { const s = make(R.them); return doc.getTextWidth(s) <= w ? s : make(R.themShort); };
  // "8/17 -> 7/14": one text per half with a drawn arrow between (the PDF font has none).
  const arrows = (parts, x, y, w, size, min = 11) => {
    let fs = size; let gap;
    const width = () => { font(fs, 'bold'); gap = fs * 0.42; return parts.reduce((t, p) => t + doc.getTextWidth(p), 0) + gap * (parts.length - 1); };
    while (width() > w && fs > min) fs -= 0.5;
    ink(INK); draw(MUTED);
    let cx = x;
    parts.forEach((p, i) => {
      if (i) {
        const ay = y - fs * 0.12; const x2 = cx + gap * 0.76; const h = fs * 0.05;
        doc.setLineWidth(0.4); doc.line(cx + gap * 0.24, ay, x2, ay); doc.line(x2, ay, x2 - h, ay - h); doc.line(x2, ay, x2 - h, ay + h);
        cx += gap;
      }
      text(p, cx, y); cx += doc.getTextWidth(p);
    });
  };
  return { doc, fill, draw, ink, font, text, box, poly, fit, textFit, withName, arrows };
}

// Panel: bold title over a black rule, no box. Returns the inner area.
// title can be a function of the opposition name, so a long one can go short.
export function panel(k, x, y, w, h, title, R = null, size = 9.5) {
  k.font(size, 'bold'); k.ink(INK);
  k.textFit(typeof title === 'function' ? k.withName(R, (n) => title(n).toUpperCase(), w) : title.toUpperCase(), x, y + 4.6, w, { min: Math.min(size, 11) });
  k.draw(INK); k.doc.setLineWidth(0.5); k.doc.line(x, y + 6.5, x + w, y + 6.5);
  return { x, y: y + 10, w, h: h - 10 };
}

export function notTracked(k, a, what) {
  k.font(10); k.ink(MUTED);
  k.text(`${what} not tracked this match.`, a.x, a.y + 4);
}

// Table: first column is the label, rest right-aligned.
// rows: [label, ...cells]; opts.widths = fraction per column.
export function table(k, a, head, rows, opts = {}) {
  const n = head.length;
  const widths = opts.widths ?? [0.4, ...Array(n - 1).fill(0.6 / (n - 1))];
  const xs = []; let acc = a.x;
  for (const f of widths) { xs.push(acc); acc += f * a.w; }
  const rh = opts.rowH ?? 7;
  let y = a.y;
  if (head.some(Boolean)) {
    k.font(opts.headFont ?? 9, 'bold'); k.ink(opts.headInk ?? MUTED);
    head.forEach((h, i) => (i === 0 ? k.textFit(h, xs[0] + 1, y + 3, widths[0] * a.w - 2, { min: opts.min }) : k.textFit(h, xs[i] + widths[i] * a.w - 1, y + 3, widths[i] * a.w - 2, { min: opts.min, align: 'right' })));
    y += (opts.headFont ?? 9) * 0.6;
  } else y -= 2;
  k.draw(LINE); k.doc.setLineWidth(0.2);
  rows.forEach((r, ri) => {
    const bold = opts.boldLast && ri === rows.length - 1;
    k.font(opts.font ?? 10, bold ? 'bold' : 'normal');
    r.forEach((c, i) => {
      k.ink(INK);
      if (i === 0) k.textFit(c, xs[0] + 1, y + rh / 2 + 1.3, widths[0] * a.w - 2, { min: opts.min });
      else k.textFit(c, xs[i] + widths[i] * a.w - 1, y + rh / 2 + 1.3, widths[i] * a.w - 1, { min: opts.min, align: 'right' });
    });
    k.draw(LINE); k.doc.setLineWidth(0.2); k.doc.line(a.x, y + rh, a.x + a.w, y + rh);
    y += rh;
  });
  return y;
}

const chip = (k, x, y, cols) => {
  k.box(x, y, 2.2, 2.2, cols[0] || INK);
  k.box(x + 2.2, y, 2.2, 2.2, cols[1] || '#ffffff');
  k.draw('#999999'); k.doc.setLineWidth(0.15); k.doc.rect(x, y, 4.4, 2.2, 'S');
};

// One team's score block. half: { size, text } adds the half-time score under it.
export function scoreBlock(k, R, side, x, y, w, size, half = null) {
  chip(k, x, y, R.colours[side]);
  k.font(half ? 11 : 9, 'bold'); k.ink(half ? DARK : MUTED);
  k.text(side === 'us' ? R.us : k.withName(R, (n) => n, w - 7), x + 6, y + 2.2);
  k.font(size, 'bold'); k.ink(INK); k.textFit(R.score[side], x, y + 3.8 + size * 0.36, w);
  if (half) { k.font(11); k.ink(DARK); k.textFit(half, x, y + 9.2 + size * 0.36, w, { min: 11 }); }
}

export function crest(k, R, x, y, size) {
  if (!R.crest) return false;
  try { k.doc.addImage(R.crest, 'PNG', x, y, size, size); return true; } catch { return false; }
}

export function header(k, R, pageNo, pageName) {
  const { doc } = k;
  const tx = crest(k, R, M, 5, 15) ? M + 19 : M;
  const bw = 46;
  const tw = PW - M - bw * 2 - 8 - tx; // up to the scores
  k.font(17, 'bold'); k.ink(INK);
  k.textFit(R.title, tx, 12, tw, { min: 11 });
  k.font(9); k.ink(MUTED);
  k.textFit(`${R.pages === 1 ? '' : `Page ${pageNo} of ${R.pages}: `}${pageName}  ·  ${R.stage} report${R.subtitle ? `  ·  ${R.subtitle}` : ''}`, tx, 18, tw);
  ['us', 'them'].forEach((side, i) => scoreBlock(k, R, side, PW - M - bw * 2 - 4 + i * (bw + 4), 6, bw, 15));
  k.draw(INK); doc.setLineWidth(0.8); doc.line(M, 23, PW - M, 23);
}

// Bottom line: the "Not confident" note, if any, and when the report was made.
export function footer(k, R) {
  k.draw(INK); k.doc.setLineWidth(0.3); k.doc.line(M, PH - 9, PW - M, PH - 9);
  if (R.notConfident) { k.font(10, 'bold'); k.ink(INK); k.textFit(R.notConfident, M, PH - 4.5, PW - 2 * M - 62, { min: 6 }); }
  k.font(7.5); k.ink(MUTED);
  k.text(`MSP Stats v${CONFIG.APP_VERSION}  ·  ${new Date().toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short' })}`, PW - M, PH - 4.5, { align: 'right' });
}

// ---------- pitch drawing (vertical, kicker's / our goal at the bottom) ----------
// toPage(a, d): a = metres across from the left, d = metres from the bottom goal line.
export function pitchOutline(k, ox, oy, s, cfg, opts = {}) {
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

export function marker(k, kind, x, y, r = 1.3) {
  const { doc } = k;
  const EDGE = '#03301a';
  doc.setLineWidth(0.3);
  if (kind === 'out') { k.draw(INK); doc.setLineWidth(0.6); doc.line(x - r, y - r, x + r, y + r); doc.line(x - r, y + r, x + r, y - r); }
  else if (kind === 'goal') { k.fill(KEPT); k.draw(EDGE); doc.circle(x, y, r * 1.2, 'FD'); doc.setLineWidth(0.4); doc.circle(x, y, r * 1.2 + 0.6, 'S'); }
  else if (kind === 'two_point') { k.fill(ORANGE); k.draw(EDGE); doc.circle(x, y, r, 'FD'); }
  else if (kind === 'point' || kind === 'won') { k.fill(KEPT); k.draw(EDGE); doc.circle(x, y, r, 'FD'); }
  else { k.draw(LOST); doc.setLineWidth(0.5); doc.circle(x, y, r * 0.87, 'S'); } // a miss, or a kickout they won: same overall size as a point
}

export function legend(k, x, y, items, size = 8.5) {
  k.font(size); let cx = x;
  const g = size / 8.5;
  for (const [kind, label] of items) {
    const pad = kind === 'goal' ? 1.2 : 0;
    marker(k, kind, cx + 1.4 * g + pad, y - size * 0.12, 1.3 * g);
    k.ink(DARK); k.text(label, cx + 3.6 * g + 2 * pad, y);
    cx += 6 * g + 2 * pad + k.doc.getTextWidth(label);
  }
  return cx;
}

const SHOWN = 68; // metres of pitch on a shot map

// Half-pitch shot map in panel area a; shots in the attacking frame (target goal at y = L).
// Returns the y under the pitch. opts.legend false: the caller draws one for two maps.
export function shotMap(k, a, shotsIn, cfg, opts = {}) {
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const s = opts.scale ?? Math.min(a.w / W, (a.h - 12) / SHOWN);
  const ox = a.x + (a.w - W * s) / 2;
  // draw a full pitch flipped so their goal (y = L) is at the top, clipped to SHOWN metres
  const P = pitchOutline(k, ox, a.y, s, cfg, { lengthShown: SHOWN, flip: true });
  const order = { wide: 0, short: 0, blocked: 0, point: 1, two_point: 2, goal: 3 };
  const shots = shotsIn.filter((sh) => sh.x != null && L - sh.y <= SHOWN).sort((p, q) => order[p.outcome] - order[q.outcome]);
  for (const sh of shots) { const [px, py] = P(sh.x, L - sh.y); marker(k, sh.outcome, px, py, opts.r ?? 1.6); }
  const bottom = a.y + SHOWN * s;
  if (opts.legend === false) return bottom;
  shotLegend(k, ox, bottom + 5.5, opts.size);
  const off = notOnMap(shotsIn, cfg);
  if (off) { k.font(opts.size ?? 8.5); k.ink(DARK); k.text(`${off} not on map`, ox + W * s, bottom + (opts.offY ?? 5.5), { align: 'right' }); }
  return bottom;
}
export const shotLegend = (k, x, y, size) => legend(k, x, y, [['goal', 'Goal'], ['two_point', '2-pointer'], ['point', 'Point'], ['wide', 'Miss']], size);
export const notOnMap = (shots, cfg) => shots.filter((sh) => sh.x == null || cfg.PITCH.lengthM - sh.y > SHOWN).length;

// Where a team's kickouts landed. Both maps are from OUR view (we attack up
// the page), the same left and right as the half-time text.
export function kickoutMap(k, ox, oy, s, evs, team, cfg, r = 1.4) {
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const P = pitchOutline(k, ox, oy, s, cfg);
  const fromKicker = (d) => (team === 'ours' ? d : L - d);
  k.draw('#3d4a55'); k.doc.setLineWidth(0.35); k.doc.setLineDashPattern([1.5, 1], 0);
  for (const d of [cfg.KICKOUT.midStartM, longStartM(cfg)]) k.poly([P(0, fromKicker(d)), P(W, fromKicker(d))]);
  k.doc.setLineDashPattern([], 0);
  // Where it is kicked from: a small white ball on the middle of the kicker's 20 m line
  const [bx, by] = P(W / 2, fromKicker(20));
  k.fill('#ffffff'); k.draw(INK); k.doc.setLineWidth(0.35); k.doc.circle(bx, by, 1.0, 'FD');
  for (const ev of evs) {
    if (ev.x == null) continue;
    const [px, py] = P(ev.x, ev.y);
    marker(k, outcomeDef('kickout', ev.outcome).contest === 'out' ? 'out' : kickoutWeWon(ev) ? 'won' : 'lost', px, py, r);
  }
  return P;
}
export const kickoutLegend = (k, R, x, y, size) => legend(k, x, y, [['won', `${R.us} won`], ['lost', `${R.themShort} won`], ['out', 'Out']], size);

// Kickouts from our point of view, one column each. Clean + break + out adds
// up to the kickouts each team won.
export const KO_OUT_NOTE = 'Out = kicked out of play, so the other team\'s ball.';
export function kickoutRows(R, scope, name) {
  const on = { ours: R.tracked?.kickouts_ours !== false, theirs: R.tracked?.kickouts_theirs !== false };
  const ko = { ours: kickoutWho(scope, 'ours'), theirs: kickoutWho(scope, 'theirs') };
  const col = (f) => ['ours', 'theirs'].map((t) => (on[t] ? f(ko[t]) : 'not tracked'));
  const split = (f) => ['ours', 'theirs'].map((t) => (on[t] ? f(ko[t]) : ''));
  return [
    ['Taken', ...col((x) => x.taken)],
    [`${R.us} won`, ...split((x) => ndp(x.usWon))],
    ['   clean / break / out', ...split((x) => `${x.usClean} / ${x.usBreak} / ${x.usOut}`)],
    [`${name} won`, ...split((x) => ndp(x.themWon))],
    ['   clean / break / out', ...split((x) => `${x.themClean} / ${x.themBreak} / ${x.themOut}`)],
  ];
}
