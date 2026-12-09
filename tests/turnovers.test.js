import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnoverSummary } from '../src/stats/turnovers.js';
import { matchSummary } from '../src/stats/index.js';
import { missingDetails } from '../src/events.js';
import { makeLog } from './helpers.js';

test('lost = attacks ending in a turnover + turnovers lost outside an attack', () => {
  const { log, mk } = makeLog();
  mk('attack', 'turnover', { player: 10 });
  mk('turnover', 'lost', { player: 10 });
  mk('turnover', 'lost', { player: 4 });
  mk('turnover', 'won', { player: 6 });
  mk('attack', 'wide', { player: 14 });
  const t = turnoverSummary(log);
  assert.equal(t.lost, 3);
  assert.equal(t.won, 1);
  // balance = won − lost
  assert.equal(t.balance, -2);
  assert.deepEqual(t.mostLost, { player: 10, n: 2 });
});

test('not tracked -> null, never zero', () => {
  const { log, mk } = makeLog();
  mk('turnover', 'won', { player: 6 });
  assert.equal(matchSummary(log, {}).turnovers, null);
  assert.equal(matchSummary(log, { turnovers: true }).turnovers.won, 1);
});

test('turnover with no player is flagged at half time', () => {
  const { mk } = makeLog();
  assert.deepEqual(missingDetails(mk('turnover', 'won')), ['player']);
});
