// The match screen comes in a few versions so JJ can compare them (2026-12-27).
// They all log the same events, so it is safe to change version mid-match.
// Once one is picked, the others and this choice can go.

import { EVENT_TYPES } from '../events.js';

export const LAYOUTS = Object.freeze({
  tabs: { label: 'Tabs', note: 'You pick the tab, as before.' },
  next: { label: 'Next up', note: 'Same tabs, but the app opens the next one: a score or wide opens the kickout, a kickout goes back to Attack.' },
  board: { label: 'One board', note: 'No tabs. Every button is always in the same place: tap the spot, then the result.' },
  finger: { label: 'At the finger', note: 'Tap the pitch and the buttons open beside your finger.' },
});

const KEY = 'msp.layout';
export function getLayout() {
  try { const k = localStorage.getItem(KEY); return k in LAYOUTS ? k : 'tabs'; } catch { return 'tabs'; }
}
export function setLayout(k) {
  if (k in LAYOUTS) try { localStorage.setItem(KEY, k); } catch { /* private mode: stays as it is */ }
}

// The choice, opened from Home or from the help sheet in a match.
export function layoutChoice() {
  const cur = getLayout();
  return `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>Match screen</h2></div>
    <p class="muted">Four versions to try. They log the same things, so you can change at any time, even in a match.</p>
    <div class="layout-pick">${Object.entries(LAYOUTS).map(([k, l]) => `<button class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}" data-layout="${k}"><b>${l.label}</b><span>${l.note}</span></button>`).join('')}</div>`;
}

// "Next up": which tab comes after an event, or null to stay put.
// Only what must follow: a score or wide means a kickout by the other team, and
// after any kickout (or a shot that stays in play) the ball is live again.
export function nextTab(ev, tracked = {}) {
  const dead = (type) => EVENT_TYPES[type].outcomes[ev.outcome]?.score || ev.outcome === 'wide';
  const tab = ev.type === 'attack' ? (dead('attack') ? 'theirs' : null)
    : ev.type === 'opp_shot' ? (dead('opp_shot') ? 'ours' : 'attack')
      : ev.type === 'opp_score' ? (ev.delta > 0 ? 'ours' : null)
        : ev.type === 'kickout' ? 'attack' : null;
  const off = (tab === 'ours' && !tracked.kickouts_ours) || (tab === 'theirs' && !tracked.kickouts_theirs);
  return off ? 'attack' : tab;
}
