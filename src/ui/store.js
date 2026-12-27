// Saving with a safety net. Anything that could not be written to the iPad is
// kept here and tried again until it is, and a line on screen says so.
// Also keeps a match open in one tab only.

import * as db from '../db.js';
import { safeMeta } from '../import.js';

export const RETRY_MS = 5000;
const SLOW_MS = 3000; // a save that takes longer than this counts as not saved

// ---------- the queue ----------
// One entry per thing being saved (an event, a match, a list), always holding
// its newest version. An entry leaves only when that version is written.
export function makeQueue(onChange = () => {}, now = () => Date.now()) {
  const items = new Map(); // key -> { kind, value, write, busy, failed, at }
  async function send(key) {
    const it = items.get(key);
    if (!it || it.busy) return;
    it.busy = true;
    const { write } = it;
    let ok = false;
    try { await write(); ok = true; } catch (err) { console.warn('Not saved yet', key, err); }
    it.busy = false;
    if (items.get(key) !== it) { onChange(); return; } // dropped meanwhile
    if (ok && it.write === write) items.delete(key);
    else if (ok) { send(key); return; } // changed while it was being written
    else it.failed = true;
    onChange();
  }
  return {
    save(kind, id, value, writer) {
      const key = `${kind}:${id}`;
      const it = items.get(key) ?? { kind, busy: false, failed: false, at: now() };
      it.value = value;
      it.write = () => writer(value);
      items.set(key, it);
      return send(key);
    },
    retry: () => Promise.all([...items.keys()].map(send)),
    forget: (test) => { for (const [key, it] of items) if (test(it.kind, it.value)) items.delete(key); onChange(); },
    // What has failed, or is taking too long: { event, match, list }
    unsaved() {
      const n = { event: 0, match: 0, list: 0 };
      for (const it of items.values()) if (it.failed || now() - it.at > SLOW_MS) n[it.kind] += 1;
      return n;
    },
    values: (kind) => [...items.values()].filter((it) => it.kind === kind).map((it) => it.value),
  };
}

// The line on screen. down: the device can't be read at all. unread: the team
// list or pick-lists couldn't be read at the start.
export function unsavedText(n, down = false, unread = false) {
  if (n.event) return `${n.event} event${n.event === 1 ? '' : 's'} not saved yet. Export the match soon.`;
  if (n.match) return 'Match details not saved yet. Export the match soon.';
  if (down) return 'On-device storage is not available. New data will be lost on reload.';
  if (n.list) return 'Changes to a list not saved yet.';
  if (unread) return 'The team list could not be read yet. Trying again.';
  return '';
}

// ---------- the app's store ----------
let down = false; // the last try to read the saved matches failed
let unread = false; // the app could not load everything at the start
let onBack = () => {};

function showUnsaved() {
  const text = unsavedText(queue.unsaved(), down, unread);
  const el = document.querySelector('#unsaved');
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
  document.body.classList.toggle('unsaved-on', !!text);
}
const queue = makeQueue(showUnsaved);

export const saveEvent = (ev) => {
  queue.retry(); // every log also tries what is still waiting
  return queue.save('event', ev.id, ev, db.saveEvent);
};
export const saveMatch = (meta) => queue.save('match', meta.id, meta, db.saveMatch);
export const saveSquad = (players) => queue.save('list', 'squad', players, db.saveSquad);
export const saveList = (id, items) => queue.save('list', id, items, (v) => db.saveList(id, v));
export async function deleteMatch(id) {
  await db.deleteMatch(id);
  queue.forget((kind, v) => (kind === 'event' && v.matchId === id) || (kind === 'match' && v.id === id));
}
// Nothing may reload the page while something is only in memory.
export const allSaved = () => !down && ['event', 'match', 'list'].every((k) => !queue.values(k).length);

const newest = (stored, waiting) => {
  const byId = new Map(stored.map((x) => [x.id, x]));
  for (const x of waiting) byId.set(x.id, x);
  return [...byId.values()];
};

// Saved matches, with anything still waiting to be written.
export async function loadMatches() {
  try {
    const stored = (await db.loadMatches()).map(safeMeta);
    setDown(false);
    return newest(stored, queue.values('match'));
  } catch (err) { setDown(true); throw err; }
}

// Every event of a match. Tries again, then throws: never an empty log for a
// match that has events, or the logger would carry on from 0-0.
export async function loadEvents(id) {
  for (let tries = 1; ; tries++) {
    try { return newest(await db.loadEvents(id), queue.values('event').filter((ev) => ev.matchId === id)); }
    catch (err) { if (tries >= 3) throw err; }
  }
}

export const isDown = () => down || unread;
// Matches not written yet (all there is to show if the device can't be read).
export const waitingMatches = () => queue.values('match');
function setDown(v) { down = v; showUnsaved(); }
export function setUnread(v) { unread = v; showUnsaved(); }

// back: called when storage that could not be read at the start works again.
export function startStore(back) {
  onBack = back;
  const again = async () => {
    showUnsaved();
    await queue.retry();
    if (isDown() && await loadMatches().then(() => true, () => false)) onBack();
  };
  setInterval(again, RETRY_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });
}

// ---------- one tab at a time ----------
// Two tabs on the same match would write over each other's clock and notes.
// Browsers without locks (or a page not on https) just carry on as before.
const LOCK = 'msp-live';
const LOCK_WAIT_MS = 1500; // a reload: the old page can take a moment to let go
let held = null; // lets go of the lock
let taking = null;

// true: this tab may log. steal: take it from the other tab (the person asked).
// lost: called if another tab takes it from us.
export function takeLive({ steal = false, lost = () => {} } = {}) {
  if (held) return Promise.resolve(true);
  if (!globalThis.navigator?.locks?.request) return Promise.resolve(true);
  taking ??= new Promise((resolve) => {
    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(), LOCK_WAIT_MS);
    let mine = null;
    navigator.locks.request(LOCK, steal ? { steal: true } : { signal: giveUp.signal }, () => {
      clearTimeout(timer);
      return new Promise((free) => { mine = free; held = free; resolve(true); });
    }).catch((err) => {
      clearTimeout(timer);
      if (mine) { if (held === mine) { held = null; lost(); } return; }
      resolve(err?.name !== 'AbortError'); // locks not working here: never keep the logger out
    });
  }).finally(() => { taking = null; });
  return taking;
}
export function releaseLive() { held?.(); held = null; }
