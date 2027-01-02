import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonSummary, matchResult } from '../src/stats/season.js';
import { makeLog } from './helpers.js';

test('season: results, totals, conversion and scorers', () => {
  const a = makeLog();
  a.mk('attack', 'goal', { player: 14, playerId: 'p14' });
  a.mk('attack', 'wide', { player: 14, playerId: 'p14' });
  a.mk('attack', 'turnover');
  a.mk('kickout', 'won_clean', { team: 'ours' });
  a.mk('kickout', 'lost_break', { team: 'theirs' });
  a.mk('opp_score', 'point', { team: 'theirs', delta: 1 });
  const b = makeLog();
  b.mk('attack', 'two_point', { player: 11, playerId: 'p11' });
  b.mk('opp_score', 'goal', { team: 'theirs', delta: 1 });
  assert.equal(matchResult({}, a.log).result, 'W');
  const s = seasonSummary([{ meta: {}, log: a.log }, { meta: {}, log: b.log }], new Map([['p14', 'Larch T.']]));
  assert.deepEqual([s.played, s.won, s.drawn, s.lost], [2, 1, 0, 1]);
  assert.deepEqual(s.for, { goals: 1, points: 2, total: 5 });
  assert.deepEqual(s.against, { goals: 1, points: 1, total: 4 });
  assert.equal(s.conversion.pct, 50); // 2 scores / 4 attacks
  assert.equal(s.shooting.pct, 67); // 2 / 3 shots
  assert.equal(s.kickoutsKept.pct, 100);
  assert.equal(s.theirKickoutsWon.pct, 100);
  assert.deepEqual(s.scorers.map((x) => [x.name, x.total]), [['Larch T.', 3], ['#11', 2]]);
});
