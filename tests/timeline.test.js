import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineMarks, timelineHalves } from '../src/stats/timeline.js';
import { makeLog } from './helpers.js';

const MIN = 60000;

test('scores, kickouts and turnovers placed by match minute', () => {
  const { log, mk } = makeLog();
  mk('attack', 'goal', { player: 14 }, { half: 1, timeMs: 10 * MIN });
  mk('opp_score', 'point', { delta: 1 }, { half: 2, timeMs: 5 * MIN });
  mk('opp_score', 'point', { delta: -1 }, { half: 2, timeMs: 6 * MIN }); // a correction: not shown
  mk('kickout', 'lost_clean', { team: 'theirs' }, { half: 1, timeMs: 3 * MIN }); // their KO lost = we won it
  mk('attack', 'wide', {}, { half: 1, timeMs: 4 * MIN }); // misses aren't on the strip
  mk('turnover', 'won', { player: 6 }, { half: 2, timeMs: 1 * MIN });
  const m = timelineMarks(log, { 1: 37 * MIN });
  assert.deepEqual(m.map((x) => [x.row, x.good, x.min]), [
    ['kickouts', true, 3], ['scores', true, 10], ['turnovers', true, 38], ['scores', false, 42],
  ]);
  assert.equal(m.find((x) => x.row === 'scores').value, 3);
});

test('halves: both normal halves always; ET only once reached', () => {
  const { log } = makeLog();
  assert.deepEqual(timelineHalves(log, 1).map((h) => [h.start, h.end]), [[0, 35], [35, 70]]);
  assert.equal(timelineHalves(log, 3, { 1: 36 * MIN, 2: 38 * MIN }).at(-1).start, 74);
});
