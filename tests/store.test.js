// Failed saves are kept and retried; the line on screen counts them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeQueue, takeLive, unsavedText } from '../src/ui/store.js';
import { isBackedUp } from '../src/backup.js';

const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { await fn(); } finally { console.warn = w; } };

test('store: a failed save stays in the queue until it is written', () => quiet(async () => {
  let full = true;
  const disk = new Map();
  const q = makeQueue();
  const write = async (ev) => { if (full) throw new Error('QuotaExceeded'); disk.set(ev.id, ev); };
  await q.save('event', 'e1', { id: 'e1', v: 1 }, write);
  await q.save('event', 'e2', { id: 'e2', v: 1 }, write);
  await q.save('event', 'e1', { id: 'e1', v: 2 }, write); // edited while still not saved
  assert.equal(q.unsaved().event, 2);
  full = false;
  await q.retry();
  assert.equal(q.unsaved().event, 0);
  assert.equal(disk.get('e1').v, 2);
  assert.equal(disk.size, 2);
}));

test('store: an older version never lands on top of a newer one', async () => {
  const written = [];
  let go;
  const first = new Promise((r) => { go = r; });
  const q = makeQueue();
  const write = async (v) => { if (v === 'old') await first; written.push(v); };
  const a = q.save('match', 'm', 'old', write);
  q.save('match', 'm', 'mid', write);
  q.save('match', 'm', 'new', write);
  go();
  await a;
  await new Promise((r) => { setTimeout(r); });
  assert.deepEqual(written, ['old', 'new']);
  assert.deepEqual(q.values('match'), []);
});

test('store: a save that never answers counts as not saved; a deleted match is forgotten', () => {
  let t = 0;
  const q = makeQueue(() => {}, () => t);
  q.save('event', 'e1', { id: 'e1', matchId: 'm1' }, () => new Promise(() => {}));
  assert.equal(q.unsaved().event, 0);
  t = 4000;
  assert.equal(q.unsaved().event, 1);
  q.forget((kind, v) => v.matchId === 'm1');
  assert.equal(q.unsaved().event, 0);
});

test('store: wording of the line', () => {
  const none = { event: 0, match: 0, list: 0 };
  assert.equal(unsavedText(none), '');
  assert.equal(unsavedText({ ...none, event: 1, match: 1 }, true), '1 event not saved yet. Export the match soon.');
  assert.equal(unsavedText({ ...none, event: 3 }), '3 events not saved yet. Export the match soon.');
  assert.match(unsavedText({ ...none, match: 1 }), /^Match details not saved/);
  assert.match(unsavedText(none, true), /storage is not available/);
});

test('store: no lock support means no lock-out', async () => {
  assert.equal(await takeLive({}), true);
});

test('backup: only a file with everything in it counts', () => {
  assert.equal(isBackedUp({ exportedAt: null }), false);
  assert.equal(isBackedUp({ exportedAt: 5 }), true); // from before changes were stamped
  assert.equal(isBackedUp({ exportedAt: 5, changedAt: 6 }), false);
  assert.equal(isBackedUp({ exportedAt: 6, changedAt: 6 }), true);
});
