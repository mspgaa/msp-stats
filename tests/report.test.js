import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, scorers } from '../src/report/report-data.js';
import { makeLog } from './helpers.js';

const lineup = [
  { playerId: 'a', name: 'Sean Murphy', number: 14, role: 'start' },
  { playerId: 'b', name: 'Tom Kelly', number: 11, role: 'start' },
  { playerId: 'c', name: 'Joe Bloggs', number: 22, role: 'sub' },
];
const meta = { opposition: 'Mungret', competition: 'League', date: '2026-12-03', tracked: { kickouts_ours: true, kickouts_theirs: true }, lineup };

test('scorers list goals-points with frees, highest first', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', { player: 11 });
  mk('attack', 'goal', { player: 14 });
  mk('attack', 'point', { player: 14, fromFree: true });
  mk('attack', 'two_point', { player: 14 });
  mk('attack', 'wide', { player: 11 });
  const s = scorers(log, lineup);
  assert.deepEqual(s.map((r) => [r.name, r.text]), [['Murphy (14)', '1-03 (0-01f)'], ['Kelly (11)', '0-01']]);
});

test('half-time report covers the 1st half only; full time adds totals', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', { player: 14 }, { half: 1 });
  mk('attack', 'goal', { player: 11 }, { half: 2, timeMs: 60000 });
  mk('sub', 'standard', { player: 22, offPlayer: 11, offPlayerId: 'b' }, { half: 2, timeMs: 120000 });
  const ht = buildReport(meta, log, 'half');
  assert.equal(ht.stage, 'Half time');
  assert.equal(ht.score.us, '0-01 (1)');
  assert.equal(ht.cols.length, 1);
  assert.equal(ht.shots.length, 1);
  const ft = buildReport(meta, log, 'full');
  assert.equal(ft.score.us, '1-01 (4)');
  assert.deepEqual(ft.cols.map((c) => c.label), ['1st half', '2nd half', 'Total']);
  assert.equal(ft.title, 'MSP v Mungret');
  assert.deepEqual(ft.subs, ["2nd 2'  Bloggs on for Kelly"]);
});

import { kickoutBattle, keptByDepth, momentum, shootingProfile } from '../src/report/report-data.js';
import { CONFIG } from '../src/config.js';

test('kickout battle: kept, opposition won, total won and share', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'won_clean', { team: 'ours', x: 40, y: 30 });
  mk('kickout', 'lost_break', { team: 'ours', x: 40, y: 60 });
  mk('kickout', 'lost_out', { team: 'ours', x: 0, y: 80 });
  mk('kickout', 'lost_clean', { team: 'theirs', x: 40, y: 100 }); // we won theirs
  const b = kickoutBattle(log);
  assert.equal(b.total, 4);
  assert.deepEqual([b.us.kept.n, b.us.kept.d, b.us.oppWon.n, b.us.totalWon.n], [1, 3, 1, 2]);
  assert.deepEqual([b.them.kept.n, b.them.oppWon.n, b.them.totalWon.n], [0, 2, 2]);
  assert.equal(b.us.out, 1);
  const d = keptByDepth(log, 'ours');
  assert.deepEqual(d.short, { n: 1, d: 1 });
  assert.deepEqual(d.mid, { n: 0, d: 1 });
  assert.deepEqual(d.long, { n: 0, d: 1 });
});

test('shooting profile: points per shot, arc and distance bands', () => {
  const { log, mk } = makeLog();
  const L = CONFIG.PITCH.lengthM;
  const W = CONFIG.PITCH.widthM;
  mk('attack', 'goal', { x: W / 2, y: L - 10 }); // 10 m
  mk('attack', 'point', { x: W / 2, y: L - 30 }); // 30 m
  mk('attack', 'two_point', { x: W / 2, y: L - 45 }); // 45 m
  mk('attack', 'wide', { x: W / 2, y: L - 42 });
  mk('attack', 'turnover');
  const s = shootingProfile(log);
  assert.equal(s.shots, 4);
  assert.equal(s.points, 6);
  assert.equal(s.ptsPerShot, 1.5);
  assert.deepEqual(s.twoPointers, { n: 1, d: 2 });
  assert.equal(s.outside.d, 2);
  assert.deepEqual(s.bands.map((b) => [b.n, b.d, b.points]), [[1, 1, 3], [1, 1, 1], [1, 2, 2]]);
});

