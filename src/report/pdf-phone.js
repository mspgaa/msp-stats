// Full-time report for a phone: tall 100 x 200 mm pages, one topic a page, so
// it reads at full width with no zooming. All text is at least 11 pt.

import { formatScore } from '../stats/index.js';
import { TURNOVER_LOST_HOW } from '../events.js';
import { crest, DARK, INK, kickoutLegend, kickoutMap, kickoutRows, KO_OUT_NOTE, LINE, ndp, panel, scoreBlock, shotMap, table } from './pdf-kit.js';
import { oppShootingProfile, shootingProfile, summaryFigures, turnoverHow, turnoverReport } from './report-data.js';

export const PHONE_SIZE = [100, 200];
const [PW, PH] = PHONE_SIZE;
const M = 6;
const W = PW - 2 * M;
const BOTTOM = PH - 12; // last line of text sits above the page number

// cardAndSubLines comes from pdf.js (passed in, so the files don't import each other).
export function phonePages(k, R, scope, meta, cfg, cardAndSubLines) {
  const { doc } = k;
  const tr = R.tracked ?? {};
  const big = { font: 11, headFont: 11, headInk: DARK, min: 11 };
  const title = (y, t) => panel(k, M, y, W, 0, t, R, 12);
  let first = true;
  const page = () => { if (!first) doc.addPage(); first = false; };
  const topic = (t) => { page(); return title(5, t).y; };

  // Lines down the page, carrying on to a new page when it is full.
  const lines = (y, heading, n, draw, rh = 5.8) => {
    let yy = y;
    for (let i = 0; i < n; i++) {
      if (yy > BOTTOM) yy = topic(`${heading} (more)`) + 4;
      draw(i, yy); yy += rh;
    }
    return yy;
  };
  const wrapped = (s, y) => { k.font(11); k.ink(DARK); const l = doc.splitTextToSize(s, W); l.forEach((t, i) => k.text(t, M, y + i * 5)); return y + l.length * 5; };

  // 1: score, the figures, scorers
  page();
  const tx = crest(k, R, M, 5, 13) ? M + 16 : M;
  k.font(15, 'bold'); k.ink(INK); k.textFit(R.title, tx, 10.5, PW - M - tx, { min: 11 });
  k.font(11); k.ink(DARK); const sub = doc.splitTextToSize(R.subtitle || 'Full time', PW - M - tx);
  (sub.length > 2 ? doc.splitTextToSize(R.subtitleShort, PW - M - tx).slice(0, 2) : sub).forEach((l, i) => k.text(l, tx, 15.8 + i * 4.8));
  const ht = R.cols[0].sum.score;
  scoreBlock(k, R, 'us', M, 25, W / 2 - 2, 22, `HT ${formatScore(ht.us)}`);
  scoreBlock(k, R, 'them', M + W / 2 + 1, 25, W / 2 - 1, 22, `HT ${formatScore(ht.them)}`);
  k.draw(INK); doc.setLineWidth(0.6); doc.line(M, 45, PW - M, 45);
  let y = 45;
  for (const f of summaryFigures(scope, tr, R.halves, R.themShort, cfg)) {
    k.font(11); k.ink(DARK); k.textFit(f.label, M, y + 5.5, W, { min: 11 });
    k.font(11); k.text(f.total, PW - M, y + 12.3, { align: 'right' });
    k.arrows(f.halves, M, y + 12.3, W - doc.getTextWidth(f.total) - 2, 17);
    k.draw(LINE); doc.setLineWidth(0.2); doc.line(M, y + 14.6, PW - M, y + 14.6);
    y += 14.6;
  }
  k.font(11); k.ink(DARK); k.text(`${R.halves.length > 2 ? 'Each half in order' : '1st half, then 2nd half'}.`, M, y + 5.5);
  y += 6;
  if (R.notConfident) y = wrapped(R.notConfident, y + 5) - 4;
  y = title(y + 3, 'Scorers').y + 4;
  if (!R.scorers.length) { k.font(11); k.ink(DARK); k.text('No scores.', M, y); }
  lines(y, 'Scorers', R.scorers.length, (i, yy) => {
    const r = R.scorers[i];
    k.font(11, 'bold'); k.ink(INK); k.text(r.text, PW - M, yy, { align: 'right' });
    const w = W - doc.getTextWidth(r.text) - 2;
    k.font(11); k.textFit(r.name, M, yy, w, { min: 11 });
  });

  // 2 and 3: shots, ours then theirs
  const shots = (t, S, list) => {
    y = topic(t);
    const s = W / cfg.PITCH.widthM;
    y = shotMap(k, { x: M, y, w: W }, list, cfg, { scale: s, size: 11, r: 1.9, offY: 11 }) + 14;
    table(k, { x: M, y, w: W }, ['', ''], [
      ['Shots scored', ndp(S.accuracy)],
      ['Inside the arc', ndp(S.inside)],
      ['Beyond the arc', ndp(S.outside)],
      ['Two-pointers', S.twoPointers.n],
      ['From play', ndp(S.fromPlay)],
      ['From frees', ndp(S.fromFree)],
      ['Wide', S.wide],
      ['Dropped short', S.short],
      ['Blocked or saved', S.blocked],
      ['Points per shot', S.ptsPerShot == null ? '-' : S.ptsPerShot.toFixed(2)],
    ], { ...big, widths: [0.6, 0.4], rowH: 8.4 });
  };
  shots(`${R.us} shots`, shootingProfile(scope, 'all', cfg), R.shots);
  if (tr.opp_shots) { const O = oppShootingProfile(scope, 'all', cfg); shots((n) => `${n} shots (our goal)`, O, O.shotList); }

  // 4: kickouts, both maps from our view
  const on = { ours: tr.kickouts_ours !== false, theirs: tr.kickouts_theirs !== false };
  if (on.ours || on.theirs) {
    y = topic('Kickouts');
    y = table(k, { x: M, y, w: W }, ['', R.us, R.themShort], kickoutRows(R, scope, R.themShort), { ...big, widths: [0.44, 0.28, 0.28], rowH: 7.6 });
    y = wrapped(KO_OUT_NOTE, y + 6) + 3;
    const mw = (W - 4) / 2;
    const s = mw / cfg.PITCH.widthM;
    ['ours', 'theirs'].forEach((team, i) => {
      const x = M + i * (mw + 4);
      k.font(11, 'bold'); k.ink(INK); k.textFit(`${team === 'ours' ? R.us : R.themShort} kickouts`, x, y, mw, { min: 11 });
      if (!on[team]) { k.font(11); k.ink(DARK); k.text('not tracked', x, y + 7); return; }
      kickoutMap(k, x, y + 2.5, s, R.kickouts[team], team, cfg, 1.5);
    });
    y += 2.5 + cfg.PITCH.lengthM * s + 6;
    kickoutLegend(k, R, M, y, 11);
    const off = [...(on.ours ? R.kickouts.ours : []), ...(on.theirs ? R.kickouts.theirs : [])].filter((e) => e.x == null).length;
    wrapped(`${on.ours && on.theirs ? 'Both maps' : 'Map'}: ${R.us} attack up the page.${off ? ` ${off} not on map.` : ''}`, y + 6);
  }

  // 5: turnovers, cards and subs
  const T = turnoverReport(scope, R.halves, meta.lineup ?? [], !!tr.turnovers);
  y = topic('Turnovers and cards');
  y = table(k, { x: M, y, w: W }, ['', ''], [
    ...(tr.turnovers ? [['Won', T.total.won], ['Lost', T.total.lost]] : []),
    ['Lost in attack', T.total.inAttack],
  ], { ...big, widths: [0.7, 0.3], rowH: 6.8 });
  if (!tr.turnovers) y = wrapped('Other turnovers not tracked.', y + 5.5) - 5;
  const H = turnoverHow(scope, R.halves);
  if (H.tapped && T.total.lost) {
    y = wrapped(`How we lost it: ${[...Object.entries(TURNOVER_LOST_HOW), ['unset', { label: 'Not recorded' }]].filter(([id]) => H.total[id]).map(([id, t]) => `${t.label.toLowerCase()} ${H.total[id]}`).join(', ')}.`, y + 5.5) - 4;
  }
  if (T.players.length) {
    k.font(11, 'bold'); k.ink(INK); k.text(tr.turnovers ? 'Player: lost / won' : 'Player: lost in attack', M, y + 7);
    y = lines(y + 12.5, 'Turnovers', T.players.length, (i, yy) => {
      const p = T.players[i];
      k.font(11, 'bold'); k.ink(INK); k.text(tr.turnovers ? `${p.lost} / ${p.won}` : String(p.lost), PW - M, yy, { align: 'right' });
      k.font(11); k.textFit(p.name, M, yy, W - 20, { min: 11 });
    }, 5.4);
  }
  const rest = cardAndSubLines(k, R, scope, meta, cfg, W, true);
  y = y + 2 > BOTTOM - 12 ? topic('Cards and subs') + 4 : y + 4;
  lines(y, 'Cards and subs', rest.length, (i, yy) => { k.font(11, rest[i].bold ? 'bold' : 'normal'); k.ink(INK); k.text(rest[i].text, M, yy); }, 5.2);

  // Page numbers, now the count is known
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) { doc.setPage(p); k.font(11); k.ink(DARK); k.text(`${p} of ${n}`, PW - M, PH - 4, { align: 'right' }); k.textFit(R.title, M, PH - 4, W - 16, { min: 11 }); }
}
