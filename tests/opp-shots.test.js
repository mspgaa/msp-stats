// Opposition shots (JJ, 2026-12-13): spot + outcome, no player.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { matchSummary, oppScore, oppShotList, lastScore, mirrored } from '../src/stats/index.js';
import { missingDetails, describe } from '../src/events.js';
import { oppShootingProfile, momentum, strengthSplit } from '../src/report/report-data.js';
import { timelineMarks } from '../src/stats/timeline.js';
import { eventsToCsv, CSV_COLUMNS } from '../src/csv.js';
import { eventStats } from '../src/flags.js';
import { makeLog } from './helpers.js';

const { lengthM: L, widthM: W } = CONFIG.PITCH;

function sample() {
  const { log, mk } = makeLog();
  // Their shots are near OUR goal (y small). 13 m out, centre: inside 20 m.
  mk('opp_shot', 'point', { x: W / 2, y: 13 });
  mk('opp_shot', 'wide', { x: 10, y: 30 });
  mk('opp_shot', 'goal', { x: W / 2 + 3, y: 8 }, { half: 2, timeMs: 60000 });
  mk('opp_shot', 'two_point', { x: W / 2, y: 42, fromFree: true }, { half: 2, timeMs: 120000 });
  mk('opp_shot', 'wide', { x: 70, y: 25 }, { half: 2, timeMs: 180000 });
  mk('opp_shot', 'short', {}, { half: 2, timeMs: 200000 }); // no spot
  mk('opp_shot', 'blocked', { x: W / 2, y: 18 }, { half: 2, timeMs: 210000 });
  return { log, mk };
}

test('their scored shots go on their score, misses do not', () => {
  const { log } = sample();
  assert.deepEqual(oppScore(log), { goals: 1, points: 3, total: 6 });
});

test('+/- buttons and logged shots add up together', () => {
  const { log, mk } = sample();
  mk('opp_score', 'point', { delta: 1 });
  mk('opp_score', 'point', { delta: -1 });
  mk('opp_score', 'point', { delta: 1 });
  assert.equal(oppScore(log).total, 7);
});

test('opp shots are stored as theirs, no player, and never count as our attacks', () => {
  const { log } = sample();
  assert.ok(log.every((e) => e.team === 'theirs' && e.player == null));
  const s = matchSummary(log, { opp_shots: true });
  assert.equal(s.attacks.attacks, 0);
  assert.equal(s.shots.all.d, 0);
  assert.equal(s.score.us.total, 0);
});

test('summary: shots, accuracy, wides, play v frees; null when not tracked', () => {
  const { log } = sample();
  const s = matchSummary(log, { opp_shots: true }).oppShots;
  assert.equal(s.shots, 7);
  assert.deepEqual([s.all.n, s.all.d], [3, 7]);
  assert.equal(s.wides, 2);
  assert.equal(s.short, 1);
  assert.equal(s.blocked, 1);
  assert.deepEqual([s.fromFree.n, s.fromFree.d], [1, 1]);
  assert.deepEqual([s.fromPlay.n, s.fromPlay.d], [2, 6]);
  assert.equal(matchSummary(log, { opp_shots: true }, 1).oppShots.shots, 2);
  assert.equal(matchSummary(log, {}).oppShots, null);
});

test('mirrored turns their shot round so it reads like ours', () => {
  const m = mirrored({ x: 10, y: 30 });
  assert.deepEqual([m.x, m.y], [W - 10, L - 30]);
  assert.equal(mirrored({ x: null, y: null }).x, null);
});

test('profile: distances to the goal they shot at (ours)', () => {
  const { log } = sample();
  const P = oppShootingProfile(log);
  assert.equal(P.shots, 7);
  assert.equal(P.scores, 3);
  assert.equal(P.points, 6);
  assert.equal(P.wide, 2);
  // inside 20 m: point at 13 m, goal at ~8.5 m, blocked at 18 m
  const [in20, mid, far] = P.bands;
  assert.deepEqual([in20.n, in20.d], [2, 3]);
  assert.deepEqual([mid.n, mid.d], [0, 1]); // wide at ~37 m
  assert.deepEqual([far.n, far.d, far.points], [1, 2, 2]); // 2-pointer from 42 m, wide at ~44 m
  assert.deepEqual(P.twoPointers, { n: 1, d: 2 });
  assert.equal(P.shotList.length, 7);
});

test('their shot with no spot is flagged at half time; no player asked', () => {
  const { log } = sample();
  assert.deepEqual(missingDetails(log[5]), ['spot on pitch']);
  assert.deepEqual(missingDetails(log[0]), []);
});

test('timeline, momentum, last score and men-on-pitch see their shot scores', () => {
  const { log } = sample();
  const tl = timelineMarks(log).filter((m) => m.row === 'scores');
  assert.equal(tl.length, 3);
  assert.ok(tl.every((m) => m.good === false));
  assert.equal(momentum(log).final.them, 6);
  assert.equal(lastScore(log, 'theirs').outcome, 'two_point');
  assert.equal(strengthSplit(log, {}, 70 * 60000).reduce((t, r) => t + r.them, 0), 6);
});

test('CSV: opp_shot rows carry x/y and from_free; format version 7 (turnover_how on lost too)', () => {
  const { log } = sample();
  const lines = eventsToCsv(log).trim().split('\n');
  const col = (c) => CSV_COLUMNS.indexOf(c);
  const r = lines[4].split(',');
  assert.equal(r[col('event_type')], 'opp_shot');
  assert.equal(r[col('team')], 'theirs');
  assert.equal(r[col('from_free')], '1');
  assert.equal(r[col('y')], '42');
  assert.equal(r[col('data_format_version')], '7');
});

test('describe and flags', () => {
  const { log } = sample();
  assert.equal(describe(log[3], { us: 'MSP', them: 'Oola' }), 'Oola 2-pointer (free)');
  assert.deepEqual(eventStats(log[0]), ['opp_shots']);
  assert.equal(oppShotList(log, { half: 1 }).length, 2);
  assert.equal(oppShotList(log, { source: 'free' }).length, 1);
});

// Half length per match (JJ, 2026-12-13: "30 mins a half").
import { matchConfig } from '../src/config.js';
import { formatCountdown, halfLengthMs, matchMs } from '../src/clock.js';
import { matchHeader } from '../src/csv.js';
import { headerToMeta } from '../src/import.js';

test('half length: per match, 35 by default', () => {
  assert.equal(matchConfig({}).HALF_LENGTH_MIN, 35);
  const cfg = matchConfig({ halfMin: 30 });
  assert.equal(halfLengthMs(1, cfg), 30 * 60000);
  assert.equal(halfLengthMs(3, cfg), CONFIG.EXTRA_TIME_HALF_MIN * 60000);
  assert.equal(formatCountdown(0, 1, cfg), '30:00');
  assert.equal(formatCountdown(31 * 60000, 2, cfg), '-1:00');
  assert.equal(matchMs(2, 0, {}, cfg), 30 * 60000);
  const h = matchHeader({ id: 'm', halfMin: 30, tracked: {} });
  assert.equal(h.half_length_min, 30);
  assert.equal(headerToMeta(h).halfMin, 30);
  assert.equal(matchHeader({ id: 'm', tracked: {} }).half_length_min, 35);
});
