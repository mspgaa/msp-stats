// The match screen in two versions. "Next up" is the one JJ picked (2027-01-02).
// "Tabs" stays as a fallback until Next up has been used in a real match; then
// it and this choice can go. Both log the same events, so changing mid-match is safe.

import { EVENT_TYPES } from '../events.js';

export const LAYOUTS = Object.freeze({
  next: { label: 'Next up', note: 'The app opens the next tab for you: a score or wide opens the kickout, a kickout goes back to Attack. You can still tap any tab.' },
  tabs: { label: 'Tabs', note: 'Same buttons, but the tab only changes when you tap it, as before.' },
});

const KEY = 'msp.layout';
const DEFAULT = 'next';
export function getLayout() {
  try { const k = localStorage.getItem(KEY); return Object.hasOwn(LAYOUTS, k) ? k : DEFAULT; } catch { return DEFAULT; }
}
export function setLayout(k) {
  if (k in LAYOUTS) try { localStorage.setItem(KEY, k); } catch { /* private mode: stays as it is */ }
}

// The choice, opened from Home or from the help sheet in a match.
export function layoutChoice() {
  const cur = getLayout();
  return `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>Match screen</h2></div>
    <p class="muted">Two versions. They log the same things, so you can change at any time, even in a match.</p>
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
