import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { beyondTwoPointArc, fromView, kickoutZone, toView } from '../src/pitch.js';
import { elapsedMs, formatClock, formatCountdown, formatDuration, msSince, newClock, nextHalf, nudge, start, stop } from '../src/clock.js';
import { lastScore } from '../src/stats/score.js';
import { CSV_COLUMNS, eventsToCsv } from '../src/csv.js';
import { makeLog } from './helpers.js';

const { lengthM: L, widthM: W } = CONFIG.PITCH;

test('screen taps convert to normalised metres in both directions', () => {
  for (const dir of ['right', 'left']) {
    const { vx, vy } = toView(20, 100, dir);
    assert.deepEqual(fromView(vx, vy, dir), { x: 20, y: 100 });
  }
  // Attacking left, a tap near the left end is near THEIR goal
  assert.ok(fromView(5, W / 2, 'left').y > L - 10);
});

test('2-point arc is 40 m from the centre of their goal', () => {
  assert.equal(beyondTwoPointArc(W / 2, L - 39), false);
  assert.equal(beyondTwoPointArc(W / 2, L - 41), true);
});

test('kickout zone lines come from config (long = past halfway)', () => {
  assert.equal(kickoutZone(40, 44, 'ours').depth, 'short');
  assert.equal(kickoutZone(40, 46, 'ours').depth, 'mid');
  assert.equal(kickoutZone(40, L / 2 + 1, 'ours').depth, 'long');
  const cfg = { ...CONFIG, KICKOUT: { midStartM: 40, longStartM: 60 } };
  assert.equal(kickoutZone(40, 61, 'ours', cfg).depth, 'long');
  assert.equal(kickoutZone(null, null, 'ours'), null);
});

test('clock keeps time from timestamps, with nudges and halves', () => {
  let c = start(newClock(), 1000);
  assert.equal(elapsedMs(c, 61000), 60000);
  c = stop(c, 61000);
  assert.equal(elapsedMs(c, 999999), 60000); // paused
  c = nudge(c, 60000, 0);
  assert.equal(elapsedMs(c, 0), 120000);
  c = nudge(start(c, 0), -180000, 0);
  assert.equal(elapsedMs(c, 0), 0); // never negative
  assert.equal(nextHalf(c).half, 2);
  assert.equal(formatClock(23 * 60000 + 15000, 1), '23:15');
  assert.equal(formatClock(37 * 60000, 1), '35:00 +2:00');
});

test('CSV has one row per event with derived attack numbers', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', { player: 14, x: 40.26, y: 120 });
  mk('kickout', 'won_clean', { team: 'ours', x: 10, y: 30 });
  const lines = eventsToCsv(log).trim().split('\n');
  assert.equal(lines[0], CSV_COLUMNS.join(','));
  assert.equal(lines.length, 3);
  const row = Object.fromEntries(CSV_COLUMNS.map((c, i) => [c, lines[1].split(',')[i]]));
  assert.equal(row.attack_no, '1');
  assert.equal(row.x, '40.3');
  assert.equal(row.data_format_version, String(CONFIG.DATA_FORMAT_VERSION));
  assert.ok(lines[2].includes('short,left'));
});

test('time since the last score, for each team, across half time', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', {}, { half: 1, timeMs: 30 * 60000 });
  mk('attack', 'wide', {}, { half: 1, timeMs: 33 * 60000 }); // a miss doesn't reset it
  mk('opp_score', 'point', {}, { half: 1, timeMs: 10 * 60000 });
  mk('opp_score', 'point', { delta: -1 }, { half: 1, timeMs: 20 * 60000 }); // a correction doesn't either
  const c = { half: 1, runningSince: null, bankedMs: 34 * 60000 };
  assert.equal(formatDuration(msSince(lastScore(log, 'ours'), c, 0)), '4:00');
  assert.equal(formatDuration(msSince(lastScore(log, 'theirs'), c, 0)), '24:00');
  // 2nd half, 3 minutes in: 5 left of the 1st half + 3 = 8
  const c2 = { half: 2, runningSince: null, bankedMs: 3 * 60000 };
  assert.equal(formatDuration(msSince(lastScore(log, 'ours'), c2, 0)), '8:00');
  assert.equal(msSince(lastScore([], 'ours'), c2, 0), null);
});

test('clock counts down from 35:00, then shows added time as a minus', () => {
  assert.equal(formatCountdown(0, 1), '35:00');
  assert.equal(formatCountdown(10 * 60000 + 1500, 1), '24:58');
  assert.equal(formatCountdown(35 * 60000, 1), '0:00');
  assert.equal(formatCountdown(36 * 60000 + 23000, 1), '-1:23');
});

import { endMatch, msSince as msSince2 } from '../src/clock.js';

test('full time remembers how long the last half ran', () => {
  const c = endMatch({ half: 4, runningSince: null, bankedMs: 600000, played: { 1: 2160000, 2: 2100000, 3: 630000 } });
  assert.deepEqual(c.played, { 1: 2160000, 2: 2100000, 3: 630000, 4: 600000 });
});

test('time since last score uses the real length of past halves', () => {
  // scored at 2:00 of ET 1st, which ran 10:30; now 10:00 into ET 2nd => 8:30 + 10:00
  const c = { half: 4, runningSince: null, bankedMs: 600000, played: { 3: 630000 } };
  assert.equal(msSince2({ half: 3, timeMs: 120000 }, c, 0), 1110000);
});

test('arc question: only for a clear mismatch, both ends, never for a free point', async () => {
  const { arcDoubt } = await import('../src/pitch.js');
  const shot = (outcome, m, extra = {}) => ({ type: 'attack', outcome, x: 42.5, y: 140 - m, ...extra });
  assert.equal(arcDoubt(shot('two_point', 30)), 'Inside the arc?');
  assert.equal(arcDoubt(shot('two_point', 39.5)), null); // too close to call
  assert.equal(arcDoubt(shot('point', 45)), 'Outside the arc?');
  assert.equal(arcDoubt(shot('point', 45, { fromFree: true })), null);
  assert.equal(arcDoubt(shot('wide', 45)), null);
  assert.equal(arcDoubt({ type: 'opp_shot', outcome: 'two_point', x: 42.5, y: 30 }), 'Inside the arc?');
  assert.equal(arcDoubt({ type: 'attack', outcome: 'point', x: null, y: null }), null);
});
