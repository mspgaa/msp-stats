import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attackStarts, chainSummary } from '../src/stats/chains.js';
import { matchSummary } from '../src/stats/index.js';
import { makeLog } from './helpers.js';

const rowOf = (s, id) => s.rows.find((r) => r.id === id);

test('start = last time we won the ball before the attack', () => {
  const { log, mk } = makeLog();
  const a1 = mk('attack', 'wide', { player: 14 }); // first of the half: throw-in
  mk('kickout', 'won_clean', { team: 'ours' });
  const a2 = mk('attack', 'point', { player: 11 }); // our KO kept
  mk('kickout', 'lost_break', { team: 'theirs' }); // their KO, we won the break
  const a3 = mk('attack', 'turnover', { player: 9 });
  mk('turnover', 'won', { player: 6 });
  const a4 = mk('attack', 'goal', { player: 13 });
  const a5 = mk('attack', 'point', { player: 12 }); // nothing logged between
  const st = attackStarts(log);
  assert.deepEqual([a1, a2, a3, a4, a5].map((a) => st.get(a.id)), ['throw_in', 'ko_ours', 'ko_theirs', 'turnover', 'unknown']);
});

test('losing the ball clears the start', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'won_clean', { team: 'ours' });
  mk('turnover', 'lost', { player: 4 }); // lost it before an attack
  const a1 = mk('attack', 'point', { player: 14 });
  mk('kickout', 'lost_clean', { team: 'ours' }); // our KO lost
  const a2 = mk('attack', 'point', { player: 14 });
  mk('turnover', 'won', { player: 6 });
  mk('opp_shot', 'wide', { x: 40, y: 20 }); // they had it again after
  const a3 = mk('attack', 'wide', { player: 14 });
  const st = attackStarts(log);
  assert.deepEqual([a1, a2, a3].map((a) => st.get(a.id)), ['unknown', 'unknown', 'unknown']);
});

test('their kickout out of play = we won it; opp score minus does not clear', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'lost_out', { team: 'theirs' });
  mk('opp_score', 'point', { delta: -1 }); // a correction, not play
  const a = mk('attack', 'point', { player: 14 });
  assert.equal(attackStarts(log).get(a.id), 'ko_theirs');
});

test('each half starts with a throw-in', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'won_clean', { team: 'ours' }, { half: 1, timeMs: 1000 });
  const a = mk('attack', 'point', { player: 14 }, { half: 2, timeMs: 1000 });
  assert.equal(attackStarts(log).get(a.id), 'throw_in');
});

test('conversion per start = scores / attacks, ends split score / miss / turnover', () => {
  const { log, mk } = makeLog();
  for (const out of ['point', 'wide', 'turnover', 'goal']) {
    mk('turnover', 'won', { player: 6 });
    mk('attack', out, { player: 14 });
  }
  mk('attack', 'point', { player: 14 }); // unknown
  const s = chainSummary(log);
  const t = rowOf(s, 'turnover');
  assert.deepEqual([t.attacks, t.score, t.miss, t.turnover], [4, 2, 1, 1]);
  assert.deepEqual(t.conversion, { n: 2, d: 4, pct: 50 });
  // throw-in: the first turnover won replaces it, so none from the throw-in
  assert.equal(rowOf(s, 'throw_in').attacks, 0);
  assert.equal(rowOf(s, 'unknown').attacks, 1);
  assert.deepEqual(s.known, { n: 4, d: 5, pct: 80 });
});

test('deleted events are ignored', () => {
  const { log, mk } = makeLog();
  mk('attack', 'wide', { player: 14 });
  const ko = mk('kickout', 'won_clean', { team: 'ours' });
  const a = mk('attack', 'point', { player: 14 });
  ko.deleted = true;
  assert.equal(attackStarts(log).get(a.id), 'unknown');
});

test('not tracked -> null; per half matches whole-match derivation', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'won_clean', { team: 'ours' }, { half: 1, timeMs: 1000 });
  mk('attack', 'point', { player: 14 }, { half: 1, timeMs: 2000 });
  mk('turnover', 'won', { player: 6 }, { half: 2, timeMs: 1000 });
  mk('attack', 'wide', { player: 14 }, { half: 2, timeMs: 2000 });
  assert.equal(matchSummary(log, {}).chains, null);
  const h2 = matchSummary(log, { attack_chains: true }, 2).chains;
  assert.equal(rowOf(h2, 'turnover').attacks, 1);
  assert.equal(rowOf(h2, 'ko_ours').attacks, 0);
});

test('turnover type: conversion per type, untapped counted apart', () => {
  const { log, mk } = makeLog();
  mk('turnover', 'won', { player: 6, how: 'forced' }); mk('attack', 'point', { player: 14 });
  mk('turnover', 'won', { player: 6, how: 'forced' }); mk('attack', 'wide', { player: 14 });
  mk('turnover', 'won', { player: 6, how: 'error' }); mk('attack', 'goal', { player: 14 });
  mk('turnover', 'won', { player: 6 }); mk('attack', 'point', { player: 14 });
  const s = chainSummary(log);
  const how = (id) => s.byHow.find((h) => h.id === id);
  assert.deepEqual(how('forced').conversion, { n: 1, d: 2, pct: 50 });
  assert.deepEqual(how('error').conversion, { n: 1, d: 1, pct: 100 });
  assert.equal(how('free').attacks, 0);
  assert.equal(how('unset').attacks, 1);
  // the types add up to the turnover-won row
  assert.equal(s.byHow.reduce((n, h) => n + h.attacks, 0), rowOf(s, 'turnover').attacks);
});

test('how is kept only on turnovers, and only known values', async () => {
  const { createEvent } = await import('../src/events.js');
  const ctx = { id: 'x', matchId: 'm', seq: 1, half: 1, timeMs: 0, now: 0 };
  assert.equal(createEvent({ type: 'turnover', outcome: 'won', how: 'free' }, ctx).how, 'free');
  assert.equal(createEvent({ type: 'turnover', outcome: 'won', how: 'nonsense' }, ctx).how, null);
  assert.equal(createEvent({ type: 'attack', outcome: 'point', how: 'free' }, ctx).how, null);
});

test('CSV round trip keeps the turnover type', async () => {
  const { eventsToCsv } = await import('../src/csv.js');
  const { csvToEvents } = await import('../src/import.js');
  const { log, mk } = makeLog();
  mk('turnover', 'won', { player: 6, how: 'error' });
  mk('turnover', 'won', { player: 6 });
  const back = csvToEvents(eventsToCsv(log));
  assert.deepEqual(back.map((e) => e.how), ['error', null]);
});

test('throw-in tap: lost clears the half-start default, won keeps it', () => {
  const { log, mk } = makeLog();
  mk('throw_in', 'lost', {}, { half: 1, timeMs: 0 });
  const a1 = mk('attack', 'wide', { player: 14 }, { half: 1, timeMs: 60000 });
  mk('throw_in', 'won', {}, { half: 2, timeMs: 0 });
  const a2 = mk('attack', 'point', { player: 14 }, { half: 2, timeMs: 60000 });
  const st = attackStarts(log);
  assert.equal(st.get(a1.id), 'unknown');
  assert.equal(st.get(a2.id), 'throw_in');
});