test('momentum: running points on one clock, big scores listed', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', {}, { half: 1, timeMs: 5 * 60000 });
  mk('opp_score', 'goal', {}, { half: 1, timeMs: 10 * 60000 });
  mk('attack', 'two_point', { player: 14 }, { half: 2, timeMs: 2 * 60000 });
  const m = momentum(log);
  assert.deepEqual(m.us.map((p) => [p.t / 60000, p.pts]), [[0, 0], [5, 1], [37, 3]]);
  assert.deepEqual(m.them.at(-1), { t: 10 * 60000, pts: 3 });
  assert.deepEqual(m.big.map((b) => [b.team, b.kind, b.running]), [['them', 'goal', '0-01 v 1-00'], ['us', 'two_point', '0-03 v 1-00']]);
  assert.equal(m.halfMarks[0].t, 35 * 60000);
});

import { teamInks, reportFileName } from '../src/report/pdf.js';

test('report colours: clashing team colours fall back so lines stay apart', () => {
  // Both red: opposition uses their second colour
  assert.deepEqual(teamInks({ us: ['#d71920', '#ffffff'], them: ['#cc0000', '#1f4fa8'] }), { us: '#d71920', them: '#1f4fa8' });
  // White first colour is skipped for lines
  assert.equal(teamInks({ us: ['#ffffff', '#d71920'], them: ['#1f4fa8'] }).us, '#d71920');
  assert.equal(reportFileName({ opposition: 'St. Pat\'s' }, 'half'), "MSP-v-St-Pat-s_HT_report.pdf");
});

import { notConfident, reportDate, summaryFigures, kickoutWho, oppShootingProfile, turnoverReport } from '../src/report/report-data.js';
import { inkColour } from '../src/report/pdf.js';
import { shortTeam } from '../src/squad.js';

test('2-pointers are always from beyond the arc: no spot, or tapped just inside', () => {
  const { log, mk } = makeLog();
  const L = CONFIG.PITCH.lengthM;
  const W = CONFIG.PITCH.widthM;
  mk('attack', 'two_point', {}); // no spot
  mk('attack', 'two_point', { x: W / 2, y: L - 38 }); // tapped just inside
  mk('attack', 'wide', { x: W / 2, y: L - 43 });
  mk('attack', 'point', { x: W / 2, y: L - 38 });
  mk('attack', 'point', {}); // no spot, not a 2-pointer: in neither set
  const s = shootingProfile(log);
  assert.deepEqual(s.twoPointers, { n: 2, d: 3 });
  assert.deepEqual([s.outside.n, s.outside.d, s.inside.n, s.inside.d], [2, 3, 1, 1]);
  assert.deepEqual(s.bands.map((b) => [b.n, b.d, b.points]), [[0, 0, 0], [1, 1, 1], [2, 3, 4]]);
  // Their shots use the same rule
  mk('opp_shot', 'two_point', {});
  assert.deepEqual(oppShootingProfile(log).outside, { n: 1, d: 1, pct: 100 });
});

test('not confident note: only the halves in the report', () => {
  const flags = { shots: [1, 2], turnovers: [2], cards: [3] };
  assert.equal(notConfident(flags, [1]), 'Not confident: Shots (1st)');
  assert.equal(notConfident(flags, [1, 2, 3]), 'Not confident: Shots (1st, 2nd), Turnovers (2nd), Cards (ET 1st)');
  assert.equal(notConfident({}, [1, 2]), '');
  assert.equal(notConfident(undefined, [1, 2]), '');
});

test('summary figures: each half and the total, untracked ones left out', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', {}, { half: 1 });
  mk('attack', 'wide', {}, { half: 2 });
  mk('kickout', 'won_clean', { team: 'ours' }, { half: 1 });
  mk('kickout', 'lost_out', { team: 'theirs' }, { half: 2 }); // out = our ball
  mk('turnover', 'won', {}, { half: 2 });
  const all = summaryFigures(log, { turnovers: true }, [1, 2], 'NW');
  assert.deepEqual(all.map((f) => [f.label, f.halves, f.total]), [
    ['Shots scored', ['1/1', '0/1'], 'Total 1/2 (50%)'],
    ['Own kickouts kept', ['1/1', '-'], 'Total 1/1 (100%)'],
    ['NW kickouts we won', ['-', '1/1'], 'Total 1/1 (100%)'],
    ['Turnovers won v lost', ['0 v 0', '1 v 0'], 'Total 1 v 0'],
  ]);
  assert.deepEqual(summaryFigures(log, { kickouts_ours: false, kickouts_theirs: false }).map((f) => f.label), ['Shots scored']);
});

