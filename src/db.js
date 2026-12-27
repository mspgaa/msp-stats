// On-device storage (IndexedDB). Every event is written the moment it's tapped.
// Two stores: matches (match info + clock) and events (one row per event).

const DB_NAME = 'msp-stats';
const DB_VERSION = 3; // v2 added the squad store, v3 the lists store (teams, venues)
const OPEN_TIMEOUT_MS = 4000; // iPad Safari sometimes never answers an open
const TX_TIMEOUT_MS = 8000; // ... or a read / write, after the app was in the background
const FAIL_FAST_MS = 2000; // after a timeout, don't make every caller wait again
let dbPromise = null;
let deadUntil = 0;
let deadError = null;

const timeoutError = (what) => new DOMException(what, 'TimeoutError');

function connect() {
  return new Promise((resolve, reject) => {
    let done = false;
    let why = 'On-device storage did not answer';
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    const timer = setTimeout(() => { done = true; reject(timeoutError(why)); }, OPEN_TIMEOUT_MS);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('matches')) db.createObjectStore('matches', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' }).createIndex('matchId', 'matchId');
      if (!db.objectStoreNames.contains('squad')) db.createObjectStore('squad', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('lists')) db.createObjectStore('lists', { keyPath: 'id' });
    };
    req.onblocked = () => { why = 'Another tab with an older version of the app is open. Close it'; };
    req.onsuccess = () => {
      const db = req.result;
      if (done) { db.close(); return; } // answered after we gave up
      clearTimeout(timer);
      // iOS drops the connection in the background; another tab may need to upgrade.
      db.onclose = drop;
      db.onversionchange = () => { drop(); db.close(); };
      resolve(db);
    };
    req.onerror = () => { clearTimeout(timer); reject(req.error); };
  });
}

function drop() { dbPromise = null; }

function open() {
  if (Date.now() < deadUntil) return Promise.reject(deadError);
  if (!dbPromise) {
    const p = connect();
    dbPromise = p;
    p.catch(() => { if (dbPromise === p) drop(); });
  }
  return dbPromise;
}

// Problems that a new connection can cure.
const RECONNECT = new Set(['InvalidStateError', 'UnknownError', 'TimeoutError', 'AbortError']);

// One transaction: resolves only once it is really on the disk (complete), and
// rejects if it aborts (a full disk aborts with no request error).
function attempt(db, stores, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const timer = setTimeout(() => {
      reject(timeoutError('On-device storage did not answer'));
      try { tx.abort(); } catch { /* already over */ }
    }, TX_TIMEOUT_MS);
    const fail = (e) => { clearTimeout(timer); reject(tx.error ?? e?.target?.error ?? new DOMException('The save was stopped', 'AbortError')); };
    let req;
    tx.oncomplete = () => { clearTimeout(timer); resolve(req?.result); };
    tx.onerror = fail;
    tx.onabort = fail;
    // Half a change must never be kept (e.g. the list cleared, then a bad row).
    try { req = fn(tx); } catch (err) { fail({ target: { error: err } }); try { tx.abort(); } catch { /* already over */ } }
  });
}

async function runTx(stores, mode, fn) {
  for (let tries = 0; ; tries++) {
    let opened = null;
    try {
      const p = open();
      const db = await p;
      opened = p;
      const out = await attempt(db, stores, mode, fn);
      deadUntil = 0;
      return out;
    } catch (err) {
      const again = !opened || RECONNECT.has(err?.name);
      if (opened && again && dbPromise === opened) { drop(); opened.then((db) => db.close()); }
      if (tries > 0 || !again || Date.now() < deadUntil) {
        if (err?.name === 'TimeoutError') { deadUntil = Date.now() + FAIL_FAST_MS; deadError = err; }
        throw err;
      }
    }
  }
}

const run = (store, mode, fn) => runTx(store, mode, (tx) => fn(tx.objectStore(store)));

export const saveMatch = (meta) => run('matches', 'readwrite', (s) => s.put(meta));
export const saveEvent = (ev) => run('events', 'readwrite', (s) => s.put(ev));
export const loadMatches = () => run('matches', 'readonly', (s) => s.getAll());
export const loadSquad = () => run('squad', 'readonly', (s) => s.getAll());
export const saveSquad = (players) => run('squad', 'readwrite', (s) => { s.clear(); players.forEach((p) => s.put(p)); });
// Remove a match and all its events for good (practice / test matches).
const removeMatch = (tx, matchId, then = () => {}) => {
  const events = tx.objectStore('events');
  events.index('matchId').getAllKeys(matchId).onsuccess = (e) => {
    for (const key of e.target.result) events.delete(key);
    then();
  };
  tx.objectStore('matches').delete(matchId);
};
export const deleteMatch = (matchId) => runTx(['matches', 'events'], 'readwrite', (tx) => { removeMatch(tx, matchId); });
// An imported match goes in whole or not at all, in place of any copy already here.
export const putMatch = (meta, events) => runTx(['matches', 'events'], 'readwrite', (tx) => {
  removeMatch(tx, meta.id, () => {
    for (const ev of events) tx.objectStore('events').put(ev);
    tx.objectStore('matches').put(meta);
  });
});
export const loadEvents = (matchId) => run('events', 'readonly', (s) => s.index('matchId').getAll(matchId));
// Saved pick-lists: { id: 'opposition' | 'venue', items: [string] }
// preloaded: true once the starting entries have been added (so removals stick).
export const loadListRecord = (id) => run('lists', 'readonly', (s) => s.get(id)).then((r) => r ?? { id, items: [], preloaded: false });
export const loadList = (id) => loadListRecord(id).then((r) => r.items);
export const saveList = (id, items) => run('lists', 'readwrite', (s) => s.put({ id, items, preloaded: true }));
