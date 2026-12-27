import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardState, menAt, cardCounts } from '../src/stats/cards.js';
import { matchMs, nextHalf, stop, start, newClock } from '../src/clock.js';
import { eventsToCsv, CSV_COLUMNS } from '../src/csv.js';
import { createEvent, missingDetails } from '../src/events.js';
import { deleteEvent } from '../src/log.js';
import { makeLog } from './helpers.js';
import { CONFIG } from '../src/config.js';

const MIN = 60000;

test('black card: sin bin for 10 minutes, then back to 15', () => {
  const { log, mk } = makeLog();
  mk('card', 'black', { team: 'ours', player: 6, playerId: 'p6' }, { timeMs: 20 * MIN });
  const at = (m) => cardState(log, 1, m * MIN).ours;
  assert.equal(at(19).men, 15);
  assert.equal(at(20).men, 14);
  assert.equal(at(25).binned[0].leftMs, 5 * MIN);
  assert.equal(at(30).men, 15);
});

test('sin bin runs on across half time, using the real length of the 1st half', () => {
  const { log, mk } = makeLog();
  mk('card', 'black', { team: 'theirs' }, { half: 1, timeMs: 34 * MIN });
  const played = { 1: 37 * MIN }; // 2 minutes of added time
  // 3 min served in the 1st half, 7 min left into the 2nd
  assert.equal(cardState(log, 2, 6 * MIN, played).theirs.men, 14);
  assert.equal(cardState(log, 2, 7 * MIN, played).theirs.men, 15);
});

test('red card: off for the rest of the match, and ends any sin bin', () => {
  const { log, mk } = makeLog();
  mk('card', 'black', { team: 'ours', player: 9, playerId: 'p9' }, { timeMs: 10 * MIN });
  mk('card', 'red', { team: 'ours', player: 9, playerId: 'p9' }, { timeMs: 12 * MIN });
  const s = cardState(log, 2, 30 * MIN).ours;
  assert.equal(s.men, 14);
  assert.equal(s.binned.length, 0);
  assert.equal(cardState(log, 1, 13 * MIN).ours.men, 14); // not 13
});

test('clock moved back after a card: he is still off, and earlier events are not touched', () => {
  const { log, mk } = makeLog();
  const before = mk('attack', 'point', {}, { timeMs: 19 * MIN });
  mk('card', 'red', { team: 'ours', player: 5 }, { timeMs: 20 * MIN });
  mk('card', 'black', { team: 'theirs' }, { timeMs: 20 * MIN });
  const after = mk('attack', 'wide', {}, { timeMs: 19.5 * MIN });
  const live = cardState(log, 1, 19.5 * MIN, {}, CONFIG, true);
  assert.equal(live.ours.men, 14);
  assert.equal(live.theirs.binned[0].leftMs, 10 * MIN);
  assert.deepEqual(menAt(log, before), { us: 15, them: 15 });
  assert.deepEqual(menAt(log, after), { us: 14, them: 14 });
});

test('yellow card: no one off', () => {
  const { log, mk } = makeLog();
  mk('card', 'yellow', { team: 'ours', player: 3 }, { timeMs: 5 * MIN });
  assert.equal(cardState(log, 1, 6 * MIN).ours.men, 15);
  assert.deepEqual(cardCounts(log).ours, { yellow: 1, black: 0, red: 0 });
});

test('deleted card does not count', () => {
  const { log, mk } = makeLog();
  const ev = mk('card', 'red', { team: 'theirs' }, { timeMs: 5 * MIN });
  assert.equal(cardState(deleteEvent(log, ev.id, 1), 1, 6 * MIN).theirs.men, 15);
});

test('menAt + CSV columns: men on the pitch for every event', () => {
  const { log, mk } = makeLog();
  const before = mk('attack', 'point', { player: 14 }, { timeMs: 1 * MIN });
  mk('card', 'black', { team: 'theirs' }, { timeMs: 2 * MIN });
  const during = mk('attack', 'goal', { player: 11 }, { timeMs: 3 * MIN });
  assert.deepEqual(menAt(log, before), { us: 15, them: 15 });
  assert.deepEqual(menAt(log, during), { us: 15, them: 14 });
  const lines = eventsToCsv(log).trim().split('\n');
  const col = (c) => CSV_COLUMNS.indexOf(c);
  assert.equal(lines[3].split(',')[col('men_them')], '14');
  assert.equal(lines[3].split(',')[col('data_format_version')], String(CONFIG.DATA_FORMAT_VERSION));
});

test('card needs a team; our card with no player is flagged at half time', () => {
  const ctx = { id: 'x', matchId: 'm', seq: 1, half: 1, timeMs: 0, now: 0 };
  assert.throws(() => createEvent({ type: 'card', outcome: 'red' }, ctx));
  assert.deepEqual(missingDetails(createEvent({ type: 'card', outcome: 'yellow', team: 'ours' }, ctx)), ['player']);
  assert.deepEqual(missingDetails(createEvent({ type: 'card', outcome: 'yellow', team: 'theirs' }, ctx)), []);
});

test('nextHalf remembers how long the half really lasted', () => {
  const c = stop(start(newClock(), 0), 37 * MIN);
  const n = nextHalf(c);
  assert.equal(n.played[1], 37 * MIN);
  assert.equal(matchMs(2, 5 * MIN, n.played), 42 * MIN);
  assert.equal(matchMs(2, 5 * MIN, {}), 40 * MIN);
});

test('"still logging?" nudge: only with the clock running, after 5 quiet minutes', async () => {
  const { idleNudgeDue } = await import('../src/clock.js');
  const running = start(newClock(), 0);
  assert.equal(idleNudgeDue(running, 0, 4 * MIN), false);
  assert.equal(idleNudgeDue(running, 0, 5 * MIN), true);
  assert.equal(idleNudgeDue(running, 2 * MIN, 5 * MIN), false);
  assert.equal(idleNudgeDue(stop(running, 1), 0, 9 * MIN), false);
});
