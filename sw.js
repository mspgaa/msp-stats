// Service worker: keeps a copy of every app file on the iPad so the app
// opens with no signal at the pitch.
//
// Updates: a new version downloads in the background but WAITS. The app
// only switches to it from the main menu when no match is open (spec:
// "no updates mid-match").
//
// VERSION is a hash of every file below. `npm run sw` recomputes it; the
// tests fail if you forget, so the iPad can never keep a stale copy.

const VERSION = 'v-4eddf1109740';
const CACHE = `msp-stats-${VERSION}`;

// Every file the app needs, relative to this file. Kept in step by a test.
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/crest.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'src/backup.js',
  'src/clock.js',
  'src/config.js',
  'src/csv.js',
  'src/db.js',
  'src/events.js',
  'src/flags.js',
  'src/import.js',
  'src/log.js',
  'src/picklist.js',
  'src/pitch.js',
  'src/placeholder-squad.js',
  'src/preloaded-lists.js',
  'src/report/pdf-kit.js',
  'src/report/pdf-phone.js',
  'src/report/pdf.js',
  'src/report/report-data.js',
  'src/reopen.js',
  'src/squad.js',
  'src/stats/attacks.js',
  'src/stats/cards.js',
  'src/stats/index.js',
  'src/stats/kickouts.js',
  'src/stats/players.js',
  'src/stats/score.js',
  'src/stats/season.js',
  'src/stats/season-detail.js',
  'src/stats/shots.js',
  'src/stats/timeline.js',
  'src/stats/trusted.js',
  'src/stats/turnovers.js',
  'src/stats/opp-shots.js',
  'src/stats/chains.js',
  'src/stats/util.js',
  'src/ui/app.js',
  'src/ui/layout-board.css',
  'src/ui/layout-board.js',
  'src/ui/layout-finger.css',
  'src/ui/layout-finger.js',
  'src/ui/layouts.js',
  'src/ui/look.css',
  'src/ui/menu-pages.css',
  'src/ui/menu-pages.js',
  'src/ui/motion.css',
  'src/ui/motion.js',
  'src/ui/pdf-view.js',
  'src/ui/pitch-view.js',
  'src/ui/store.js',
  'src/ui/season-pages.js',
  'src/ui/styles.css',
  'src/ui/timeline-view.js',
  'src/update.js',
  'src/zip.js',
  'vendor/jspdf/jspdf.umd.min.js',
  'vendor/pdfjs/pdf.min.js',
  'vendor/pdfjs/pdf.worker.min.js',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache so we store fresh files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('msp-stats-') && k !== CACHE).map((k) => caches.delete(k)),
  )));
});

// The app asks for this only when no match is open.
self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  // The menu shows which version is running, to check before a match.
  if (e.data === 'VERSION') e.source?.postMessage({ version: VERSION });
});

// Cache first: the installed version is always what runs, online or not.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true })
      ?? (req.mode === 'navigate' ? await cache.match('index.html') : undefined);
    return hit ?? fetch(req);
  })());
});
