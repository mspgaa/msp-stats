// Offline copy + safe updates. See sw.js.
// A new version is downloaded in the background and only switched to
// when applyUpdateIfSafe() is called with no match open.

let waiting = null;
let switching = false;
let registration = null;

// onReady: called when a new version has downloaded (to apply it if safe now).
export function registerOffline(onReady = () => {}) {
  // Service workers need https or localhost (not the laptop's LAN address).
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    registration = reg;
    if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; onReady(); }
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        // "installed" with an existing controller = an update is ready.
        if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; onReady(); }
      });
    });
  }).catch((err) => console.error('Offline copy not installed', err));

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (switching) window.location.reload();
  });
}

// Look for a new version now (the browser only looks when the page loads).
export function checkForUpdate() { registration?.update().catch(() => { /* no signal */ }); }

export const updateReady = () => !!waiting;

// Call only from the main menu, and only when no match is in progress.
export function applyUpdateIfSafe(matchOpen) {
  if (!waiting || matchOpen) return false;
  switching = true;
  waiting.postMessage('SKIP_WAITING');
  waiting = null;
  return true;
}
