// Draws the match reports on landscape A4. Half time: ONE page (pageHalfTime).
// Full time: a one-page summary, then the detail pages for what was tracked:
//   half by half, shooting, their shooting, kickouts, turnovers, attack chains.
// The phone version (tall pages) is in pdf-phone.js. All the numbers come from
// report-data.js; this file only draws.
// jsPDF is passed in, so the app can load it lazily (it's ~350 KB).

import { CONFIG, longStartM, matchConfig } from '../config.js';
import { filterByHalf, activeEvents } from '../log.js';
import { halfLabel, matchMinute, halfLengthMs, elapsedMs } from '../clock.js';
import { formatScore, chainSummary, turnoverSummary } from '../stats/index.js';
import { TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';
import { ratio } from '../stats/util.js';
import { buildReport, kickoutBattle, keptByDepth, shootingProfile, oppShootingProfile, momentum, turnoverReport, turnoverHow, kickoutFavourite, cardList, strengthSplit, matchEndMs, summaryFigures } from './report-data.js';
import { PW, PH, M, INK, MUTED, DARK, LINE, KEPT, LOST, GREY, KO_OUT_NOTE, kit, teamInks, inkColour, cardText, pc, nd, ndp, panel, table, notTracked, header, footer, scoreBlock, crest, shotMap, shotLegend, notOnMap, kickoutMap, kickoutLegend, kickoutRows } from './pdf-kit.js';
import { phonePages, PHONE_SIZE } from './pdf-phone.js';

export { inkColour, teamInks };

const signed = (n) => (n > 0 ? `+${n}` : String(n));

// ---------- full time page 1: the match on one page ----------
// Plain facts only. All text here is at least 11 pt.
function pageSummary(k, R, scope, meta, cfg) {
  const { doc } = k;
  const tx = crest(k, R, M, 5, 17) ? M + 21 : M;
  const tw = 158 - 6 - tx;
  k.font(20, 'bold'); k.ink(INK); k.textFit(R.title, tx, 12, tw, { min: 12 });
  k.font(11); k.ink(DARK);
  doc.splitTextToSize(R.subtitle || 'Full time', tw).slice(0, 2).forEach((line, i) => k.text(line, tx, 18 + i * 4.8));
  const ht = R.cols[0].sum.score;
  scoreBlock(k, R, 'us', 158, 5.5, 62, 24, `Half time ${formatScore(ht.us)}`);
  scoreBlock(k, R, 'them', 225, 5.5, 62, 24, `Half time ${formatScore(ht.them)}`);
  k.draw(INK); doc.setLineWidth(0.8); doc.line(M, 27, PW - M, 27);

  // The four figures, each half -> half. Only what was tracked.
  const figs = summaryFigures(scope, R.tracked, R.halves, R.themShort, cfg);
  const fw = (PW - 2 * M - 4 * (figs.length - 1)) / figs.length;
  figs.forEach((f, i) => {
    const x = M + i * (fw + 4);
    k.draw(LINE); doc.setLineWidth(0.25); doc.rect(x, 30, fw, 24, 'S');
    k.font(11, 'bold'); k.ink(DARK); k.textFit(f.label, x + 4, 35.5, fw - 6, { min: 11 });
    k.arrows(f.halves, x + 4, 44.5, fw - 6, 20);
    k.font(11); k.ink(DARK); k.text(f.total, x + 4, 51);
  });

  // Shot maps, theirs turned round to shoot at the top too.
  const S = shootingProfile(scope, 'all', cfg);
  const O = R.tracked?.opp_shots ? oppShootingProfile(scope, 'all', cfg) : null;
  const mapW = 68;
  let a = panel(k, M, 57, mapW, 60, `${R.us} shots`, R, 11);
  shotMap(k, a, R.shots, cfg, { scale: 0.8, legend: false });
  if (O) {
    const b = panel(k, M + mapW + 4, 57, mapW, 60, (n) => `${n} shots`, R, 11);
    shotMap(k, b, O.shotList, cfg, { scale: 0.8, legend: false });
  } else { // no map for them: our shooting split instead
    const b = panel(k, M + mapW + 4, 57, mapW, 60, `${R.us} shooting`, R, 11);
    table(k, b, ['', ''], shotSplit(S), { font: 11, min: 11, widths: [0.62, 0.38], rowH: 8.5 });
  }
  shotLegend(k, M, 127, 11);
  const off = notOnMap(R.shots, cfg) + (O ? notOnMap(O.shotList, cfg) : 0);
  if (off) { k.font(11); k.ink(DARK); k.text(`${off} not on map`, M + 140, 127, { align: 'right' }); }

  scoreChart(k, panel(k, M, 130, 140, 70, 'Scoreboard (points)', R, 11), R, momentum(scope, cfg, R.played));

  // Every scorer, one line each. Lines close up when there are a lot of them.
  a = panel(k, 158, 57, 62, 142, 'Scorers', R, 11);
  if (!R.scorers.length) { k.font(11); k.ink(DARK); k.text('No scores.', a.x, a.y + 4); }
  const rh = Math.min(5.8, (199 - a.y) / R.scorers.length);
  R.scorers.forEach((r, i) => {
    const y = a.y + 3.8 + i * rh;
    k.font(11, 'bold'); k.ink(INK); k.text(r.text, a.x + a.w, y, { align: 'right' });
    const w = a.w - doc.getTextWidth(r.text) - 2;
    k.font(11); k.textFit(r.name, a.x, y, w, { min: 11 });
  });

  // Cards and subs as lines. If they don't all fit, the full list is on page 2.
  const lines = cardAndSubLines(k, R, scope, meta, cfg, 62, true);
  a = panel(k, 225, 57, 62, 142, 'Cards and subs', R, 11);
  const room = Math.floor((199 - a.y - 4) / 5.2) + 1;
  R.moreCards = lines.length > room;
  k.font(11);
  lines.slice(0, R.moreCards ? room - 1 : room).forEach((l, i) => {
    k.font(11, l.bold ? 'bold' : 'normal'); k.ink(INK); k.text(l.text, a.x, a.y + 4 + i * 5.2);
  });
  if (R.moreCards) { k.ink(DARK); k.font(11); k.text('Full list on page 2', a.x, a.y + 4 + (room - 1) * 5.2); }

  k.draw(INK); doc.setLineWidth(0.3); doc.line(M, PH - 9, PW - M, PH - 9);
  k.font(11, 'bold'); k.ink(INK);
  if (R.notConfident) k.textFit(R.notConfident, M, PH - 4, PW - 2 * M - 30, { min: 8 });
  k.font(11); k.ink(DARK); k.text(`Page 1 of ${R.pages}`, PW - M, PH - 4, { align: 'right' });
}

const shotSplit = (S) => [
  ['Inside the arc', ndp(S.inside)],
  ['Beyond the arc', ndp(S.outside)],
  ['From play', ndp(S.fromPlay)],
  ['From frees', ndp(S.fromFree)],
  ['Wide / short / blocked', S.shots ? `${S.wide} / ${S.short} / ${S.blocked}` : '-'],
];

// "1st 12' yellow, Byrne (6)" and "2nd 10' Burke on for Nolan", wrapped to w.
export function cardAndSubLines(k, R, scope, meta, cfg, w, headings = false, size = 11) {
  const played = meta.clock?.played ?? {};
  // A bin that runs past the last half played is just "to the end".
  const binEnd = (ms) => { const t = atText(ms, played, cfg); return t.startsWith('ET') && !R.halves.includes(3) ? 'the end' : t; };
  const cards = cardList(scope, meta.lineup ?? [], played, cfg).map((c) => {
    const who = c.team === 'ours' ? c.who : `${R.themShort}${c.who ? ` ${c.who}` : ''}`;
    return `${halfLabel(c.half).replace(' half', '')} ${matchMinute(c.timeMs)}' ${c.colour}, ${who}${c.binUntilMs != null ? ` (bin to ${binEnd(c.binUntilMs)})` : ''}`;
  });
  const wrap = (list) => { k.font(size); return list.flatMap((s) => k.doc.splitTextToSize(s, w)).map((text) => ({ text })); };
  const none = [{ text: 'None.' }];
  const c = cards.length ? wrap(cards) : none;
  const s = R.subs.length ? wrap(R.subs.map((x) => x.replace("'  ", "' "))) : none;
  if (!headings) return [...(cards.length ? c : []), ...(R.subs.length ? s : [])];
  const t = R.total.cards;
  k.font(size, 'bold');
  const head = k.doc.splitTextToSize(cards.length ? `Cards: ${R.us} ${cardText(t.ours)}, ${R.themShort} ${cardText(t.theirs)}` : 'Cards: none', w).map((text) => ({ text, bold: true }));
  return [...head, ...(cards.length ? c : []), { text: '' }, { text: 'Subs', bold: true }, ...s];
}

function scoreChart(k, a, R, mo) {
  const { doc } = k;
  const { us: cUs, them: cThem } = teamInks(R.colours);
  const cx = a.x + 8; const cw = a.w - 8 - 27; const cy = a.y; const ch = a.h - 13;
  const maxP = Math.max(4, mo.final.us, mo.final.them);
  const step = maxP > 60 ? 20 : maxP > 30 ? 10 : maxP > 12 ? 5 : 2;
  const topP = Math.ceil(maxP / step) * step;
  const X = (t) => cx + (cw * t) / mo.end;
  const Y = (p) => cy + ch - (ch * p) / topP;
  k.font(11); k.ink(DARK); k.draw('#d9dde1'); doc.setLineWidth(0.2);
  for (let p = 0; p <= topP; p += step) { doc.line(cx, Y(p), cx + cw, Y(p)); k.text(String(p), cx - 2, Y(p) + 1.4, { align: 'right' }); }
  // Minutes of each half, so they match the times in the lists.
  k.draw('#7d8791'); doc.setLineDashPattern([1, 1], 0);
  for (const hm of mo.halfMarks) doc.line(X(hm.t), cy, X(hm.t), cy + ch);
  doc.setLineDashPattern([], 0);
  const starts = [{ half: 1, t: 0 }, ...mo.halfMarks];
  starts.forEach((s) => k.text(['1st half', '2nd half', 'ET', ''][s.half - 1], X(s.t) + 1, cy + ch + 5));
  const stepLine = (pts, c) => {
    k.draw(c); doc.setLineWidth(0.8);
    const path = [];
    pts.forEach((p, i) => { if (i) path.push([X(p.t), Y(pts[i - 1].pts)]); path.push([X(p.t), Y(p.pts)]); });
    path.push([X(mo.end), Y(pts.at(-1).pts)]);
    k.poly(path);
  };
  stepLine(mo.them, cThem);
  stepLine(mo.us, cUs);
  // Names at the ends of the lines, kept apart when the scores are close.
  let yu = Y(mo.final.us) + 1.4; let yt = Y(mo.final.them) + 1.4;
  const near = 4.6 - Math.abs(yu - yt);
  if (near > 0) { const up = mo.final.us >= mo.final.them ? -1 : 1; yu += (up * near) / 2; yt -= (up * near) / 2; }
  const low = Math.max(yu, yt) - (cy + ch + 0.5); // not onto the half names below
  if (low > 0) { yu -= low; yt -= low; }
  k.font(11, 'bold');
  k.ink(cUs); k.text(`${mo.final.us} ${R.us}`, X(mo.end) + 1.5, yu);
  k.ink(cThem); k.textFit(`${mo.final.them} ${R.themShort}`, X(mo.end) + 1.5, yt, 26, { min: 11 });
}

// ---------- half by half ----------
function pageHalves(k, R, scope, meta, cfg) {
  const halves = R.halves;
  const tr = R.tracked ?? {};
  const { us: cUs, them: cThem } = teamInks(R.colours);
  const both = tr.kickouts_ours !== false && tr.kickouts_theirs !== false;

  const cols = [...halves, ...(halves.length > 1 ? ['all'] : [])];
  const per = cols.map((h) => ({
    sum: R.cols.find((c) => c.label === (h === 'all' ? 'Total' : halfLabel(h))).sum,
    sp: shootingProfile(scope, h, cfg),
    op: oppShootingProfile(scope, h, cfg),
    kb: kickoutBattle(scope, h, cfg),
    to: h === 'all' ? turnoverReport(scope, []).total : turnoverReport(scope, [h]).halves[0],
  }));
  const row = (label, f) => [label, ...per.map(f)];
  const each = (x) => (x == null ? '-' : x.toFixed(2));
  const rows = [
    row(`${R.us} score`, (p) => formatScore(p.sum.score.us)),
    row(`${R.themShort} score`, (p) => formatScore(p.sum.score.them)),
    row(`${R.us} attacks`, (p) => p.sum.attacks.attacks),
    row(`${R.us} attacks scored`, (p) => pc(p.sum.attacks.conversion)),
    row(`${R.us} shots scored`, (p) => ndp(p.sp.accuracy)),
    row(`${R.us} points per shot`, (p) => each(p.sp.ptsPerShot)),
    ...(tr.opp_shots ? [row(`${R.themShort} shots scored`, (p) => ndp(p.op.accuracy)), row(`${R.themShort} points per shot`, (p) => each(p.op.ptsPerShot))] : []),
    ...(tr.kickouts_ours === false ? [] : [row(`${R.us} kickouts kept`, (p) => ndp(p.kb.us.kept))]),
    ...(tr.kickouts_theirs === false ? [] : [row(`${R.themShort} kickouts we won`, (p) => ndp(p.kb.us.oppWon))]),
    ...(both ? [row('All kickouts we won', (p) => ndp(p.kb.us.totalWon))] : []),
    tr.turnovers ? row('Turnovers won v lost', (p) => `${p.to.won} v ${p.to.lost}`) : row('Turnovers lost in attack', (p) => p.to.inAttack),
    row(`Cards ${R.us}`, (p) => cardText(p.sum.cards.ours)),
    row(`Cards ${R.themShort}`, (p) => cardText(p.sum.cards.theirs)),
  ];
  const more = R.moreCards ? cardAndSubLines(k, R, scope, meta, cfg, 88, false, 8) : [];
  let a = panel(k, M, 28, 185, 167, 'Half by half');
  const y = table(k, a, ['', ...cols.map((h) => (h === 'all' ? 'Total' : halfLabel(h)))], rows,
    { widths: [0.31, ...cols.map(() => 0.69 / cols.length)], font: 11, headFont: 10, rowH: more.length ? 7 : Math.min(10.5, 152 / rows.length) });
  // Cards and subs in full, only when the first page had no room for them all.
  if (more.length) {
    a = panel(k, M, y + 3, 185, 197 - y - 3, 'All cards and subs');
    const half = Math.ceil(more.length / 2);
    const rh = Math.min(4.2, (198 - a.y) / half);
    k.font(8); k.ink(INK);
    more.forEach((l, i) => k.text(l.text, a.x + (i >= half ? 95 : 0), a.y + 2 + (i % half) * rh));
  }

  // Goals and 2-pointers, with the score as it stood.
  const mo = momentum(scope, cfg, R.played);
  a = panel(k, 203, 28, 84, 100, 'Goals and 2-pointers');
  if (!mo.big.length) { k.font(10); k.ink(MUTED); k.text('None.', a.x, a.y + 4); }
  const max = 15;
  const shown = mo.big.slice(0, mo.big.length > max ? max - 1 : max);
  shown.forEach((b, i) => {
    const yy = a.y + i * 6.8;
    k.box(a.x, yy, 1.4, 5, b.team === 'us' ? cUs : cThem);
    k.font(9.5, 'bold'); k.ink(INK);
    k.text(`${halfLabel(b.half).replace(' half', '')} ${matchMinute(b.timeMs)}'`, a.x + 3, yy + 3.7);
    k.text(b.running, a.x + a.w, yy + 3.7, { align: 'right' });
    k.font(9.5);
    const what = b.kind === 'goal' ? 'goal' : '2-pointer';
    k.textFit(b.team === 'us' ? `${what}${b.player != null ? `, ${R.lineupName(b.player)}` : ''}` : `${what}, ${R.themShort}`, a.x + 19, yy + 3.7, a.w - 19 - 25);
  });
  if (mo.big.length > max) { k.font(9); k.ink(MUTED); k.text(`+${mo.big.length - shown.length} more`, a.x + 3, a.y + shown.length * 6.8 + 3.7); }

  menOnPitch(k, panel(k, 203, Math.min(144, a.y + Math.min(max, mo.big.length + 1) * 6.8 + 8), 84, 52, 'Score by men on the pitch'), R, scope, meta, cfg);
  footer(k, R);
}

function menOnPitch(k, a, R, scope, meta, cfg) {
  const played = meta.clock?.played ?? {};
  // Clock as it stands now (it may still be running when the report is made).
  const clock = meta.clock ? { ...meta.clock, bankedMs: elapsedMs(meta.clock, Date.now()) } : { half: 1, bankedMs: 0, played };
  const split = strengthSplit(scope, played, matchEndMs(scope, clock, cfg), cfg);
  const rh = Math.min(6.2, 30 / split.length);
  const y = table(k, a, [`${R.us} v ${R.themShort}`, 'Time', R.us, R.themShort, 'Diff'],
    split.map((r) => [r.key, `${Math.round(r.ms / 60000)} min`, r.us, r.them, signed(r.us - r.them)]),
    { widths: [0.3, 0.2, 0.15, 0.2, 0.15], font: Math.min(10, rh * 2.2), rowH: rh });
  k.font(7.5); k.ink(MUTED);
  k.doc.text(k.doc.splitTextToSize('Points scored at each number, from black and red cards.', a.w), a.x, y + 4);
}

// Match ms -> "2nd 5'" using the real length of past halves.
function atText(ms, played, cfg) {
  let t = ms;
  for (let h = 1; h < 4; h++) {
    const len = played?.[h] ?? halfLengthMs(h, cfg);
    if (t < len) return `${halfLabel(h).replace(' half', '')} ${matchMinute(t)}'`;
    t -= len;
  }
  return `${halfLabel(4)} ${matchMinute(t)}'`;
}

// ---------- shooting, one page per team ----------
// Theirs has no players and no attacks (JJ, 2026-12-13), the rest is the same.
function pageShooting(k, R, scope, cfg, side) {
  const ours = side === 'us';
  const prof = (h) => (ours ? shootingProfile(scope, h, cfg) : oppShootingProfile(scope, h, cfg));
  const S = prof('all');
  const A = R.total.attacks;
  const { doc } = k;

  const tiles = [
    ['Shots scored', nd(S.accuracy)],
    ['% of shots scored', pc(S.accuracy)],
    ['Points per shot', S.ptsPerShot == null ? '-' : S.ptsPerShot.toFixed(2)],
    ours ? ['% of attacks scored', pc(A.conversion)] : ['Points from shots', S.shots ? S.points : '-'],
  ];
  tiles.forEach(([label, val], i) => {
    const x = M + (i % 2) * 52.5;
    const y = 28 + Math.floor(i / 2) * 19;
    k.draw(LINE); doc.setLineWidth(0.25); doc.rect(x, y, 51.5, 17, 'S');
    k.font(17, 'bold'); k.ink(INK); k.text(val, x + 4, y + 8.7);
    k.font(9.5); k.ink(DARK); k.text(label, x + 4, y + 14);
  });

  const noShot = R.total.score.them.total - S.points; // + Score button, no spot logged
  const rows = [
    ...(ours ? [['Attacks', A.attacks], ['Attacks ending without a shot', A.noShot]] : []),
    ['Two-pointers / shots beyond the arc', nd(S.twoPointers)],
    ['Scored inside the arc', ndp(S.inside)],
    ['Scored beyond the arc', ndp(S.outside)],
    ['Scored from play', ndp(S.fromPlay)],
    ['Scored from frees', ndp(S.fromFree)],
    ['Wide', S.wide],
    ['Dropped short', S.short],
    ['Blocked or saved', S.blocked],
    ...(!ours && noShot ? [['Points with no shot logged', noShot]] : []),
  ];
  const a = panel(k, M, 68, 104, 127, ours ? `${R.us} shooting` : (n) => `${n} shooting`, R);
  table(k, a, ['', ''], rows, { widths: [0.68, 0.32], rowH: 9 });

  shotMap(k, panel(k, 118, 28, 124, 120, ours ? `${R.us} shot map` : (n) => `${n} shot map (at our goal)`, R), ours ? R.shots : S.shotList, cfg, { scale: 1.45, size: 9 });
  byHalfShots(k, panel(k, 246, 28, 41, 120, 'By half'), R, prof);
  distanceBands(k, panel(k, 118, 153, 169, 41, 'Shots scored by distance'), S.bands, teamInks(R.colours)[side]);
  footer(k, R);
}

function byHalfShots(k, a, R, prof) {
  R.halves.forEach((h, i) => {
    const P = prof(h);
    const y = a.y + i * 27;
    k.font(10, 'bold'); k.ink(INK); k.text(halfLabel(h), a.x, y + 3);
    k.font(10);
    if (!P.shots) { k.text('No shots', a.x, y + 8.5); return; }
    [`${P.scores}/${P.shots} scored (${P.accuracy.pct}%)`, `${P.ptsPerShot.toFixed(2)} per shot`, `${P.wide} wide, ${P.short + P.blocked} other`]
      .forEach((s, j) => k.textFit(s, a.x, y + 8.5 + j * 5, a.w));
  });
}

function distanceBands(k, a, bands, colour) {
  const max = Math.max(1, ...bands.map((b) => b.d));
  bands.forEach((b, i) => {
    const yy = a.y - 1 + i * 10;
    k.font(10, 'bold'); k.ink(INK); k.text(b.label, a.x, yy + 4);
    const bx = a.x + 28; const bw = a.w - 28 - 50;
    k.box(bx, yy, (bw * b.d) / max, 5.6, '#d7dde3');
    if (b.n) k.box(bx, yy, (bw * b.n) / max, 5.6, colour);
    k.font(10); k.ink(INK);
    k.text(b.d ? `${b.n}/${b.d}  (${b.pct}%)` : '-', a.x + a.w - 18, yy + 4, { align: 'right' });
    k.ink(MUTED); k.text(b.d ? `${b.points} pts` : '', a.x + a.w, yy + 4, { align: 'right' });
  });
}

// ---------- kickouts ----------
function pageKickouts(k, R, scope, cfg) {
  const on = { ours: R.tracked?.kickouts_ours !== false, theirs: R.tracked?.kickouts_theirs !== false };
  const { us: cUs } = teamInks(R.colours);

  let a = panel(k, M, 28, 104, 62, 'Who won the ball');
  const B = kickoutBattle(scope, 'all', cfg);
  const rows = kickoutRows(R, scope, R.themShort);
  let y = table(k, a, ['', `${R.us} kickouts`, `${R.themShort} kickouts`], rows, { widths: [0.42, 0.29, 0.29], rowH: 8.5 });
  k.font(9); k.ink(DARK); k.text(KO_OUT_NOTE, a.x + 1, y + 5);
  if (on.ours && on.theirs) { k.font(11, 'bold'); k.ink(INK); k.text(`All kickouts won by ${R.us}: ${ndp(B.us.totalWon)}`, a.x + 1, y + 13); }

  // Won by us, by how far out it landed
  a = panel(k, M, 114, 104, 80, `Won by ${R.us}, by length`);
  const depth = { ours: keptByDepth(scope, 'ours', 'all', cfg), theirs: keptByDepth(scope, 'theirs', 'all', cfg) };
  const names = [['short', 'Short', `under ${cfg.KICKOUT.midStartM} m`], ['mid', 'Mid', `${cfg.KICKOUT.midStartM} to ${longStartM(cfg)} m`], ['long', 'Long', `over ${longStartM(cfg)} m`]];
  const cw = (a.w - 26) / 2;
  k.font(9, 'bold'); k.ink(MUTED);
  k.textFit(`${R.us} kickouts`, a.x + 26, a.y + 2, cw - 2); k.textFit(`${R.themShort} kickouts`, a.x + 26 + cw, a.y + 2, cw - 2);
  names.forEach(([z, label, range], i) => {
    const yy = a.y + 8 + i * 19;
    k.font(10, 'bold'); k.ink(INK); k.text(label, a.x, yy + 3.4);
    k.font(8.5); k.ink(MUTED); k.text(range, a.x, yy + 7.6);
    ['ours', 'theirs'].forEach((team, j) => {
      const bx = a.x + 26 + j * cw; const bw = cw - 14;
      if (!on[team]) { if (!i) { k.font(10); k.ink(MUTED); k.text('not tracked', bx, yy + 4.2); } return; }
      const r = depth[team][z];
      const won = team === 'ours' ? r.n : r.d - r.n;
      k.box(bx, yy, bw, 5.6, '#e9ecef');
      if (r.d) k.box(bx, yy, (bw * won) / r.d, 5.6, cUs);
      k.font(10); k.ink(INK); k.text(r.d ? `${won}/${r.d}` : '-', bx + bw + 1.5, yy + 4.2);
    });
  });

  // Landing maps
  const { lengthM: L, widthM: W } = cfg.PITCH;
  const s = 0.9;
  [['ours', () => `${R.us} kickouts`], ['theirs', (n) => `${n} kickouts`]].forEach(([team, title], i) => {
    const p = panel(k, 120 + i * 86, 28, 81, 165, title, R);
    if (!on[team]) { notTracked(k, p, team === 'ours' ? `${R.us} kickouts` : `${R.themShort} kickouts`); return; }
    kickoutMap(k, p.x, p.y, s, R.kickouts[team], team, cfg);
    // SHORT / MID / LONG up the side, turned to fit the gap between the maps
    const ends = [[0, cfg.KICKOUT.midStartM], [cfg.KICKOUT.midStartM, longStartM(cfg)]];
    [...ends.map((e, j) => [j ? 'Mid' : 'Short', (e[0] + e[1]) / 2]), ['Long', longStartM(cfg) + 12]].forEach(([t, d]) => {
      const up = team === 'ours' ? d : L - d;
      k.font(8, 'bold'); k.ink(MUTED); k.text(t, p.x + W * s + 3.6, p.y + (L - up) * s + k.doc.getTextWidth(t) / 2, { angle: 90 });
    });
    const below = p.y + L * s + 6;
    kickoutLegend(k, R, p.x, below, 9);
    const noSpot = R.kickouts[team].filter((e) => e.x == null).length;
    if (noSpot) { k.font(9); k.ink(MUTED); k.text(`${noSpot} not on map`, p.x + p.w, below + 5, { align: 'right' }); }
  });
  k.font(9); k.ink(DARK); k.text(`${on.ours && on.theirs ? 'Both maps' : 'Map'} from our view: ${R.us} attack up the page. Left and right are as we attack.`, 120, 28 + 10 + L * s + 17);
  footer(k, R);
}

// ---------- turnovers ----------
function pageTurnovers(k, R, scope, meta) {
  const { doc } = k;
  const halves = R.halves;
  const tracked = !!R.tracked?.turnovers;
  const T = turnoverReport(scope, halves, meta.lineup ?? [], tracked);

  const tiles = tracked
    ? [['Won', T.total.won], ['Lost', T.total.lost], ['Balance', signed(T.total.balance)]]
    : [['Lost in attack', T.total.inAttack]];
  tiles.forEach(([label, val], i) => {
    const x = M + i * 45.7;
    k.draw(LINE); doc.setLineWidth(0.25); doc.rect(x, 28, 43.6, 18, 'S');
    k.font(17, 'bold'); k.ink(INK); k.text(String(val), x + 4, 37);
    k.font(9.5); k.ink(DARK); k.text(label, x + 4, 42.8);
  });
  if (!tracked) {
    k.font(9.5); k.ink(MUTED);
    doc.text(doc.splitTextToSize('Turnovers won, and lost outside an attack, not tracked this match.', 84), M + 49, 35);
  }

  let a = panel(k, M, 52, 135, 50, 'By half');
  const tRow = (label, c) => (tracked ? [label, c.won, c.inAttack, c.other, signed(c.balance)] : [label, c.inAttack]);
  const tRows = T.halves.map((h) => tRow(halfLabel(h.half), h));
  if (halves.length > 1) tRows.push(tRow('Total', T.total));
  table(k, a, tracked ? ['', 'Won', 'Lost in attack', 'Lost before attack', 'Balance'] : ['', 'Lost in attack'], tRows,
    { widths: tracked ? [0.2, 0.14, 0.22, 0.26, 0.18] : [0.6, 0.4], rowH: tRows.length > 3 ? 6.4 : 8, boldLast: halves.length > 1 });

  // How the ball was lost (optional tap): only when some reasons were tapped.
  const H = turnoverHow(scope, halves);
  if (H.tapped) {
    a = panel(k, M, 112, 135, 82, `How ${R.us} lost the ball`);
    const cols = halves.length > 1 ? [...H.halves, { half: 'all', ...H.total }] : H.halves;
    const types = [...Object.entries(TURNOVER_LOST_HOW), ...(H.total.unset ? [['unset', { label: 'Not recorded' }]] : [])];
    const y = table(k, a, ['', ...cols.map((c) => (c.half === 'all' ? 'Total' : halfLabel(c.half)))],
      types.map(([id, t]) => [t.label, ...cols.map((c) => c[id])]), { widths: [0.4, ...cols.map(() => 0.6 / cols.length)], rowH: 8 });
    if (tracked) {
      const w = Object.entries(TURNOVER_HOW).map(([id, t]) => `${t.label.toLowerCase()} ${H.won[id]}`).join(', ');
      k.font(10); k.ink(INK);
      doc.text(doc.splitTextToSize(`Won: ${w}${H.won.unset ? `, not recorded ${H.won.unset}` : ''}`, a.w), a.x + 1, y + 7);
    }
  }

  // Every player who won or lost one: lines close up when there are a lot.
  a = panel(k, 155, 28, 132, 167, 'By player');
  if (!T.players.length) { k.font(10); k.ink(MUTED); k.text('No turnovers logged.', a.x, a.y + 4); } else {
    const rh = Math.min(7.5, 153 / T.players.length);
    table(k, a, tracked ? ['Player', 'Lost', 'Won', 'Balance'] : ['Player', 'Lost in attack'],
      T.players.map((p) => (tracked ? [p.name, p.lost, p.won, signed(p.net)] : [p.name, p.lost])),
      { widths: tracked ? [0.52, 0.15, 0.15, 0.18] : [0.6, 0.4], font: Math.min(10, rh * 2.1), rowH: rh });
  }
  footer(k, R);
}

// ---------- attack chains (only when tracked) ----------
// How each attack started -> how it ended.
function pageChains(k, R, scope) {
  const { doc } = k;
  const halves = R.halves;
  const cols = [...halves, ...(halves.length > 1 ? ['all'] : [])];
  const per = cols.map((h) => chainSummary(scope, h));
  const tot = chainSummary(scope);
  const shown = tot.rows.filter((r) => r.id !== 'unknown' || r.attacks);

  // Turnover-won starts split by how the ball was won (only types that happened).
  const hows = tot.byHow.filter((h) => h.attacks);
  const lines = shown.flatMap((r) => [{ ...r, key: 'rows' }, ...(r.id === 'turnover' ? hows.map((h) => ({ ...h, key: 'byHow', label: `   - ${h.label}` })) : [])]);
  let a = panel(k, M, 28, 165, 120, 'Scores / attacks, by how the attack started');
  let y = table(k, a, ['', ...cols.map((h) => (h === 'all' ? 'Total' : halfLabel(h)))],
    [...lines.map((r) => [r.label, ...per.map((p) => ndp(p[r.key].find((x) => x.id === r.id).conversion))]),
      ['All attacks', ...per.map((p) => ndp(ratio(p.rows.reduce((n, r) => n + r.score, 0), p.attacks)))]],
    { widths: [0.33, ...cols.map(() => 0.67 / cols.length)], font: 10.5, rowH: 9.5, boldLast: true });
  k.font(9); k.ink(MUTED);
  doc.text(doc.splitTextToSize(`Start known for ${tot.known.n} of ${tot.known.d} attacks. An attack starts from the last time we won the ball before it. "Start not logged" means no ball won was logged before that attack, usually a turnover won that was missed. It is never guessed.`, 165), M, y + 7);

  // Bars: one per start, length = attacks, split by how they ended.
  a = panel(k, 183, 28, 104, 150, 'How they ended');
  const max = Math.max(1, ...shown.map((r) => r.attacks));
  shown.forEach((r, i) => {
    y = a.y + i * 24;
    k.font(10, 'bold'); k.ink(INK); k.text(r.label, a.x, y + 3.5);
    k.font(10); k.ink(MUTED); k.text(`${r.attacks} attack${r.attacks === 1 ? '' : 's'}`, a.x + a.w, y + 3.5, { align: 'right' });
    let x = a.x;
    for (const [n, c] of [[r.score, KEPT], [r.miss, LOST], [r.turnover, GREY]]) {
      const w = (a.w * n) / max;
      if (w) { k.box(x, y + 6, w, 7, c); if (w > 5) { k.font(10, 'bold'); k.ink('#ffffff'); k.text(String(n), x + w / 2, y + 10.8, { align: 'center' }); } }
      x += w;
    }
    if (!r.attacks) { k.draw(LINE); doc.setLineWidth(0.2); doc.line(a.x, y + 9, a.x + a.w, y + 9); }
  });
  const ly = a.y + shown.length * 24;
  [[KEPT, 'Score'], [LOST, 'Missed shot'], [GREY, 'Turnover']].forEach(([c, l], i) => {
    k.box(a.x + i * 32, ly, 3.4, 3.4, c); k.font(9.5); k.ink(DARK); k.text(l, a.x + i * 32 + 5, ly + 2.9);
  });
  footer(k, R);
}

// ---------- half time: one page (JJ 2026-12-18) ----------
// "Where are we doing badly?" Big numbers on top, both shot maps on the
// left, how we lost the ball and the kickout battle on the right. No flags.
function pageHalfTime(k, R, scope, meta, cfg) {
  const { doc } = k;
  const tr = meta.tracked ?? {};
  const on = { ours: tr.kickouts_ours !== false, theirs: tr.kickouts_theirs !== false };
  const B = kickoutBattle(scope, 'all', cfg);
  const T = turnoverSummary(scope);
  const mostLost = turnoverReport(scope, [], meta.lineup ?? []).mostLostText;
  const S = shootingProfile(scope, 'all', cfg);
  const O = tr.opp_shots ? oppShootingProfile(scope, 'all', cfg) : null;
  const lostHow = T.lostHow;
  const tapped = T.lost - lostHow.unset;

  // Top strip: 4 big numbers.
  const koTile = () => {
    if (on.ours && on.theirs) return ['Kickouts won (all)', B.total ? `${B.us.totalWon.pct}%` : '-', B.total ? [`${B.us.totalWon.n} of ${B.total} kickouts`, `own kept ${nd(B.us.kept)}  ·  theirs won ${nd(B.us.oppWon)}`] : ['none logged']];
    if (on.ours) return ['Own kickouts kept', nd(B.us.kept), [pc(B.us.kept), 'their kickouts not tracked']];
    if (on.theirs) return ['Their kickouts won', nd(B.us.oppWon), [pc(B.us.oppWon), 'own kickouts not tracked']];
    return ['Kickouts', '-', ['not tracked this match']];
  };
  const tiles = [
    koTile(),
    tr.turnovers
      ? ['Turnovers won v lost', `${T.won} v ${T.lost}`, [`balance ${signed(T.balance)}`, ...(mostLost ? [`most lost: ${mostLost}`] : [])]]
      : ['Turnovers lost in attack', String(T.lost), ['other turnovers not tracked', ...(mostLost ? [`most lost: ${mostLost}`] : [])]],
    ['Shots scored', S.shots ? `${S.scores}/${S.shots}` : '-', S.shots ? [`${pc(S.accuracy)} of shots`, `attacks scored ${nd(R.total.attacks.conversion)}`] : ['no shots yet']],
    // On the ball: only frees that lost us possession are logged.
    ['Frees given away on the ball', tapped ? String(lostHow.free) : '-', [tapped ? (lostHow.unset ? `${lostHow.unset} turnover${lostHow.unset === 1 ? '' : 's'} with no reason` : `while ${R.us} had the ball`) : 'reasons not recorded', ...(O ? [`shots from frees, ${R.themShort}: ${O.fromFree.d}`] : [])]],
  ];
  const tw = (PW - 2 * M - 3 * 4) / 4;
  tiles.forEach(([label, val, sub], i) => {
    const x = M + i * (tw + 4);
    k.draw(LINE); doc.setLineWidth(0.25); doc.rect(x, 27, tw, 31, 'S');
    k.font(9, 'bold'); k.ink(DARK); k.textFit(label.toUpperCase(), x + 4, 32.5, tw - 6);
    k.font(24, 'bold'); k.ink(INK); k.text(val, x + 4, 43);
    k.font(9.5); k.ink(DARK);
    // The last line may wrap (names on a tie), three lines in all.
    const lines = sub.flatMap((line, j) => (j === sub.length - 1 ? doc.splitTextToSize(line, tw - 8) : [line]));
    lines.slice(0, 3).forEach((line, j) => k.textFit(line, x + 4, 48.2 + j * 4, tw - 6));
  });

  // Panel with a bigger title (this page is read at a glance).
  const hpanel = (x, y, w, h, title) => panel(k, x, y, w, h, title, R, 10);
  const big = { font: 11, headFont: 9.5, headInk: DARK };

  // Left: shot maps, ours and theirs (theirs turned to shoot at the top too).
  const maps = [[() => `${R.us} shots`, R.shots, S], ...(O ? [[(n) => `${n} shots (at our goal)`, O.shotList, O]] : [])];
  const mw = O ? 68 : 140;
  maps.forEach(([title, shots, P], i) => {
    const a = hpanel(M + i * (mw + 4), 63, mw, 133, title);
    const s = O ? 0.8 : 1.05;
    shotMap(k, a, shots, cfg, { scale: s, offY: 10 });
    const rows = [
      ['Inside the arc', ndp(P.inside)],
      ['Beyond the arc', ndp(P.outside)],
      ['From play', ndp(P.fromPlay)],
      ['From frees', ndp(P.fromFree)],
      ['Wide / short / blocked', P.shots ? `${P.wide ?? 0} / ${P.short ?? 0} / ${P.blocked ?? 0}` : '-'],
    ];
    table(k, { ...a, y: a.y + 68 * s + 15 }, ['', ''], rows, { ...big, widths: [0.6, 0.4], rowH: 7.6 });
  });
  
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
  if (!tr.turnovers) { k.font(9); k.ink(DARK); k.text('Attacks that ended in a turnover. Other turnovers not tracked.', a.x, a.y + 5 * 9.4 + 2); }

  // Right: kickouts, ours and theirs, who won them.
  a = hpanel(rx, 127, rw, 69, 'Kickouts: who won them');
  if (!on.ours && !on.theirs) notTracked(k, a, 'Kickouts');
  else {
    table(k, a, ['', `${R.us} kickouts`, `${R.themShort} kickouts`], kickoutRows(R, scope, R.themShort), { ...big, widths: [0.44, 0.28, 0.28], rowH: 7.4 });
    let y = a.y + 48.8;
    // Where their kickouts go most (one plain line, JJ 2026-12-22).
    if (on.theirs) {
      const F = kickoutFavourite(scope, 'theirs', cfg);
      const side = (s) => (s === 'centre' ? 'down the middle' : `to our ${s}`);
      const txt = (n) => (F.zone ? `${n} kickouts: most often ${F.zone.depth} ${side(F.zone.side)} (${F.n} of ${F.d})` : `${n} kickouts: no clear favourite yet (${F.d} with a spot)`);
      k.font(11.5, 'bold'); k.ink(INK); k.textFit(k.withName(R, txt, a.w), a.x, y, a.w);
      k.font(9); k.ink(DARK); k.text('Our right = the side of our 10 and 13, as we attack their goal.', a.x, y + 5);
      y += 9.5;
    }
    k.font(9); k.ink(DARK); k.text(KO_OUT_NOTE, a.x, y);
  }

  footer(k, R);
}

// stage: 'half', 'full' or 'phone' (full time on tall pages).
// crest: optional PNG data URL of the club crest for the page header.
export function makeReportPdf(JsPDF, meta, log, stage, cfgIn = CONFIG, crestPng = null) {
  const cfg = matchConfig(meta, cfgIn); // this match's half length
  const half = stage === 'half';
  const R = buildReport(meta, log, half ? 'half' : 'full', cfg);
  R.crest = crestPng;
  R.played = meta.clock?.played ?? {};
  const scope = half ? filterByHalf(activeEvents(log), 1) : activeEvents(log);
  R.lineupName = (num) => {
    const s = R.scorers.find((r) => r.player === num);
    return s ? s.name : `#${num}`;
  };
  const phone = stage === 'phone';
  const doc = new JsPDF({ orientation: phone ? 'portrait' : 'landscape', unit: 'mm', format: phone ? PHONE_SIZE : 'a4' });
  doc.setProperties({ title: `${R.title} - ${R.stage} report`, creator: 'MSP Stats' });
  const k = kit(doc);
  if (phone) { phonePages(k, R, scope, meta, cfg, cardAndSubLines); return doc; }
  if (half) { // one page (JJ 2026-12-18)
    R.pages = 1;
    header(k, R, 1, 'Where we stand');
    pageHalfTime(k, R, scope, meta, cfg);
    return doc;
  }
  const tr = meta.tracked ?? {};
  const pages = [
    ['Half by half', () => pageHalves(k, R, scope, meta, cfg)],
    ['Shooting', () => pageShooting(k, R, scope, cfg, 'us')],
    ...(tr.opp_shots ? [[`${R.themShort} shooting`, () => pageShooting(k, R, scope, cfg, 'them')]] : []),
    ...(tr.kickouts_ours !== false || tr.kickouts_theirs !== false ? [['Kickouts', () => pageKickouts(k, R, scope, cfg)]] : []),
    ['Turnovers', () => pageTurnovers(k, R, scope, meta)],
    ...(tr.attack_chains ? [['Attack chains', () => pageChains(k, R, scope)]] : []),
  ];
  R.pages = pages.length + 1;
  pageSummary(k, R, scope, meta, cfg);
  pages.forEach(([name, drawPage], i) => { doc.addPage(); header(k, R, i + 2, name); drawPage(); });
  return doc;
}

export function reportFileName(meta, stage, cfg = CONFIG) {
  const opp = (meta.opposition || 'Opposition').replace(/[^a-z0-9]+/gi, '-');
  return `${cfg.TEAM_NAME}-v-${opp}_${{ half: 'HT_report', phone: 'FT_phone' }[stage] ?? 'FT_report'}.pdf`;
}
