// "At the finger" match screen: tap the pitch and the buttons open beside the
// spot, so eyes and hand stay in one place. This file only decides where the
// block goes, what it first offers, and its HTML. The buttons carry the same
// data-... names as the tabs, so app.js logs them with the same code and guards.

import { CONFIG } from '../config.js';
import { EVENT_TYPES } from '../events.js';
import { activeEvents } from '../log.js';
import { nextTab } from './layouts.js';

// Sizes are fixed, so for one spot the block is always in one place.
export const BLOCK = Object.freeze({ w: 380, h: 318 });
export const WHO = Object.freeze({ w: 380, h: 402 }); // the same block, asking which player
export const GAP = 24; // clear space between the spot and the block, px

// Where the block goes: level with the spot, on the side with more room, and
// slid up or down to stay inside the pitch area. spot and area in px; a spot with no x (a
// button in the side panel was tapped) puts the block at the panel's edge.
export function placeBlock(spot, area, size, gap = GAP) {
  const right = area.x + area.w;
  // Two blocks and a spot must fit across, or a spot in the middle has no room.
  const w = Math.max(280, Math.min(size.w, Math.floor(area.w / 2 - gap)));
  const h = Math.min(size.h, area.h);
  const wanted = spot.x == null ? right - w
    : spot.x < area.x + area.w / 2 ? spot.x + gap : spot.x - gap - w;
  const x = Math.max(area.x, Math.min(right - w, wanted));
  const y = Math.max(area.y, Math.min(area.y + area.h - h, spot.y - h / 2));
  return { x: Math.round(x), y: Math.round(y), w, h };
}

// The choices, always in this order. Only what this match tracks.
export function kinds(tracked = {}) {
  return ['attack', ...(tracked.opp_shots ? ['oppshot'] : []),
    ...(tracked.kickouts_ours ? ['ours'] : []), ...(tracked.kickouts_theirs ? ['theirs'] : [])];
}

// What the tap most likely is. After a score or wide it is the other team's
// kickout; otherwise it goes by which end was tapped (y = metres from our goal).
// Cards and subs in between change nothing. A new half starts with a throw-in.
const PLAY = new Set(['attack', 'opp_shot', 'opp_score', 'turnover', 'kickout']);
export function guessKind(log, tracked, half, y = null, cfg = CONFIG) {
  const last = activeEvents(log).filter((e) => e.half === half && PLAY.has(e.type) && !(e.type === 'opp_score' && e.delta < 0))
    .reduce((best, e) => (!best || e.seq > best.seq ? e : best), null);
  const next = last && nextTab(last, tracked);
  if (next === 'ours' || next === 'theirs') return next;
  if (y == null || y >= cfg.PITCH.lengthM / 2) return 'attack';
  // Near our goal with their shots not tracked: our kickout is likelier than our shot.
  return tracked?.opp_shots ? 'oppshot' : tracked?.kickouts_ours ? 'ours' : 'attack';
}

const isShotKind = (k) => k === 'attack' || k === 'oppshot';
const on = (yes) => (yes ? 'on" aria-pressed="true' : '" aria-pressed="false');

// us, them: names ready for HTML. stopped: the clock is not running.
export function blockHtml({ kind, tracked, us, them, fromFree, stopped, noSpot }) {
  const names = { attack: `${us}<br>shot`, oppshot: `${them}<br>shot`, ours: `${us}<br>kickout`, theirs: `${them}<br>kickout` };
  const top = `<div class="fg-kinds">${kinds(tracked).map((k) => `<button class="${on(k === kind)}" data-finger-kind="${k}">${names[k]}</button>`).join('')}</div>
    <i class="fg-team ${kind === 'attack' || kind === 'ours' ? 'us' : 'them'}" aria-hidden="true"></i>`;
  let body;
  if (isShotKind(kind)) {
    const attr = kind === 'attack' ? 'data-attack' : 'data-oppshot';
    const o = EVENT_TYPES.attack.outcomes;
    const btn = (k, cls) => `<button class="out ${cls}" ${attr}="${k}">${o[k].label}</button>`;
    body = `<div class="fg-outs">${btn('point', 'score')}${btn('two_point', 'score')}${btn('goal', 'score')}${btn('wide', 'miss')}${btn('short', 'miss')}${btn('blocked', 'miss')}</div>
      <label class="toggle inline fg-free"><input type="checkbox" id="fromFree" ${fromFree ? 'checked' : ''}><span>From a free</span></label>`;
  } else {
    const btn = (k, cls, label) => `<button class="out ${cls}" data-ko="${k}" data-ko-team="${kind}">${label}</button>`;
    body = `<div class="fg-outs ko">${btn('1-clean', 'score', `${us} won clean`)}${btn('1-break', 'score', `${us} won break`)}${btn('0-clean', 'miss', `${them} won clean`)}${btn('0-break', 'miss', `${them} won break`)}${btn('0-out', 'out-play', 'Out of play')}</div>`;
  }
  return `${top}${body}
    <div class="fg-foot"><span>${stopped ? '<b class="amb">Clock stopped</b>' : noSpot ? 'No spot' : ''}</span><button data-finger-close>Close</button></div>`;
}

// The player question, in the same block. rows / bench: HTML from the app.
export function whoHtml({ ask, rows, bench, subs, none, noun }) {
  return `<h2>${ask}</h2>
    ${subs ? `<div class="chips named fg-bench">${bench || '<span class="muted">No one on the bench.</span>'}</div>` : `<div class="formation">${rows}</div>`}
    <div class="fg-acts"><button data-subs>${subs ? 'On the pitch' : 'Subs'}</button><button data-scorer-skip>Unsure</button>${none ? '<button data-scorer-none>No single player</button>' : ''}<button class="danger" data-scorer-cancel aria-label="Cancel the ${noun}">Cancel</button></div>`;
}

// Side panel: everything with no spot, then the last six events.
// rows: [{ id, min, head, sub, cls, warn }] ready for HTML, newest first.
export function panelHtml({ hint, tracked, canSub, rows }) {
  const wide = '<button class="out neutral" data-attack="turnover">Attack lost<small>turnover</small></button>';
  const list = rows.map((r) => `<button class="fg-ev ${r.cls}" data-recent="${r.id}"><span>${r.min}</span><span class="tx"><b>${r.head}</b> <small>${r.sub}${r.warn ? ` <em class="amb">${r.warn}</em>` : ''}</small></span></button>`).join('');
  return `${hint}
    <div class="fg-side ${tracked.turnovers ? 'three' : ''}">
      ${wide}${tracked.turnovers ? '<button class="out score" data-to="won">Turnover won</button><button class="out miss" data-to="lost">Turnover lost<small>no attack</small></button>' : ''}
    </div>
    <div class="fg-side more ${canSub ? 'three' : ''}">
      ${canSub ? '<button class="out plain" data-sub-start>Make a sub</button>' : ''}<button class="out plain" data-card-start>Card</button><button class="out plain" data-finger-nospot>No spot<small>${tracked.kickouts_ours || tracked.kickouts_theirs ? 'shot, kickout' : 'shot'}</small></button>
    </div>
    <h3>Last six <small>tap to fix</small></h3>
    <div class="fg-list">${list || '<p class="muted">Nothing logged yet.</p>'}</div>`;
}
