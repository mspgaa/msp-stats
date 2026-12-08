import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleFlag, isFlagged, eventUnreliable, flaggableStats, flagSummary } from '../src/flags.js';
import { eventsToCsv, CSV_COLUMNS, matchHeader } from '../src/csv.js';
import { headerToMeta } from '../src/import.js';
import { makeLog } from './helpers.js';

test('toggle a flag on and off for one half', () => {
  let u = toggleFlag({}, 'kickouts_ours', 1);
  assert.ok(isFlagged(u, 'kickouts_ours', 1));
  assert.ok(!isFlagged(u, 'kickouts_ours', 2));
  u = toggleFlag(u, 'kickouts_ours', 1);
  assert.deepEqual(u, {});
});

test('a flag marks only that stat in that half', () => {
  const { mk } = makeLog();
  const u = { shots: [2] };
  assert.equal(eventUnreliable(mk('attack', 'wide', {}, { half: 2 }), u), true);
  assert.equal(eventUnreliable(mk('attack', 'turnover', {}, { half: 2 }), u), false); // not a shot
  assert.equal(eventUnreliable(mk('attack', 'wide', {}, { half: 1 }), u), false);
  assert.equal(eventUnreliable(mk('kickout', 'won_clean', { team: 'ours' }, { half: 2 }), u), false);
});

test('flagged data is kept in the CSV with unreliable=1, and in the header', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'won_clean', { team: 'theirs' }, { half: 1 });
  mk('kickout', 'won_clean', { team: 'theirs' }, { half: 2 });
  const u = { kickouts_theirs: [1] };
  const rows = eventsToCsv(log, undefined, [], {}, u).trim().split('\n').slice(1);
  const i = CSV_COLUMNS.indexOf('unreliable');
  assert.deepEqual(rows.map((r) => r.split(',')[i]), ['1', '0']);
  const h = matchHeader({ id: 'm1', unreliable: u, tracked: {} });
  assert.deepEqual(headerToMeta(JSON.parse(JSON.stringify(h))).unreliable, u);
});

test('untracked stats cannot be flagged; summary text', () => {
  assert.ok(!flaggableStats({ kickouts_theirs: false }).some((s) => s.id === 'kickouts_theirs'));
  assert.equal(flagSummary({ shots: [1, 2] }, (h) => (h === 1 ? '1st' : '2nd')), 'Shots (1st, 2nd)');
});
