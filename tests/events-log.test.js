import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEvent, kickoutOutcome, kickoutWeWon, missingDetails } from '../src/events.js';
import { activeEvents, attackNumbers, deleteEvent, lastActive, moveToHalf, nextSeq, shiftTime, sortEvents, updateEvent } from '../src/log.js';
import { attackStarts, lastScore } from '../src/stats/index.js';
import { makeLog } from './helpers.js';

const ctx = { id: 'x', matchId: 'm', seq: 1, half: 1, timeMs: 0, now: 0 };

test('createEvent rejects unknown types and outcomes', () => {
  assert.throws(() => createEvent({ type: 'nope', outcome: 'point' }, ctx));
  assert.throws(() => createEvent({ type: 'attack', outcome: 'nope' }, ctx));
  assert.throws(() => createEvent({ type: 'kickout', outcome: 'won_clean' }, ctx)); // no team
});

test('kickout buttons map to the kicking team\'s outcome', () => {
  assert.equal(kickoutOutcome('ours', true, 'clean'), 'won_clean');
  assert.equal(kickoutOutcome('theirs', true, 'break'), 'lost_break'); // we won their kickout
  assert.equal(kickoutOutcome('theirs', true, 'out'), 'lost_out');
  const ev = createEvent({ type: 'kickout', outcome: 'lost_break', team: 'theirs' }, ctx);
  assert.equal(kickoutWeWon(ev), true);
});

test('delete is soft and undo targets the latest event', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point');
  const last = mk('attack', 'wide');
  assert.equal(lastActive(log).id, last.id);
  const after = deleteEvent(log, last.id, 1);
  assert.equal(after.length, 2); // still stored
  assert.equal(activeEvents(after).length, 1);
  assert.equal(lastActive(after).id, 'e1');
  assert.equal(nextSeq(after), 3);
});

test('attack numbers are derived and close gaps after a delete', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point');
  mk('kickout', 'won_clean', { team: 'ours' });
  mk('attack', 'wide');
  mk('attack', 'goal');
  assert.deepEqual([...attackNumbers(log).entries()], [['e1', 1], ['e3', 2], ['e4', 3]]);
  const after = deleteEvent(log, 'e3', 1);
  assert.equal(attackNumbers(after).get('e4'), 2);
});

test('edits are recorded and kept in order', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point');
  const after = updateEvent(log, 'e1', { player: 9 }, 5);
  assert.equal(after[0].player, 9);
  assert.equal(after[0].editedAt, 5);
  assert.equal(log[0].player, null); // original untouched
});

test('missing details: shots need a spot and a player', () => {
  const { mk } = makeLog();
  assert.deepEqual(missingDetails(mk('attack', 'wide')), ['spot on pitch', 'player']);
  assert.deepEqual(missingDetails(mk('attack', 'point', { x: 40, y: 120, player: 14 })), []);
  assert.deepEqual(missingDetails(mk('attack', 'turnover')), ['player']);
  assert.deepEqual(missingDetails(mk('attack', 'turnover'), { player_on_attacks: false }), []);
});

test('an opposition score is stored as their team', async () => {
  const { createEvent: ce } = await import('../src/events.js');
  const ev = ce({ type: 'opp_score', outcome: 'point', delta: 1 }, { id: 'x', matchId: 'm', seq: 1, half: 1, timeMs: 0, now: 0 });
  assert.equal(ev.team, 'theirs');
});

test('match order is half, then tap order: moving the clock back changes nothing', () => {
  const { log, mk } = makeLog();
  mk('turnover', 'won', { player: 5 }, { timeMs: 20 * 60000 });
  mk('attack', 'wide', {}, { timeMs: 19.4 * 60000 }); // clock put back a minute
  mk('attack', 'point', {}, { timeMs: 19.6 * 60000 });
  mk('attack', 'goal', {}, { half: 2, timeMs: 60000 });
  assert.deepEqual(sortEvents(log).map((e) => e.id), ['e1', 'e2', 'e3', 'e4']);
  assert.deepEqual([...attackNumbers(log).values()], [1, 2, 3]);
  assert.equal(attackStarts(log).get('e2'), 'turnover');
  assert.equal(lastScore(log, 'ours').id, 'e4');
});

test('correcting a minute or a half keeps the log in order', () => {
  const { log, mk } = makeLog();
  const a = mk('attack', 'wide', {}, { timeMs: 30000 });
  mk('attack', 'point', {}, { timeMs: 5 * 60000 });
  const b = mk('attack', 'goal', {}, { half: 2, timeMs: 60000 });
  assert.deepEqual(shiftTime(a, -60000, 6 * 60000), { timeMs: 0 }); // never before throw-in
  assert.deepEqual(shiftTime(a, 60000, 6 * 60000), { timeMs: 90000 });
  assert.deepEqual(shiftTime(b, 60000, 90000), { timeMs: 90000 }); // never past where the half has got to
  const moved = updateEvent(log, b.id, moveToHalf(b, 1, 36 * 60000), 1);
  assert.deepEqual(sortEvents(moved).map((e) => [e.id, e.half, e.timeMs / 60000]), [['e1', 1, 0.5], ['e2', 1, 5], ['e3', 1, 36]]);
  assert.deepEqual(moveToHalf(a, 2, 60000), { half: 2, timeMs: 0 });
  assert.deepEqual(moveToHalf(a, 1, 60000), {});
});
