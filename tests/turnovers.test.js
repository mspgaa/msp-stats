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

test('"how" on turnovers lost: T/O lost and attacks ending in a turnover; won keeps its own types', () => {
  const { log, mk } = makeLog();
  mk('attack', 'turnover', { player: 10, how: 'forced' });
  mk('attack', 'turnover', { player: 10, how: 'sideline' });
  mk('turnover', 'lost', { player: 4, how: 'free' });
  mk('turnover', 'lost', { player: 4 });
  mk('turnover', 'won', { player: 6, how: 'sideline' }); // not a "won" type: dropped
  mk('turnover', 'won', { player: 6, how: 'error' });
  const a = mk('attack', 'wide', { player: 14, how: 'error' }); // not a turnover: dropped
  assert.equal(a.how, null);
  const t = turnoverSummary(log);
  assert.deepEqual(t.lostHow, { free: 1, sideline: 1, error: 0, forced: 1, unset: 1 });
  assert.deepEqual(t.wonHow, { forced: 0, error: 1, free: 0, unset: 1 });
});

test('changing a turnover outcome drops a "how" that no longer fits', async () => {
  const { updateEvent } = await import('../src/log.js');
  const { log, mk } = makeLog();
  const ev = mk('turnover', 'lost', { player: 4, how: 'sideline' });
  const won = updateEvent(log, ev.id, { outcome: 'won' }, 1)[0];
  assert.equal(won.how, null);
  const ev2 = mk('turnover', 'lost', { player: 4, how: 'error' });
  assert.equal(updateEvent(log, ev2.id, { outcome: 'won' }, 1)[1].how, 'error');
  const at = mk('attack', 'turnover', { player: 4, how: 'free' });
  assert.equal(updateEvent(log, at.id, { outcome: 'wide' }, 1)[2].how, null);
});

test('"No player" turnovers: real answer, not flagged as missing; cleared when a player is set', async () => {
  const { updateEvent } = await import('../src/log.js');
  const { turnoverReport } = await import('../src/report/report-data.js');
  const { log, mk } = makeLog();
  const a = mk('turnover', 'won', { noPlayer: true, how: 'error' });
  const b = mk('turnover', 'lost');                       // unsure
  const c = mk('attack', 'turnover', { noPlayer: true, how: 'sideline' });
  const d = mk('attack', 'wide', { noPlayer: true });    // not a turnover: ignored
  assert.equal(a.noPlayer, true); assert.equal(c.noPlayer, true); assert.equal(d.noPlayer, false);
  assert.deepEqual(missingDetails(a), []);
  assert.deepEqual(missingDetails(c), []);
  assert.deepEqual(missingDetails(b), ['player']);
  const names = turnoverReport(log, [1]).players.map((p) => p.name).sort();
  assert.deepEqual(names, ['No single player', 'Unsure']);
  assert.equal(updateEvent(log, a.id, { player: 6 }, 1)[0].noPlayer, false);
});
