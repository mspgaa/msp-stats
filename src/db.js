// On-device storage (IndexedDB). Every event is written the moment it's tapped.
// Two stores: matches (match info + clock) and events (one row per event).

const DB_NAME = 'msp-stats';
const DB_VERSION = 3; // v2 added the squad store, v3 the lists store (teams, venues)
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('matches')) db.createObjectStore('matches', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' }).createIndex('matchId', 'matchId');
        if (!db.objectStoreNames.contains('squad')) db.createObjectStore('squad', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('lists')) db.createObjectStore('lists', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const saveMatch = (meta) => run('matches', 'readwrite', (s) => s.put(meta));
export const saveEvent = (ev) => run('events', 'readwrite', (s) => s.put(ev));
export const loadMatches = () => run('matches', 'readonly', (s) => s.getAll());
export const loadSquad = () => run('squad', 'readonly', (s) => s.getAll());
export const saveSquad = (players) => run('squad', 'readwrite', (s) => { s.clear(); players.forEach((p) => s.put(p)); });
// Remove a match and all its events for good (practice / test matches).
export async function deleteMatch(matchId) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['matches', 'events'], 'readwrite');
    tx.objectStore('matches').delete(matchId);
    const idx = tx.objectStore('events').index('matchId');
    idx.openKeyCursor(IDBKeyRange.only(matchId)).onsuccess = (e) => {
      const cur = e.target.result;
      if (cur) { tx.objectStore('events').delete(cur.primaryKey); cur.continue(); }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export const loadEvents = (matchId) => run('events', 'readonly', (s) => s.index('matchId').getAll(matchId));
// Saved pick-lists: { id: 'opposition' | 'venue', items: [string] }
// preloaded: true once the starting entries have been added (so removals stick).
export const loadListRecord = (id) => run('lists', 'readonly', (s) => s.get(id)).then((r) => r ?? { id, items: [], preloaded: false });
export const loadList = (id) => loadListRecord(id).then((r) => r.items);
export const saveList = (id, items) => run('lists', 'readwrite', (s) => s.put({ id, items, preloaded: true }));
