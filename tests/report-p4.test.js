// Page 4 of the manager report: turnovers and cards, checked against hand counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnoverReport, cardList, strengthSplit, matchEndMs } from '../src/report/report-data.js';
import { makeLog } from './helpers.js';

const lineup = [
  { playerId: 'a', name: 'Sean Murphy', number: 14, role: 'start' },
  { playerId: 'b', name: 'Tom Kelly', number: 11, role: 'start' },
];
const MIN = 60000;

test('turnovers: won, lost in attack, lost elsewhere, per half and per player', () => {
  const { log, mk } = makeLog();
  mk('attack', 'turnover', { player: 14 }, { half: 1, timeMs: 2 * MIN });
  mk('attack', 'turnover', { player: 14 }, { half: 1, timeMs: 5 * MIN });
  mk('turnover', 'lost', { player: 11 }, { half: 1, timeMs: 6 * MIN });
  mk('turnover', 'won', { player: 11 }, { half: 1, timeMs: 7 * MIN });
  mk('turnover', 'won', { player: 11 }, { half: 2, timeMs: 1 * MIN });
  mk('attack', 'turnover', {}, { half: 2, timeMs: 3 * MIN }); // no player
  mk('attack', 'point', { player: 14 }, { half: 2, timeMs: 4 * MIN }); // not a turnover
  const del = mk('turnover', 'lost', { player: 14 }, { half: 2, timeMs: 5 * MIN });
  del.deleted = true; // deleted events never count
  const r = turnoverReport(log, [1, 2], lineup);
  assert.deepEqual(r.total, { won: 2, inAttack: 3, other: 1, lost: 4, balance: -2 });
  assert.deepEqual(r.halves.map((h) => [h.half, h.won, h.lost, h.balance]), [[1, 1, 3, -2], [2, 1, 1, 0]]);
  assert.deepEqual(r.players.map((p) => [p.name, p.lost, p.won, p.net]), [
    ['Murphy (14)', 2, 0, -2], ['Kelly (11)', 1, 2, 1], ['Unsure', 1, 0, -1],
  ]);
  assert.equal(r.mostLost.name, 'Murphy (14)');
});

test('cards list in match order with sin-bin end; strength split by time and score', () => {
  const { log, mk } = makeLog();
  // 1st half 35:00 played exactly, 2nd half to 35:00.
  mk('attack', 'point', { player: 14 }, { half: 1, timeMs: 5 * MIN }); // 15 v 15
  mk('card', 'black', { team: 'ours', player: 11 }, { half: 1, timeMs: 30 * MIN }); // we're 14 to 40'
  mk('opp_score', 'goal', { delta: 1 }, { half: 1, timeMs: 33 * MIN }); // 14 v 15
  mk('attack', 'point', { player: 14 }, { half: 2, timeMs: 2 * MIN }); // 37' : 14 v 15
  mk('card', 'yellow', { team: 'theirs', player: 4 }, { half: 2, timeMs: 8 * MIN }); // no change
  mk('card', 'red', { team: 'theirs' }, { half: 2, timeMs: 20 * MIN }); // 55': 15 v 14 to the end
  mk('attack', 'two_point', { player: 14 }, { half: 2, timeMs: 25 * MIN }); // 15 v 14
  const played = { 1: 35 * MIN };
  const cards = cardList(log, lineup, played);
  assert.deepEqual(cards.map((c) => [c.team, c.colour, c.who, c.binUntilMs && c.binUntilMs / MIN]), [
    ['ours', 'black', 'Kelly (11)', 40], ['theirs', 'yellow', '#4', null], ['theirs', 'red', '', null],
  ]);
  const end = matchEndMs(log, { half: 2, bankedMs: 35 * MIN, played });
  assert.equal(end, 70 * MIN);
  const s = strengthSplit(log, played, end);
  // 15v15: 0-30 and 40-55 = 45 min; 14v15: 30-40 = 10; 15v14: 55-70 = 15
  assert.deepEqual(s.map((r) => [r.key, r.ms / MIN, r.us, r.them]), [
    ['15 v 15', 45, 1, 0], ['15 v 14', 15, 2, 0], ['14 v 15', 10, 1, 3],
  ]);
});

test('sin bin runs on across half time using the real 1st-half length', () => {
  const { log, mk } = makeLog();
  mk('card', 'black', { team: 'theirs' }, { half: 1, timeMs: 34 * MIN });
  // 1st half ran to 37:00, so 3 min served in the 1st half and 7 in the 2nd.
  const played = { 1: 37 * MIN };
  const s = strengthSplit(log, played, 37 * MIN + 35 * MIN);
  assert.deepEqual(s.map((r) => [r.key, r.ms / MIN]), [['15 v 15', 62], ['15 v 14', 10]]);
});

test('kickoutFavourite: their most common landing zone, our view; none on a tie or too few', async () => {
  const { kickoutFavourite } = await import('../src/report/report-data.js');
  const { log, mk } = makeLog();
  // their kickouts land near y=L (their goal) + 70 m out = long; x > 2/3 width = our right
  mk('kickout', 'won_clean', { team: 'theirs', x: 75, y: 70 });
  mk('kickout', 'won_clean', { team: 'theirs', x: 80, y: 65 });
  mk('kickout', 'won_clean', { team: 'theirs', x: 10, y: 120 });
  assert.equal(kickoutFavourite(log, 'theirs').zone, null); // only 3
  mk('kickout', 'won_clean', { team: 'theirs', x: 78, y: 60 });
  const f = kickoutFavourite(log, 'theirs');
  assert.deepEqual([f.zone, f.n, f.d], [{ depth: 'long', side: 'right' }, 3, 4]);
});
