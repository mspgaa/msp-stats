import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEvent, kickoutOutcome, kickoutWeWon, missingDetails } from '../src/events.js';
import { activeEvents, attackNumbers, deleteEvent, lastActive, nextSeq, updateEvent } from '../src/log.js';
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