test('kickouts: clean + break + out adds up to what each team won', () => {
  const { log, mk } = makeLog();
  for (const o of ['won_clean', 'lost_break', 'lost_out', 'lost_out']) mk('kickout', o, { team: 'ours' });
  for (const o of ['won_break', 'lost_clean', 'lost_out']) mk('kickout', o, { team: 'theirs' });
  for (const team of ['ours', 'theirs']) {
    const k = kickoutWho(log, team);
    assert.equal(k.usClean + k.usBreak + k.usOut, k.usWon.n);
    assert.equal(k.themClean + k.themBreak + k.themOut, k.themWon.n);
    assert.equal(k.usWon.n + k.themWon.n, k.taken);
  }
  assert.deepEqual([kickoutWho(log, 'ours').themOut, kickoutWho(log, 'theirs').usOut], [2, 1]);
});

test('most ball lost: ties name up to three players, then count them', () => {
  const { log, mk } = makeLog();
  const text = () => turnoverReport(log, [1], lineup).mostLostText;
  assert.equal(text(), '');
  mk('turnover', 'lost', { player: 14 });
  assert.equal(text(), 'Murphy (14), 1');
  mk('attack', 'turnover', { player: 11 });
  mk('turnover', 'lost', { player: 5 });
  assert.equal(text(), '#5, Kelly (11), Murphy (14), 1 each');
  mk('turnover', 'lost', { player: 6 });
  assert.equal(text(), '4 players, 1 each');
});

test('score line never runs past the chart when a half has a late event', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', {}, { half: 1, timeMs: 38 * 60000 });
  const m = momentum(log, CONFIG, { 1: 36 * 60000 });
  assert.equal(m.end, 38 * 60000);
});

test('dates, short team names and pale colours', () => {
  assert.equal(reportDate('2027-03-20'), '20 Mar 2027');
  assert.equal(reportDate(''), '');
  assert.deepEqual(['Kilcrea', 'Newcastle West', 'Cappagh-Rathkeale', 'Fr Caseys Abbeyfeale'].map((n) => shortTeam(n)), ['Kilcrea', 'NW', 'CR', 'FCA']);
  assert.equal(inkColour(['#d71920']), '#d71920'); // dark enough already
  assert.notEqual(inkColour(['#ffd400']), '#ffd400'); // yellow is darkened
});

test('phone version has its own file name', () => {
  assert.equal(reportFileName({ opposition: 'Oola' }, 'phone'), 'MSP-v-Oola_FT_phone.pdf');
  assert.equal(reportFileName({ opposition: 'Oola' }, 'full'), 'MSP-v-Oola_FT_report.pdf');
});

import { makeReportPdf } from '../src/report/pdf.js';

// A stand-in for jsPDF that only remembers the text and counts the pages.
class FakePdf {
  constructor() { this.words = []; this.pages = 1; this.size = 10; }
  text(s) { this.words.push(...[s].flat()); }
  addPage() { this.pages += 1; }
  getNumberOfPages() { return this.pages; }
  setFontSize(n) { this.size = n; }
  getFontSize() { return this.size; }
  getTextWidth(s) { return s.length * this.size * 0.18; }
  splitTextToSize(s) { return [s]; }
}
for (const m of ['setPage', 'setProperties', 'setFont', 'setFillColor', 'setDrawColor', 'setTextColor', 'setLineWidth', 'setLineDashPattern', 'rect', 'line', 'circle']) FakePdf.prototype[m] = () => {};

test('every report draws, prints the not-confident note and leaves out untracked pages', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', { player: 14 }, { half: 1 });
  mk('attack', 'turnover', { player: 11 }, { half: 2 });
  const m = { ...meta, unreliable: { shots: [1, 2] } };
  const text = (stage, mt = m) => { const d = makeReportPdf(FakePdf, mt, log, stage); return { pages: d.pages, words: d.words }; };
  assert.ok(text('half').words.includes('Not confident: Shots (1st)'));
  assert.equal(text('half').pages, 1);
  for (const stage of ['full', 'phone']) assert.ok(text(stage).words.includes('Not confident: Shots (1st, 2nd)'), stage);
  assert.equal(text('full').pages, 5); // summary, halves, shooting, kickouts, turnovers
  const none = { ...m, tracked: { kickouts_ours: false, kickouts_theirs: false } };
  assert.equal(text('full', none).pages, 4);
  assert.ok(!text('full', none).words.join('|').match(/kickout/i));
});
