// Wires the screen to the event log. The log is the only stored stats data;
// score, stats and maps are rebuilt from it on every render.

import { CONFIG, matchConfig } from '../config.js';
import { EVENT_TYPES, createEvent, describe, isShot, kickoutOutcome, kickoutWeWon, missingDetails, outcomeDef, TURNOVER_HOW, TURNOVER_LOST_HOW, HOW_ORDER, howOptions, howLabel } from '../events.js';
import { appendEvent, activeEvents, attackNumbers, deleteEvent, lastActive, nextSeq, isBefore, moveToHalf, repeatKickout, shiftTime, sortEvents, updateEvent } from '../log.js';
import { arcDoubt, shotSpotFix } from '../pitch.js';
import * as Clock from '../clock.js';
import { matchSummary, formatScore, shotList, oppScore, lastScore, cardState, oppShotList, mirrored, CHAIN_STARTS, attackStarts } from '../stats/index.js';
import { lastAndEarlier, matchResult, seasonSummary, seasonYear, seasonYears } from '../stats/season.js';
import { kickoutsByMatch, seasonKickouts, seasonShooting, seasonTurnovers } from '../stats/season-detail.js';
import { linkPlayers, playerProfile } from '../stats/players.js';
import { backupText, homeLastHtml, homeMatchesHtml, isKeeper, matchRow, playersHtml, profileHtml, recordText, tagButtons, yearSeg } from './menu-pages.js';
import { homeTrendHtml, kickoutsHtml, NO_MATCHES, overviewHtml, seasonTabs, shootingHtml, turnoversHtml } from './season-pages.js';
import { editDetails, reopenMatch } from '../reopen.js';
import { eventsToCsv, matchHeader } from '../csv.js';
import { loadListRecord, loadSquad, putMatch } from '../db.js';
import { allSaved, deleteMatch, isDown, loadEvents, loadMatches, releaseLive, saveEvent, saveList, saveMatch, saveSquad, setUnread, startStore, takeLive, waitingMatches } from './store.js';
import { isBackedUp } from '../backup.js';
import { addToList, isListed, removeFromList, searchList } from '../picklist.js';
import { PRELOADED_LISTS, LATER_SEEDS } from '../preloaded-lists.js';
import { matchesFromFiles, unzipFiles } from '../import.js';
import { FORMATION_ROWS, fieldState, buildLineup, lineupEntry, lineupProblems, mergeSquad, parseSquadText, shortName, sortSquad, surnameInitial, normalizePicks, placePlayer, squadToCsv, positionTags, togglePositionTag, buttonNames, decodeListFile, pickClashes, validNumber } from '../squad.js';
import { createPitch } from './pitch-view.js';
import { timelineSvg } from './timeline-view.js';
import { timelineMarks, timelineHalves } from '../stats/timeline.js';
import { PLACEHOLDER_SQUAD } from '../placeholder-squad.js';
import { zipFiles } from '../zip.js';
import { getLayout, LAYOUTS, layoutChoice, nextTab, setLayout } from './layouts.js';
import { boardAsk, boardHtml, boardSub, boardTools } from './layout-board.js';
import { BLOCK, WHO, blockHtml, guessKind, panelHtml, placeBlock, whoHtml } from './layout-finger.js';
import { openPdf, clearPdf } from './pdf-view.js';
import { makeReportPdf, reportFileName } from '../report/pdf.js';
import { shortTeam } from '../squad.js';
import { registerOffline, applyUpdateIfSafe, checkForUpdate } from '../update.js';
import { afterMotion, enablePressedLook, glide, holdToConfirm, replay, segFor, syncAllSegs } from './motion.js';
import { flaggableStats, isFlagged, toggleFlag, flagSummary } from '../flags.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Date.now();
const newId = () => `${now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
// Today as YYYY-MM-DD in the iPad's own time zone (toISOString is UTC).
const localDate = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const blankPending = () => ({ x: null, y: null, player: null, fromFree: false });

const S = {
  meta: null,
  lists: { opposition: [], venue: [] }, // saved teams and venues for the pick-lists
  log: [],
  mode: 'attack', // 'attack' | 'ours' | 'theirs'
  pending: blankPending(),
  filters: { half: 'all', source: 'all', player: 'all' },
  statsMap: 'shots-us', // stats screen map: shots-us / shots-them / ko-us / ko-them
  showSubs: false,
  moving: null, // event being re-placed on the pitch: { id, back }
  finger: null, // "At the finger": the open block of buttons: { kind, picked, x, y } or { kind, py } with no spot
  fingerAt: null, // where the last thing was logged from, so the player question opens there
  needSpot: null, // just logged with no spot: { id, at }; the next pitch tap fills it
  asking: null, // One board: the event the panel is asking a player for: { id, subs }
  recent: [], // [{ id, at }]
  sheet: null, // what the dialog is showing: { kind, id? }
  squad: [], // the long list, saved on the device
  subMode: null, // making a sub: { onId, blood }
  lastActivity: null, // for the "still logging?" nudge
  binKey: '', // who's in the sin bin / off now, to redraw when it changes
  lastColours: null, // MSP colours used last match
  comp: '', // competition picked on Season overview and Players
  year: '', // season picked on Home, Season and Players ('' = the newest)
  seasonView: 'overview', // Season page: overview / shooting / kickouts / turnovers
  seasonShots: 'all', // Season, Shooting: all / play / free
  playerGroup: 'all', // Players page: 'all' or a position tag
  playerSort: null, // Players page: { key, back } once a heading is tapped
  minShots: 0, // Players page: only players with this many shots
  fixing: false, // fixing a finished match's events: S.meta / S.log are that match, never live
  player: null, // open profile: { id, view, from }
  loaded: false, // the team list and pick-lists were read (never write over ones we couldn't read)
  blocked: null, // why a match wouldn't open: { id, why: 'tab' | 'read' }
  kept: null, // the match just left, in case the device can't give it back: { meta, log }
  picks: {}, // setup screen: { playerId: { role: 'start'|'sub'|'out', number } }
};

// ---------- storage ----------
// Saves never fail here: store.js keeps what wasn't written, says so and tries again.
const saveMeta = () => saveMatch(S.meta);
// Something a backup file should hold has changed (event, notes, flag, team,
// half), so a file saved before now is out of date. Every such change comes here.
const stamped = (meta) => ({ ...meta, changedAt: Math.max(now(), (meta.exportedAt ?? 0) + 1) });
function saveChange() { S.meta = stamped(S.meta); saveMeta(); }
function saveLogged(ev) { saveEvent(ev); saveChange(); }

// While logging, the message sits in the row above the pitch, never over the
// clock or the score. ms: how long it stays (0 = until the next one).
let bannerTimer = null;
function banner(text, ms = 0) {
  clearTimeout(bannerTimer);
  for (const b of [$('#banner'), $('#liveMsg')]) { b.textContent = text; b.hidden = !text; }
  if (text && ms) bannerTimer = setTimeout(() => banner(''), ms);
}

// Menu pages, and the sidebar item each one belongs to.
const MENU_PAGES = { home: 'home', matches: 'home', season: 'season', players: 'players', player: 'players' };

const onMenu = () => Object.keys(MENU_PAGES).some((id) => !$(`#${id}`).hidden);

function show(id) {
  for (const s of ['setup', 'live', ...Object.keys(MENU_PAGES)]) {
    const el = $(`#${s}`);
    const was = el.hidden;
    el.hidden = s !== id;
    // Menu pages rise in; the live screen just appears (taps there stay instant).
    if (s === id && id !== 'live' && was) replay(el, 'page-in');
  }
  document.body.classList.toggle('live-on', id === 'live');
  // Menu pages sit beside the sidebar; setup and live take the whole screen.
  const menu = id in MENU_PAGES;
  $('#side').hidden = !menu;
  document.body.classList.toggle('with-side', menu);
  for (const b of document.querySelectorAll('[data-nav]')) b.classList.toggle('on', b.dataset.nav === MENU_PAGES[id]);
  placeNavMark();
  requestAnimationFrame(() => { syncAllSegs(); glide(); });
}
// The black marker beside the sidebar item slides rather than jumps.
function placeNavMark() {
  const on = document.querySelector('.side-nav button.on');
  const mark = $('.side-nav .nav-mark');
  if (!mark) return;
  mark.style.opacity = on ? '' : '0';
  if (on) { mark.style.height = `${on.offsetHeight}px`; mark.style.transform = `translateY(${on.offsetTop}px)`; }
}

// ---------- boot / setup / resume ----------
async function boot() {
  // Ask the browser to keep this app's data (Safari can otherwise clear
  // site data that hasn't been used for a while).
  const asked = navigator.storage?.persist?.().catch(() => false);
  // Offline copy. A new version only switches in on the main menu with no match open.
  registerOffline(() => { if (!$('#home').hidden && !$('#pdfView').open && !$('#sheet').open) showHome(); });
  showVersion(asked);
  startStore(() => { if (!S.meta && onMenu() && !$('#sheet').open) { if (S.loaded) refreshMenu(); else loadSaved(); } });
  const slow = setTimeout(() => banner('Opening the saved matches…'), 1500);
  try { await loadSaved(); } catch (err) { console.error(err); show('home'); } // always end up somewhere
  clearTimeout(slow);
  if ($('#banner').textContent.startsWith('Opening')) banner('');
}

// Read everything saved on the iPad, then open the live match or the menu.
async function loadSaved() {
  let matches = [];
  let squad = [];
  let seeds = { items: [] };
  const lists = {};
  try {
    matches = await loadMatches();
    squad = await loadSquad();
    seeds = await loadListRecord('seeds');
    for (const id of ['opposition', 'venue']) lists[id] = await loadListRecord(id);
    S.loaded = true;
  } catch (err) {
    console.error(err);
  }
  setUnread(!S.loaded);
  S.squad = sortSquad(squad);
  if (!S.squad.length) {
    S.squad = mergeSquad([], parseSquadText(PLACEHOLDER_SQUAD), newId);
    if (S.loaded) saveSquad(S.squad);
  }
  const seeded = new Set(seeds.items);
  for (const id of ['opposition', 'venue']) {
    const rec = lists[id] ?? { items: [], preloaded: false };
    let items = rec.items;
    let changed = !rec.preloaded;
    if (!rec.preloaded) {
      for (const name of PRELOADED_LISTS[id]) items = addToList(items, name);
      for (const m of matches) items = addToList(items, m[id]);
    }
    for (const name of LATER_SEEDS[id] ?? []) {
      if (seeded.has(`${id}:${name}`)) continue;
      items = addToList(items, name);
      seeded.add(`${id}:${name}`);
      changed = true;
    }
    if (changed && S.loaded) saveList(id, items);
    S.lists[id] = items;
  }
  if (S.loaded && seeded.size !== seeds.items.length) saveList('seeds', [...seeded]);
  const latest = [...matches].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  for (const p of latest.find((m) => m.lineup?.length)?.lineup ?? []) S.picks[p.playerId] = { role: p.role, number: p.number };
  S.lastColours = latest.find((m) => m.colours)?.colours.us ?? null;
  // If Safari reloaded the page mid-match, go straight back to logging.
  const live = latest.find((m) => m.status === 'live' && now() - (m.createdAt ?? 0) < CONFIG.AUTO_RESUME_MS);
  if (live && await openLive(live.id)) {
    banner('Match reopened where you left off.', 4000);
    return;
  }
  await showHome();
}

// Open a match to log in: in one tab only, and only once all its events have
// been read. Otherwise the menu says why (S.blocked) and nothing can be logged.
async function openLive(id, steal = false) {
  if (!(await takeLive({ steal, lost: lostLive }))) { S.blocked = { id, why: 'tab' }; return false; }
  let match = null;
  try {
    // Read after taking it: another tab may have logged more.
    const meta = (await loadMatches()).find((m) => m.id === id);
    if (meta?.status === 'live') match = { meta, log: await loadEvents(id) };
  } catch (err) {
    console.error(err);
    if (S.kept?.meta.id === id) match = S.kept;
    else S.blocked = { id, why: 'read' };
  }
  if (!match) { releaseLive(); return false; }
  S.meta = match.meta;
  S.log = match.log;
  startLive();
  return true;
}

// Another tab took the match over: stop logging here.
function lostLive() {
  if (!S.meta) return;
  S.blocked = { id: S.meta.id, why: 'tab' };
  closeSheet();
  showHome().then(() => { S.kept = null; });
}

// Which offline copy this iPad is running, so it can be checked before a match.
function showVersion(asked) {
  const foot = $('.side-foot');
  const sw = navigator.serviceWorker;
  const v = `v${CONFIG.APP_VERSION}`;
  let copy = `${v} · ${sw?.controller ? 'checking offline copy…' : 'not installed for offline yet'}`;
  let advice = '';
  const draw = () => { foot.textContent = copy + advice; };
  draw();
  // Not promised to be kept: Safari may clear matches after some weeks unused.
  Promise.resolve(asked).then((kept) => { if (!kept) { advice = '. Safari may clear old data: back up matches.'; draw(); } });
  if (!sw?.controller) return;
  // The short code changes with every update, so it shows the iPad has the latest.
  sw.addEventListener('message', (e) => {
    if (e.data?.version) { copy = `${v} (${e.data.version.replace('v-', '').slice(0, 6)}) · works offline`; draw(); }
  });
  sw.controller.postMessage('VERSION');
}

// The current half has started (clock run or something logged in it).
function halfUnderway() {
  const c = S.meta?.clock;
  return !!c && (c.runningSince != null || c.bankedMs > 0 || activeEvents(S.log).some((e) => e.half === c.half));
}

// Before throw-in (clock never started, nothing logged) the match details
// can still be changed. After that they're locked.
function notStarted() {
  const c = S.meta?.clock;
  return !!c && c.half === 1 && !c.runningSince && !c.bankedMs && !S.log.length;
}

// editing: the current match (only before throw-in), else a new match.
function showSetup(editing = null) {
  S.editingSetup = !!editing;
  $('#setupMenu').hidden = !!editing;
  $('#setupTitle').textContent = editing ? 'Edit match' : 'New match';
  $('#setupSubmit').textContent = editing ? 'Save changes' : 'Start match';
  $('#setupBack').hidden = !editing;
  $('#fOpp').value = editing?.opposition ?? '';
  $('#fVenue').value = editing?.venue ?? '';
  $('#fCam').value = editing?.camera ?? '';
  $('#fNotes').value = editing?.notes ?? '';
  // Half length: this match's, else the last one picked on this iPad.
  requestAnimationFrame(syncAllSegs);
  $('#fHalf').value = String(editing?.halfMin ?? (Number(localStorage.getItem('msp.halfMin')) || CONFIG.HALF_LENGTH_MIN));
  if (editing) $('#fComp').value = editing.competition;
  $('#fDate').value = editing?.date ?? localDate();
  if (editing) {
    S.picks = {};
    for (const p of editing.lineup ?? []) S.picks[p.playerId] = { role: p.role, number: p.number };
  }
  const draft = editing ? null : readDraft();
  if (draft) {
    $('#fOpp').value = draft.opp ?? '';
    $('#fVenue').value = draft.venue ?? '';
    $('#fNotes').value = draft.notes ?? '';
    if (draft.picks) S.picks = draft.picks;
  }
  const isOn = (m) => (editing ? !!editing.tracked?.[m.id] : m.default);
  // Always-on stats are one line of text, not greyed-out boxes (saves height on the iPad).
  const always = CONFIG.STAT_MODULES.filter((m) => m.locked).map((m) => m.label.split(' ')[0].toLowerCase());
  $('#modulesNote').textContent = `Always on: ${always.join(', ')}. Locked at throw-in.`;
  $('#fModules').innerHTML = CONFIG.STAT_MODULES.filter((m) => !m.locked).map((m) => `
    <label class="toggle ${m.available ? '' : 'disabled'}">
      <input type="checkbox" data-module="${m.id}" ${isOn(m) ? 'checked' : ''} ${m.locked || !m.available ? 'disabled' : ''}>
      <span>${m.label}${m.locked ? ' <em>always on</em>' : ''}${m.available ? '' : ' <em>coming later</em>'}</span>
    </label>`).join('');
  // Ticking attack chains ticks turnovers; unticking turnovers unticks chains.
  $('#fModules').onchange = (e) => {
    const id = e.target.dataset?.module;
    if (!id) return;
    for (const m of CONFIG.STAT_MODULES.filter((x) => x.needs)) {
      const box = $(`[data-module="${m.id}"]`); const need = $(`[data-module="${m.needs}"]`);
      if (id === m.id && box.checked) need.checked = true;
      if (id === m.needs && !need.checked) box.checked = false;
    }
  };
  renderTeamPick();
  const [u1, u2] = editing?.colours?.us ?? S.lastColours ?? CONFIG.TEAM_COLOURS;
  const [t1, t2] = editing?.colours?.them ?? CONFIG.OPP_COLOURS;
  Object.entries({ cUs1: u1, cUs2: u2, cThem1: t1, cThem2: t2 }).forEach(([id, v]) => { $(`#${id}`).value = v; });
  $('#setUsName').textContent = CONFIG.TEAM_NAME;
  paintSetupSwatches();
  show('setup');
}

// A half-filled New match page survives a reload or a trip to the menu, until
// the match starts. After a few days it is about some other match, so it goes.
const DRAFT_KEY = 'msp.setupDraft';
const DRAFT_MS = 3 * 24 * 60 * 60 * 1000;
function saveDraft() {
  if ($('#setup').hidden || S.editingSetup) return;
  const draft = { at: now(), opp: $('#fOpp').value, venue: $('#fVenue').value, notes: $('#fNotes').value, picks: S.squad.length ? S.picks : null };
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* private mode */ }
}
function readDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
    return d && now() - d.at < DRAFT_MS ? d : null;
  } catch { return null; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* private mode */ } }
$('#setupForm').addEventListener('input', saveDraft);

// Two-colour swatch: main colour top-left, second colour bottom-right.
function paintSwatch(el, [c1, c2]) {
  el.style.setProperty('--c1', c1);
  el.style.setProperty('--c2', c2);
}
function paintSetupSwatches() {
  paintSwatch($('#swSetUs'), [$('#cUs1').value, $('#cUs2').value]);
  paintSwatch($('#swSetThem'), [$('#cThem1').value, $('#cThem2').value]);
}
for (const id of ['cUs1', 'cUs2', 'cThem1', 'cThem2']) $(`#${id}`).addEventListener('input', paintSetupSwatches);

// ---------- match-day team (setup screen) ----------
// Drag players from the squad bank onto positions (the position sets the
// number), or onto Subs (any number, 16 up by default). Tap a player then
// tap a spot does the same thing without dragging.
function renderTeamPick() {
  banner('');
  S.picks = normalizePicks(S.picks);
  const squad = sortSquad(S.squad);
  const byId = Object.fromEntries(squad.map((p) => [p.id, p]));
  for (const id of Object.keys(S.picks)) if (!byId[id]) delete S.picks[id];
  const starters = Object.entries(S.picks).filter(([, p]) => p.role === 'start');
  const subs = Object.entries(S.picks).filter(([, p]) => p.role === 'sub').sort((a, b) => a[1].number - b[1].number);
  const bank = squad.filter((p) => !S.picks[p.id]);
  const bankTop = $('.tp-bank .tp-list')?.scrollTop ?? 0;
  const short = buttonNames(squad.map((p) => p.name));
  const chip = (id) => `<span class="pchip ${S.tpSel === id ? 'sel' : ''}" data-drag="${esc(id)}">${esc(short.get(byId[id].name))}</span>`;
  const slot = (n) => {
    const who = starters.find(([, p]) => p.number === n);
    return `<div class="tp-slot ${who ? 'full' : ''}" data-drop="slot" data-slot="${n}"><span class="sn">${n}</span>${who ? chip(who[0]) : ''}</div>`;
  };
  $('#teamPick').innerHTML = `
    <div class="tp-field">${FORMATION_ROWS.map((r) => `<div class="tp-row">${r.map(slot).join('')}</div>`).join('')}</div>
    <div class="tp-zone tp-subs" data-drop="sub"><h4>Subs (${subs.length})</h4>
      <div class="tp-list">${subs.map(([id, p]) => `<span class="tp-sub">${chip(id)}<input type="number" inputmode="numeric" min="1" max="99" class="num" data-num="${esc(id)}" value="${p.number ?? ''}" aria-label="Number for ${esc(byId[id].name)}"></span>`).join('') || '<span class="muted small">Drop subs here</span>'}</div></div>
    <div class="tp-zone tp-bank" data-drop="bank"><h4>Team list (${bank.length} not picked)</h4>
      <div class="tp-list">${bank.map((p) => chip(p.id)).join('') || '<span class="muted small">Everyone is picked</span>'}</div></div>`;
  $('.tp-bank .tp-list').scrollTop = bankTop;
  teamCountLine();
  saveDraft();
}

// The line over the team: how many are placed, or two players on one number.
function teamCountLine() {
  const picked = Object.values(S.picks);
  const starters = picked.filter((p) => p.role === 'start').length;
  const clashes = pickClashes(S.picks);
  for (const el of document.querySelectorAll('#teamPick [data-num]')) {
    const n = S.picks[el.dataset.num]?.number;
    el.classList.toggle('clash', clashes.includes(n) || (n != null && !validNumber(n)));
  }
  const line = $('#teamCount');
  line.className = clashes.length ? 'amber' : 'muted';
  line.textContent = clashes.length ? `Two players have number ${clashes.join(' and ')}. Change one.`
    : S.squad.length ? `${starters} of 15 placed, ${picked.length - starters} subs. Drag players onto positions, or tap a player then tap a spot.`
      : 'No team list yet. Add your players with "Edit team list", or skip this and log by shirt number only.';
}

function dropTarget(el) {
  const z = el?.closest?.('[data-drop]');
  if (!z) return null;
  return z.dataset.drop === 'slot' ? { slot: Number(z.dataset.slot) } : { [z.dataset.drop]: true };
}
function place(id, target) {
  if (!id || !target) return;
  S.picks = placePlayer(S.picks, id, target);
  S.tpSel = null;
  renderTeamPick();
}

let tpDrag = null;
$('#teamPick').addEventListener('pointerdown', (e) => {
  if (e.target.closest('input')) return;
  const chip = e.target.closest('[data-drag]');
  tpDrag = { id: chip?.dataset.drag ?? null, chip, x: e.clientX, y: e.clientY, moved: false, ghost: null, over: null, start: e.target };
  // A long team list scrolls: a quick swipe up or down on it moves the list.
  const list = chip?.closest('.tp-bank .tp-list');
  if (list && list.scrollHeight > list.clientHeight + 1) Object.assign(tpDrag, { list, listTop: list.scrollTop, at: e.timeStamp });
});
document.addEventListener('pointermove', (e) => {
  if (!tpDrag?.id) return;
  if (!tpDrag.moved && !tpDrag.scrolling && Math.hypot(e.clientX - tpDrag.x, e.clientY - tpDrag.y) < 8) return;
  if (tpDrag.list && !tpDrag.moved) {
    const dy = e.clientY - tpDrag.y;
    // Held first, or moved sideways: a drag. Swiped out over the top: also a drag, that's where the pitch is.
    if (!tpDrag.scrolling && (e.timeStamp - tpDrag.at > 250 || Math.abs(dy) < Math.abs(e.clientX - tpDrag.x))) tpDrag.list = null;
    else if (e.clientY < tpDrag.list.getBoundingClientRect().top) tpDrag.list = null;
    else { tpDrag.scrolling = true; tpDrag.list.scrollTop = tpDrag.listTop - dy; e.preventDefault(); return; }
  }
  if (!tpDrag.moved) {
    tpDrag.moved = true;
    tpDrag.ghost = tpDrag.chip.cloneNode(true);
    tpDrag.ghost.classList.add('ghost');
    document.body.appendChild(tpDrag.ghost);
    tpDrag.chip.classList.add('dragging');
  }
  e.preventDefault();
  Object.assign(tpDrag.ghost.style, { left: `${e.clientX}px`, top: `${e.clientY}px` });
  const zone = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]') ?? null;
  if (zone !== tpDrag.over) { tpDrag.over?.classList.remove('over'); zone?.classList.add('over'); tpDrag.over = zone; }
}, { passive: false });
function endDrag(e, cancelled) {
  const d = tpDrag;
  tpDrag = null;
  if (!d) return;
  d.ghost?.remove();
  d.over?.classList.remove('over');
  d.chip?.classList.remove('dragging');
  if (cancelled || (d.scrolling && !d.moved)) return;
  if (d.moved) { place(d.id, dropTarget(document.elementFromPoint(e.clientX, e.clientY))); return; }
  // A tap: pick a player, or put the picked player here.
  const target = dropTarget(d.start);
  const inSlot = d.chip?.closest('[data-drop="slot"]');
  if (d.id && d.id === S.tpSel) { S.tpSel = null; renderTeamPick(); }
  else if (d.id && (!S.tpSel || !inSlot)) { S.tpSel = d.id; renderTeamPick(); }
  else if (S.tpSel && target) place(S.tpSel, target);
}
document.addEventListener('pointerup', (e) => endDrag(e, false));
document.addEventListener('pointercancel', (e) => endDrag(e, true));

// A list we couldn't read must not be written over.
function saveSquadNow() {
  if (S.loaded) saveSquad(S.squad); else banner('Storage is not available, so the team list was not saved.');
}
const saveListNow = (id) => { if (S.loaded) saveList(id, S.lists[id]); };

// ---------- searchable pick-lists (opposition, venue) ----------
function rememberInList(id, name) {
  if (!name || isListed(S.lists[id], name)) return;
  S.lists[id] = addToList(S.lists[id], name);
  saveListNow(id);
}

// Tapping the box shows the whole list with no keyboard (readonly). The
// keyboard only comes up after "+ New …" is tapped (typing mode).
// The box itself never brings up the keyboard (it's readonly): tapping it
// shows the whole list. New names are typed in a real text box at the top of
// the list. The person taps that box directly, which is the only way iPad
// Safari reliably opens the keyboard (focusing it from code often doesn't).
const COMBO_NEW = { opposition: 'Type a new team', venue: 'Type a new venue' };
// Typing in the top box also searches the list (2026-12-16).
function comboOpts(input, q = '') {
  const cur = input.value.trim().toLowerCase();
  return searchList(S.lists[input.dataset.list], q).map((x) => `<div class="combo-opt${x.toLowerCase() === cur ? ' on' : ''}" data-pick="${esc(x)}">${esc(x)}</div>`).join('')
    || `<div class="combo-empty muted">${q ? 'Not on the list yet. Tap Add.' : 'Nothing saved yet'}</div>`;
}
function renderCombo(input) {
  const box = input.nextElementSibling;
  const id = input.dataset.list;
  box.innerHTML = `<div class="combo-new"><input type="text" class="combo-new-in" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="${COMBO_NEW[id] || 'Type a new name'}" aria-label="${COMBO_NEW[id] || 'New'}"><button type="button" class="combo-add" data-add-typed>Add</button></div>`
    + `<div class="combo-opts">${comboOpts(input)}</div><div class="combo-edit" data-edit-list>Edit this list…</div>`;
  box.hidden = false;
}
const inCombo = (input) => input.parentElement.contains(document.activeElement);
function closeCombo(input) { input.nextElementSibling.hidden = true; if (document.activeElement && inCombo(input)) document.activeElement.blur(); }
function addTyped(input) {
  const name = input.nextElementSibling.querySelector('.combo-new-in')?.value.trim().replace(/\s+/g, ' ');
  if (!name) return;
  const known = S.lists[input.dataset.list].find((x) => x.toLowerCase() === name.toLowerCase());
  if (!known) rememberInList(input.dataset.list, name);
  input.value = known ?? name;
  saveDraft();
  closeCombo(input);
  replay(input, 'just');
}
for (const input of document.querySelectorAll('[data-list]')) {
  const box = input.nextElementSibling;
  input.readOnly = true;
  input.setAttribute('inputmode', 'none');
  input.addEventListener('focus', () => renderCombo(input));
  // Close when focus leaves the whole combo (box or its new-name field).
  input.parentElement.addEventListener('focusout', () => setTimeout(() => { if (!inCombo(input)) box.hidden = true; }, 150));
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.combo-new-in')) { e.preventDefault(); addTyped(input); } });
  box.addEventListener('input', (e) => { if (e.target.matches('.combo-new-in')) box.querySelector('.combo-opts').innerHTML = comboOpts(input, e.target.value.trim()); });
  // pointerdown + preventDefault keeps focus while picking, except in the
  // new-name field, which must take the tap to open the keyboard.
  box.addEventListener('pointerdown', (e) => { if (!e.target.closest('.combo-new-in')) e.preventDefault(); });
  box.addEventListener('click', (e) => {
    // The combo sits inside a <label>: without this, a tap on a name also
    // "clicks the label", which refocuses the box and opens the list again.
    if (!e.target.closest('.combo-new-in')) e.preventDefault();
    const id = input.dataset.list;
    if (e.target.closest('[data-edit-list]')) { closeCombo(input); openSheet({ kind: 'list', id }); return; }
    if (e.target.closest('[data-add-typed]')) { addTyped(input); return; }
    const opt = e.target.closest('[data-pick]');
    if (!opt || box.dataset.picking) return;
    // The row fills black, then the list closes and the box flashes.
    box.dataset.picking = '1';
    opt.classList.add('picked');
    input.value = opt.dataset.pick;
    saveDraft();
    afterMotion(opt, 160).then(() => { delete box.dataset.picking; closeCombo(input); replay(input, 'just'); });
  });
}

// Setup-screen and squad-list clicks (these work before a match exists).
function handleSetupClick(b) {
  const d = b.dataset;
  if (b.id === 'setupBack') { S.editingSetup = false; startLive(); return true; }
  if (b.id === 'editSquad') openSheet({ kind: 'squad' });
  else if (d.listDel !== undefined && S.sheet?.kind === 'list') {
    const id = S.sheet.id;
    if (S.sheet.armed === d.listDel) {
      S.lists[id] = removeFromList(S.lists[id], d.listDel);
      saveListNow(id);
      S.sheet.armed = null;
    } else S.sheet.armed = d.listDel;
    renderSheet();
  } else if (d.close !== undefined && S.sheet?.kind === 'list') closeSheet();
  else if (d.sqAdd !== undefined) askToAdd($('#sqPaste').value, true);
  else if (d.sqAddYes !== undefined && S.sheet?.adding) {
    S.squad = mergeSquad(S.squad, S.sheet.adding, newId);
    saveSquadNow();
    if (S.sheet.typed) S.sheet.text = '';
    S.sheet.adding = null;
    redrawSheet();
  } else if (d.sqAddNo !== undefined && S.sheet) { S.sheet.adding = null; redrawSheet(); }
  else if (d.sqDel && S.sheet) {
    // Two taps, like the other lists.
    if (S.sheet.armed === d.sqDel) {
      S.squad = S.squad.filter((p) => p.id !== d.sqDel);
      delete S.picks[d.sqDel];
      saveSquadNow();
      S.sheet.armed = null;
    } else S.sheet.armed = d.sqDel;
    redrawSheet();
  } else if (d.sqExport !== undefined) download('team_list.csv', squadToCsv(S.squad), 'text/csv');
  else if (d.close !== undefined && S.sheet?.kind === 'squad') { closeSheet(); renderTeamPick(); if ($('#setup').hidden) refreshMenu(); }
  else return false;
  return true;
}

// Players read from the box or a file: say how many before saving them.
function askToAdd(text, typed) {
  if (S.sheet?.kind !== 'squad') return;
  const adding = parseSquadText(text);
  S.sheet.adding = adding.length ? adding : null;
  S.sheet.typed = typed;
  S.sheet.msg = adding.length ? '' : typed && !text.trim() ? 'Type or paste at least one name first.' : 'No names found in that.';
  redrawSheet();
}

// Redraw the open sheet without its lists jumping back to the top.
function redrawSheet() {
  const lists = '.sq-list, .ev-list, .list-edit';
  const tops = [...$('#sheet').querySelectorAll(lists)].map((el) => el.scrollTop);
  const own = $('#sheet').scrollTop;
  renderSheet();
  $('#sheet').querySelectorAll(lists).forEach((el, i) => { el.scrollTop = tops[i] ?? 0; });
  $('#sheet').scrollTop = own;
}

function handleSetupChange(t) {
  if (t.dataset.num) {
    const v = t.value === '' ? null : Number(t.value);
    S.picks[t.dataset.num] = { ...(S.picks[t.dataset.num] ?? { role: 'sub' }), number: v };
    saveDraft();
    teamCountLine();
  } else if (t.dataset.sq) {
    const { sq, field } = t.dataset;
    const was = S.squad.find((p) => p.id === sq);
    const v = field === 'number' ? (t.value === '' && !t.validity?.badInput ? null : Number(t.value || NaN)) : t.value.trim().replace(/\s+/g, ' ');
    const problem = field === 'number' ? (v != null && !validNumber(v) ? 'Numbers go from 1 to 99.' : '') : v ? '' : 'A name can\'t be blank. Use Remove to take a player off the list.';
    $('#sqMsg').textContent = problem;
    if (problem) { t.value = was?.[field] ?? ''; return true; }
    S.squad = S.squad.map((p) => (p.id === sq ? { ...p, [field]: v } : p));
    saveSquadNow();
  } else if (t.id === 'sqFile' && t.files?.[0]) {
    const file = t.files[0];
    t.value = '';
    file.arrayBuffer().then((buf) => askToAdd(decodeListFile(buf), false)).catch(() => { $('#sqMsg').textContent = 'That file could not be read.'; });
  } else return false;
  return true;
}

$('#setupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const tracked = Object.fromEntries(CONFIG.STAT_MODULES.map((m) => {
    const box = $(`[data-module="${m.id}"]`);
    return [m.id, m.available && (m.locked || !!box?.checked)];
  }));
  // A module that needs another (attack chains need turnovers) is off without it.
  for (const m of CONFIG.STAT_MODULES) if (m.needs && !tracked[m.needs]) tracked[m.id] = false;
  const lineup = buildLineup(S.squad, S.picks);
  const problems = lineupProblems(lineup);
  if (problems.length) { banner(`Fix the team first: ${problems.join('. ')}`); return; }
  if (!$('#fOpp').value.trim()) { banner('Pick the opposition first.'); $('#fOpp').focus(); return; }
  // A part-filled team is usually a slip. None at all is fine (shirt numbers only).
  const placed = lineup.filter((p) => p.role === 'start').length;
  const teamKey = JSON.stringify(S.picks);
  if (placed > 0 && placed < 15 && S.startAnyway !== teamKey) {
    S.startAnyway = teamKey;
    banner(`Only ${placed} of 15 placed. Tap ${$('#setupSubmit').textContent} again to go on.`);
    return;
  }
  S.startAnyway = null;
  banner('');
  const details = {
    lineup,
    colours: { us: [$('#cUs1').value, $('#cUs2').value], them: [$('#cThem1').value, $('#cThem2').value] },
    opposition: $('#fOpp').value.trim(),
    date: $('#fDate').value,
    venue: $('#fVenue').value.trim(),
    competition: $('#fComp').value,
    camera: $('#fCam').value,
    notes: $('#fNotes').value.trim(),
    halfMin: Number($('#fHalf').value) || CONFIG.HALF_LENGTH_MIN,
    tracked,
  };
  try { localStorage.setItem('msp.halfMin', String(details.halfMin)); } catch { /* private mode */ }
  rememberInList('opposition', details.opposition);
  rememberInList('venue', details.venue);
  if (S.editingSetup && S.meta && notStarted()) {
    S.meta = { ...S.meta, ...details };
    S.editingSetup = false;
    saveChange();
    startLive();
    return;
  }
  S.editingSetup = false;
  if (S.starting) return; // a second tap while the first is still at it
  S.starting = true;
  if (!(await takeLive({ lost: lostLive }))) {
    S.starting = false;
    banner('A match is open in another tab. Close that tab first.');
    return;
  }
  // Starting a new match ends any match still in progress (it stays saved).
  // Storage trouble must not hold up a throw-in: what can't be saved now waits in the queue.
  const open = (isDown() ? waitingMatches() : await savedMatches()).filter((m) => m.status === 'live');
  for (const m of open) saveMatch({ ...m, status: 'closed' });
  S.starting = false;
  clearDraft();
  S.meta = {
    id: newId(),
    lineup,
    colours: { us: [$('#cUs1').value, $('#cUs2').value], them: [$('#cThem1').value, $('#cThem2').value] },
    createdAt: now(),
    status: 'live',
    opposition: $('#fOpp').value.trim(),
    date: $('#fDate').value,
    venue: $('#fVenue').value.trim(),
    competition: $('#fComp').value,
    camera: $('#fCam').value,
    notes: details.notes,
    halfMin: details.halfMin,
    tracked,
    dir: 'right',
    clock: Clock.newClock(),
    exportedAt: null,
  };
  S.log = [];
  saveChange();
  startLive();
});

// ---------- saved matches: import (restore after an iPad reset) ----------
async function showSavedCount(note = '') {
  const all = await loadMatches().catch(() => null);
  if (!all) { $('#savedCount').textContent = note; return; }
  const n = all.filter((m) => m.status !== 'live').length;
  $('#savedCount').textContent = `${note}${note ? ' ' : ''}Saved on this device: ${n} match${n === 1 ? '' : 'es'}.`;
}

// One competition choice, shared by Season overview and Players.
for (const pick of document.querySelectorAll('[data-comp-pick]')) {
  pick.addEventListener('change', () => { setComp(pick.value); if (pick.id === 'seasonComp') showSeason(); else showPlayers(); });
}
// Drop-downs with a few short choices become button rows (camera keeps its list: too long).
enablePressedLook();
segFor($('#fComp'), { Championship: 'Champ.' });
segFor($('#fHalf'), { 20: '20', 25: '25', 30: '30', 35: '35 min' });
segFor($('#seasonComp'), { '': 'All', Championship: 'Champ.' });
segFor($('#playersComp'), { '': 'All', Championship: 'Champ.' });
// Delete a past match by holding the button (a slip of the finger can't do it).
holdToConfirm($('#sheet'), '[data-hold-delete]', 1000, () => {
  if (S.sheet?.kind !== 'past' || !S.past) return;
  deleteMatch(S.past.meta.id).then(() => { closeSheet(); refreshMenu(); }).catch((err) => banner(`Could not delete: ${err.message}`));
});
$('#importFiles').addEventListener('change', async (e) => {
  const picked = [...e.target.files];
  e.target.value = '';
  if (!picked.length) return;
  const files = [];
  const problems = [];
  for (const f of picked) {
    try {
      if (/\.zip$/i.test(f.name) || f.type.includes('zip')) files.push(...await unzipFiles(new Uint8Array(await f.arrayBuffer())));
      else files.push({ name: f.name, text: await f.text() });
    } catch (err) { problems.push(`${f.name}: ${err.message}`); }
  }
  const found = matchesFromFiles(files);
  problems.push(...found.problems);
  let have;
  try { have = new Map((await loadMatches()).map((m) => [m.id, m])); } catch (err) { banner(`Nothing was imported: ${err.message}`); return; }
  let added = 0;
  let skipped = 0;
  const fuller = []; // files that hold more than the copy already here
  for (const { meta, events } of found.matches) {
    try {
      const stored = have.get(meta.id);
      if (stored) {
        const here = (await loadEvents(meta.id)).length;
        if (here < events.length && stored.status !== 'live') fuller.push({ meta, events, here }); else skipped += 1;
        continue;
      }
      await putMatch(meta, events);
      have.set(meta.id, meta);
      added += 1;
    } catch (err) { problems.push(`v ${meta.opposition}: ${err.message}`); }
  }
  const parts = [`Imported ${added} match${added === 1 ? '' : 'es'}.`];
  if (skipped) parts.push(`${skipped} already here.`);
  if (added) await showHome();
  showSavedCount(parts.join(' '));
  banner(problems.length ? `Not imported: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? ` and ${problems.length - 3} more` : ''}` : '');
  if (fuller.length) openSheet({ kind: 'replace', list: fuller });
});

// Never replaced without a tap: the copy here may have fixes the file hasn't.
function replaceHtml(list) {
  return `<h2>The file has more events</h2>
    <p class="muted">${list.length === 1 ? 'This match is' : 'These matches are'} already on the iPad, but with fewer events than in the file. Replacing swaps the whole match for the one in the file, so any fixes made here since are lost.</p>
    <div class="list-edit">${list.map((x, i) => `<div class="le-row"><span><b>v ${esc(x.meta.opposition || '?')}</b> ${esc(niceDate(x.meta.date))} · ${x.here} here, ${x.events.length} in the file</span>${x.done ? '<span class="muted">Replaced</span>' : `<button class="small" data-replace="${i}">Replace</button>`}</div>`).join('')}</div>
    <div class="row end"><button class="primary" data-close>${list.some((x) => x.done) ? 'Done' : 'Keep what is here'}</button></div>`;
}
async function replaceFromFile(i) {
  const list = S.sheet.list;
  const x = list[i];
  try { await putMatch(x.meta, x.events); x.done = true; } catch (err) { banner(`Not replaced: ${err.message}`); }
  if (S.sheet?.list === list) renderSheet();
}

// ---------- main menu: home, previous matches, season, players ----------
async function savedMatches() {
  const all = await loadMatches().catch(() => (S.kept ? [S.kept.meta, ...waitingMatches().filter((m) => m.id !== S.kept.meta.id)] : waitingMatches()));
  return all.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

async function showHome() {
  if (S.fixing) return; // an app update landing while a past match is being fixed
  saveNotes();
  if (S.meta) S.kept = { meta: S.meta, log: S.log };
  S.meta = null; S.log = []; S.past = null;
  releaseLive();
  banner('');
  if (!S.loaded && !isDown()) { await loadSaved(); return; } // storage is back since the start
  const all = await savedMatches();
  const live = all.find((m) => m.status === 'live');
  const done = all.filter((m) => m.status !== 'live');
  // Never switch version while a match is open (spec). Reloads the page.
  if (applyUpdateIfSafe(!!live || !allSaved())) return;
  $('#resumeBar').hidden = !live;
  if (live) {
    let why = S.blocked?.id === live.id ? S.blocked.why : null;
    let n = 0;
    try { n = activeEvents(await loadEvents(live.id)).length; } catch { if (S.kept?.meta.id === live.id) n = activeEvents(S.kept.log).length; else why ??= 'read'; }
    $('#resumeBar b').textContent = { tab: 'This match is open in another tab', read: 'Could not read the match' }[why] ?? 'Match in progress';
    $('#resumeText').textContent = `v ${live.opposition || 'Opposition'} · ${niceDate(live.date)} · ${why === 'read' ? 'nothing can be logged until it opens' : `${n} event${n === 1 ? '' : 's'} logged`}`;
    $('#resumeYes').textContent = { tab: 'Use this tab', read: 'Try again' }[why] ?? 'Resume';
    $('#resumeYes').onclick = async () => { if (!(await openLive(live.id, why === 'tab'))) showHome(); };
  }
  S.blocked = null; // said once; the next look at the menu checks afresh
  $('#navSquad').textContent = S.squad.length || '';
  $('#newHint').hidden = !live;
  $('#brandSub').textContent = done.length ? `Last match: v ${done[0].opposition || '?'}` : 'Gaelic football';
  const [c1, c2] = S.lastColours ?? CONFIG.TEAM_COLOURS;
  $('#swHome').style.background = `linear-gradient(135deg, ${c1} 50%, ${c2} 50%)`;
  const rows = await matchRows(done);
  const { years, year } = seasonPick(done);
  const season = rows.filter((x) => x.r && seasonYear(x.m) === year);
  $('#homeLast').innerHTML = homeLastHtml(rows, niceDate, season, years, year);
  $('#notBacked').textContent = backupText(done);
  $('#notBacked').hidden = !backupText(done);
  // The match in progress comes first: no season table while there is one.
  showLayoutName();
  $('#homeTrend').innerHTML = live ? '' : homeTrendHtml(lastAndEarlier(season.map((x) => ({ meta: x.m, log: x.log }))));
  $('#homeMatches').innerHTML = isDown() && !rows.length ? '<h3>Previous matches</h3><p class="empty muted">Saved matches can\'t be read right now.</p>' : homeMatchesHtml(rows, niceDate);
  if ($('#home').hidden) replay($('#homeMatches'), 'rise'); // rows ease in when the page opens
  await showSavedCount();
  if (S.meta) return; // a match was opened meanwhile
  show('home');
}

async function startNewFromHome() {
  // The match in progress is only closed once the new one actually starts
  // (setup submit), so backing out of setup leaves it resumable.
  showSetup();
  show('setup');
}

// r is null for a match that can't be read (or holds something unknown): one
// bad match must not take the page down with it.
const matchRows = (done) => Promise.all(done.map(async (m) => {
  try { const log = await loadEvents(m.id); return { m, log, r: matchResult(m, log) }; } catch (err) { console.warn(m.id, err); return { m, log: [], r: null }; }
}));

// The season on show: the one picked, else the newest there is.
function seasonPick(done) {
  const years = seasonYears(done);
  return { years, year: years.includes(S.year) ? S.year : years[0] ?? '' };
}

// Redraw whichever menu page is open (after a match or the team list changed).
function refreshMenu() {
  const open = Object.keys(MENU_PAGES).find((id) => !$(`#${id}`).hidden);
  return ({ matches: showMatches, season: showSeason, players: showPlayers, player: showPlayer })[open]?.() ?? showHome();
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function niceDate(iso, withYear = false) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? (iso || '') : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}${withYear ? ` ${d.getFullYear()}` : ''}`;
}

async function showMatches() {
  const rows = await matchRows((await savedMatches()).filter((m) => m.status !== 'live'));
  if (!rows.length) { showHome(); return; } // the last one was just deleted
  $('#matchesSub').textContent = `${rows.length} match${rows.length === 1 ? '' : 'es'} · ${recordText(rows)}`;
  // Group by month, newest first (the list is already sorted).
  const groups = [];
  for (const row of rows) {
    const d = new Date(`${row.m.date}T12:00:00`);
    const key = Number.isNaN(d.getTime()) ? 'No date' : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    if (groups.at(-1)?.key !== key) groups.push({ key, rows: [] });
    groups.at(-1).rows.push(row);
  }
  let i = 0;
  $('#matchList').innerHTML = groups.map((g) => `<h3 class="month">${esc(g.key)}</h3><div class="group">${g.rows.map((row) => matchRow(row, niceDate(row.m.date), i++)).join('')}</div>`).join('');
  if ($('#matches').hidden) replay($('#matchList'), 'rise');
  show('matches');
}

async function openPast(id) {
  const all = await savedMatches();
  const meta = all.find((m) => m.id === id);
  if (!meta) return;
  const log = await loadEvents(id).catch(() => null);
  S.past = { meta, log: log ?? [], unread: !log, otherLive: all.some((m) => m.status === 'live') };
  openSheet({ kind: 'past' });
}

// Match notes (JJ, 2026-12-15): typed at setup, added to any time after.
// On sheets it is a fold-out line (keeps Export from scrolling); the summary shows the start.
const notesBoxHtml = (notes) => {
  const preview = (notes ?? '').trim();
  const sum = preview ? `Match notes: <span class="muted">${esc(preview.length > 28 ? `${preview.slice(0, 28)}…` : preview)}</span>` : 'Match notes';
  return `<details class="notes-fold" ${S.notesOpen ? 'open' : ''}><summary>${sum}</summary><label class="notes"><textarea id="matchNotes" rows="2" maxlength="1000" aria-label="Match notes" placeholder="Weather, pitch, who's missing, anything odd">${esc(notes ?? '')}</textarea></label></details>`;
};

function pastSheetHtml() {
  if (!S.past.unread) try { return pastHtml(); } catch (err) { console.warn(err); }
  const { meta, unread } = S.past;
  return `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>v ${esc(meta.opposition || '?')}</h2></div>
    <p class="muted">${esc(niceDate(meta.date, true))}</p>
    ${unread ? `<p class="warn">Could not read the match.</p><div class="row end"><button data-close>Close</button><button class="primary" data-past="${esc(meta.id)}">Try again</button></div>`
    : `<p class="warn">This match can't be read: it holds something this version doesn't know. It is left out of the season numbers. Delete it here, then import it again from its .zip.</p>
    <div class="row end"><button class="danger hold-btn" data-hold-delete>Hold to delete match</button><button data-close>Close</button></div>`}`;
}

function pastHtml() {
  const { meta, log } = S.past;
  const sum = matchSummary(log, meta.tracked);
  const r = matchResult(meta, log);
  const pick = (kind, title, sub) => `<button class="${S.exportFile?.kind === kind ? 'on' : ''}" data-pick-file="${kind}"><b>${title}</b><small>${sub}</small></button>`;
  const cell = (r2) => `${frac(r2)} <small>${pct(r2)}</small>`;
  const lost = isBackedUp(meta) ? 'Your saved .zip copy is not touched.' : meta.exportedAt ? '<b>It changed after it was last saved to a file, so those changes cannot be brought back.</b>' : '<b>It was never saved to a file, so it cannot be brought back.</b>';
  return `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>v ${esc(meta.opposition || '?')} <span class="res ${r.result}">${r.result}</span></h2></div>
    <p class="muted">${esc(niceDate(meta.date, true))} · ${esc(meta.competition || '')}${meta.venue ? ` · ${esc(meta.venue)}` : ''}${meta.imported ? ' · imported' : ''}</p>
    <table class="stats-table past-line"><tr><th>${US}</th><th>${esc(meta.opposition || 'Them')}</th><th>Scores / attacks</th>${sum.kickoutsOurs ? '<th>Our kickouts kept</th>' : ''}</tr>
      <tr><td>${formatScore(r.us)}</td><td>${formatScore(r.them)}</td><td>${cell(sum.attacks.conversion)}</td>${sum.kickoutsOurs ? `<td>${cell(sum.kickoutsOurs.kept)}</td>` : ''}</tr></table>
    <div class="row past-fix"><button data-fix-events>Fix events</button><button data-edit-details>Edit match details</button><button data-reopen ${S.past.otherLive ? 'disabled' : ''}>Reopen match</button>${S.past.otherLive ? '<small class="muted">Another match is in progress. End it before reopening this one.</small>' : ''}</div>
    ${notesBoxHtml(meta.notes)}
    <h3>Save a file${isBackedUp(meta) ? '' : ' <small class="amber">Not backed up: save the full match data</small>'}</h3>
    <div class="export-list four">${pick('half', 'Half-time report', 'PDF, 1st half')}${pick('full', 'Full-time report', 'PDF, whole match')}${pick('phone', 'Phone version', 'PDF, tall pages for a phone')}${pick('zip', 'Full match data', '.zip for the laptop and backup')}</div>
    ${saveBoxHtml()}
    <div class="row end"><button class="danger hold-btn" data-hold-delete>Hold to delete match</button><button data-close>Close</button></div>
    <p class="muted small">Hold Delete for a second. Removes this match and all its events from the iPad. ${lost}</p>`;
}

// ---------- fixing a finished match ----------
// The events and edit sheets work on S.meta / S.log, so the finished match is
// lent to them while S.fixing is on. It keeps its status, the live screen never
// opens, and render() goes to fixRender() instead.
function startFix() {
  saveNotes();
  S.fixing = true;
  S.meta = S.past.meta; S.log = S.past.log;
  S.recent = []; S.undone = null; S.howFor = null;
  openSheet({ kind: 'events' });
}
function endFix() {
  S.fixing = false;
  S.meta = null; S.log = [];
}
// Something may have changed: keep the past match in step (saveLogged stamps it).
function fixRender() {
  if (S.log !== S.past.log) {
    S.past = { ...S.past, meta: S.meta, log: S.log };
  }
  if (S.sheet && $('#sheet').open) renderSheet();
}
// Fixing: "Done", "Delete" and "Move spot" stay inside the sheet. True = handled.
function handleFixClick(d) {
  const kind = S.sheet?.kind;
  const id = S.sheet?.id;
  const toEvents = () => { openSheet({ kind: 'events' }); $('#sheet .ev-list').scrollTop = S.fixTop ?? 0; };
  if (d.edit) { S.fixTop = $('#sheet .ev-list')?.scrollTop ?? 0; return false; }
  if (d.move !== undefined && kind === 'edit') openSheet({ kind: 'spot', id });
  else if (d.delete !== undefined && kind === 'edit') { removeEvent(id); toEvents(); }
  else if (d.close === undefined) return false;
  else if (kind === 'spot') openSheet({ kind: 'edit', id });
  else if (kind === 'edit') toEvents();
  else { endFix(); openSheet({ kind: 'past' }); }
  return true;
}
// "Move spot" with no live pitch: one in the sheet.
function drawSpotPitch(ev) {
  createPitch($('#spotPitch'), { onTap: (p) => { if (S.sheet?.kind !== 'spot') return; patchEvent(ev.id, { x: p.x, y: p.y }); openSheet({ kind: 'edit', id: ev.id }); } })
    .render({ dir: 'right', mode: ev.type === 'kickout' ? 'kickout' : 'attack', shots: [], kickouts: [], koTeam: ev.team, koZones: {}, pending: ev.x == null ? null : ev });
}

function detailsSheetHtml() {
  const m = S.past.meta;
  const list = (id) => `<datalist id="dl-${id}">${S.lists[id].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
  return `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>Edit match details</h2></div>
    <p class="amber" id="detMsg"></p>
    <div class="grid2">
      <label>Opposition<input id="detOpp" value="${esc(m.opposition)}" list="dl-opposition" autocomplete="off" autocapitalize="words"></label>
      <label>Date<input id="detDate" type="date" value="${esc(m.date)}"></label>
      <label>Venue<input id="detVenue" value="${esc(m.venue)}" list="dl-venue" autocomplete="off" autocapitalize="words"></label>
      <div class="det-comp">Competition<div class="seg sel" data-glide-key="det-comp">${['League', 'Championship', 'Challenge'].map((c) => `<button type="button" class="${c === m.competition ? 'on' : ''}" data-det-comp="${c}">${c}</button>`).join('')}</div></div>
    </div>${list('opposition')}${list('venue')}
    <div class="row end"><button data-close>Cancel</button><button class="primary" data-save-details>Save changes</button></div>`;
}
function saveDetails() {
  const r = editDetails(S.past.meta, { opposition: $('#detOpp').value, date: $('#detDate').value, venue: $('#detVenue').value, competition: $('#sheet [data-det-comp].on')?.dataset.detComp }, now());
  if (r.problem) { $('#detMsg').textContent = r.problem; return; }
  S.past = { ...S.past, meta: r.meta };
  saveMatch(r.meta);
  rememberInList('opposition', r.meta.opposition);
  rememberInList('venue', r.meta.venue);
  openSheet({ kind: 'past' });
}

async function reopenPast(b) {
  if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Tap again to reopen'; return; }
  const past = S.past;
  // Checked again now: only one match can be in progress.
  if ((await savedMatches()).some((m) => m.status === 'live')) { S.past.otherLive = true; renderSheet(); return; }
  saveNotes();
  saveMatch(stamped(reopenMatch(S.past.meta, past.log, now())));
  S.past = null;
  closeSheet();
  if (!(await openLive(past.meta.id))) { await showHome(); return; }
  banner('Match reopened with the clock stopped. End it again when you are done.', 5000);
}

// Buttons on the past-match sheets. True = handled.
function handlePastClick(b, d) {
  if (!S.past) return false;
  if (S.sheet?.kind === 'past-details') {
    if (d.close !== undefined) openSheet({ kind: 'past' });
    else if (d.saveDetails !== undefined) saveDetails();
    else if (d.detComp) { for (const x of $('#sheet').querySelectorAll('[data-det-comp]')) x.classList.toggle('on', x === b); glide($('#sheet')); }
    else return false;
    return true;
  }
  if (S.sheet?.kind !== 'past') return false;
  if (d.fixEvents !== undefined) startFix();
  else if (d.editDetails !== undefined) openSheet({ kind: 'past-details' });
  else if (d.reopen !== undefined) reopenPast(b);
  else return false;
  return true;
}

function setComp(comp) {
  S.comp = comp;
  for (const pick of document.querySelectorAll('[data-comp-pick]')) pick.value = comp;
}

// Saved matches in the picked competition, with every player's numbers.
async function loadSeason() {
  const all = (await savedMatches()).filter((m) => m.status !== 'live');
  const { years, year } = seasonPick(all);
  for (const el of document.querySelectorAll('[data-years]')) el.innerHTML = yearSeg(years, year);
  const done = all.filter((m) => seasonYear(m) === year && (!S.comp || m.competition === S.comp));
  const read = await Promise.all(done.map(async (meta) => ({ meta, log: await loadEvents(meta.id).catch(() => null) })));
  const add = (list) => {
    const { matches, players } = linkPlayers(list, S.squad);
    const profiles = players.map((p) => playerProfile(p, matches));
    return { matches, players: profiles, summary: seasonSummary(matches, new Map(profiles.map((p) => [p.id, p.name]))) };
  };
  let raw = read.filter((x) => x.log);
  let out;
  // One match that can't be added up is left out, not the whole season.
  try { out = add(raw); } catch (err) {
    console.warn(err);
    raw = raw.filter((x) => { try { add([x]); return true; } catch { return false; } });
    out = add(raw);
  }
  const left = done.length - raw.length;
  return { ...out, year: years.length > 1 ? year : '', note: left ? `<p class="warn small">${left} match${left === 1 ? '' : 'es'} can't be read and ${left === 1 ? 'is' : 'are'} not counted.</p>` : '' };
}

const noDay = (iso) => niceDate(iso).replace(/^\w+ /, ''); // "7 Aug"

async function showSeason() {
  const { matches, players, summary, note } = await loadSeason();
  const names = new Map(players.map((p) => [p.id, p.name]));
  const view = S.seasonView;
  $('#seasonTabs').innerHTML = seasonTabs(view);
  const shooting = view === 'shooting' && matches.length ? seasonShooting(matches, S.seasonShots) : null;
  $('#seasonBody').innerHTML = note + (!matches.length ? NO_MATCHES
    : shooting ? shootingHtml(shooting, S.seasonShots, players)
      : view === 'kickouts' ? kickoutsHtml(seasonKickouts(matches, 'ours'), seasonKickouts(matches, 'theirs'), kickoutsByMatch(matches), noDay)
        : view === 'turnovers' ? turnoversHtml(seasonTurnovers(matches, names), players)
          : overviewHtml(summary, lastAndEarlier(matches), players));
  if (shooting) createPitch($('#seasonPitch'), { onTap: () => {}, half: true }).render({ dir: 'right', mode: 'attack', shots: shooting.shots });
  show('season');
}

async function showPlayers() {
  const { players, note } = await loadSeason();
  $('#playersBody').innerHTML = note + playersHtml(players, S.playerGroup, S.playerSort, S.minShots);
  show('players');
}

// Open one player. from: the page Back returns to.
function openPlayer(id) {
  S.player = { id, view: null, from: $('#season').hidden ? 'players' : 'season' };
  scrollTo(0, 0);
  showPlayer();
}

let playerPitch = null;
async function showPlayer() {
  const open = S.player;
  const { players, year } = await loadSeason();
  const p = players.find((x) => x.id === open?.id);
  if (!p) { showPlayers(); return; }
  if (S.player !== open) return; // another player was opened meanwhile
  open.view ??= isKeeper(p) ? 'kickouts' : 'all';
  $('#backToPlayers').textContent = open.from === 'season' ? '‹ Season' : '‹ Players';
  $('#playerName').textContent = p.name;
  $('#playerTags').innerHTML = p.listed ? tagButtons(p.id, p.tags) : `<button data-list-player="${esc(p.id)}">Add to team list</button>`;
  $('#playerBody').innerHTML = `${S.comp || year ? `<p class="muted small only">${esc([year, S.comp].filter(Boolean).join(', '))} only</p>` : ''}${profileHtml(p, open.view, noDay)}`;
  const box = $('#playerPitch');
  if (box) {
    playerPitch = createPitch(box, { onTap: () => {}, half: true });
    playerPitch.render({ dir: 'right', mode: 'attack', shots: p.shots.filter((s) => open.view === 'all' || s.fromFree === (open.view === 'free')) });
  }
  show('player');
}

// Position tags (GK, DEF, MID, FOR): saved on the team list at once.
function toggleTag(b) {
  const { tag, tagPlayer } = b.dataset;
  S.squad = S.squad.map((p) => (p.id === tagPlayer ? { ...p, position: togglePositionTag(p.position, tag) } : p));
  saveSquadNow();
  const on = positionTags(S.squad.find((p) => p.id === tagPlayer)?.position).includes(tag);
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
}

// A player from an imported match who isn't on this iPad's team list.
async function addPlayerToList(id) {
  const p = (await loadSeason()).players.find((x) => x.id === id);
  if (!p || S.squad.some((x) => x.id === id)) return;
  S.squad = sortSquad([...S.squad, { id: p.id, name: p.name, number: null, position: p.tags.join(' ') }]);
  saveSquadNow();
  showPlayer();
}

// Menu-level clicks (work with no match open).
const showLayoutName = () => { $('#navLayout').textContent = LAYOUTS[getLayout()].label; };

function handleHomeClick(b) {
  const d = b.dataset;
  if (handlePastClick(b, d)) return true;
  if (S.sheet?.kind === 'layout' && d.close !== undefined) { closeSheet(); return true; }
  if (d.openLayout !== undefined) { openSheet({ kind: 'layout' }); return true; }
  // Another version of the match screen, from Home or from the help sheet in a match.
  if (d.layout) {
    setLayout(d.layout);
    showLayoutName();
    renderSheet();
    if (S.meta && !S.fixing) { S.mode = 'attack'; S.pending = blankPending(); S.autoTab = null; S.asking = null; S.finger = null; S.subMode = null; render(); }
    return true;
  }
  if (b.id === 'goNew') startNewFromHome();
  else if (b.id === 'goHome') showHome();
  else if (b.id === 'goMatches') { scrollTo(0, 0); showMatches(); }
  else if (b.id === 'goPlayers') showPlayers();
  else if (b.id === 'backToPlayers') { if (S.player?.from === 'season') showSeason(); else showPlayers(); }
  else if (d.tag) toggleTag(b);
  else if (d.listPlayer) addPlayerToList(d.listPlayer);
  else if (d.profile) openPlayer(d.profile);
  else if (d.playerGroup) { S.playerGroup = d.playerGroup; S.playerSort = null; showPlayers(); }
  else if (d.sort) { S.playerSort = { key: d.sort, back: S.playerSort?.key === d.sort && !S.playerSort.back }; showPlayers(); }
  else if (d.minShots) { S.minShots = Number(d.minShots); showPlayers(); }
  else if (d.year) { S.year = d.year; refreshMenu(); }
  else if (d.seasonView) { S.seasonView = d.seasonView; scrollTo(0, 0); showSeason(); }
  else if (d.seasonShots) { S.seasonShots = d.seasonShots; showSeason(); }
  else if (d.playerMap) { S.player.view = d.playerMap; showPlayer(); }
  else if (b.id === 'goSquad') openSheet({ kind: 'squad' });
  else if (b.id === 'goSeason') showSeason();
  else if (d.home !== undefined) showHome();
  else if (d.past) openPast(d.past);
  else if (d.openFile !== undefined) { if (S.exportFile?.data) openPdf($('#pdfView'), S.exportFile); }
  else if (d.closePdf !== undefined) $('#pdfView').close();
  else if (S.sheet?.kind === 'replace' && d.replace) replaceFromFile(Number(d.replace));
  else if (S.sheet?.kind === 'replace' && d.close !== undefined) { closeSheet(); refreshMenu(); }
  else if (S.sheet?.kind === 'past' && d.pickFile) prepareFile(d.pickFile);
  else if (S.sheet?.kind === 'past' && d.saveFile !== undefined) saveFile();
  else if (S.sheet?.kind === 'past' && d.close !== undefined) { closeSheet(); refreshMenu(); }
  else return false;
  return true;
}

// ---------- logging ----------
// Shirt number -> "#14 Murphy" (or "#14" when there's no team list)
function playerText(n) {
  const p = lineupEntry(S.meta?.lineup, n);
  return p ? `#${n} ${shortName(p.name)}` : `#${n}`;
}
const playerIdFor = (n) => lineupEntry(S.meta?.lineup, n)?.playerId ?? null;

function logEvent(fields, at = null) {
  const t = now();
  if (fields.player != null && fields.team !== 'theirs') fields = { ...fields, playerId: playerIdFor(fields.player) };
  const ev = createEvent(fields, {
    id: newId(), matchId: S.meta.id, seq: nextSeq(S.log), half: S.meta.clock.half,
    timeMs: at ?? Clock.elapsedMs(S.meta.clock, t), now: t,
  });
  S.log = appendEvent(S.log, ev);
  S.lastActivity = t;
  S.undone = null;
  S.needSpot = noSpot(ev) ? { id: ev.id, at: t } : null;
  // "Next up": open the tab the next event needs. Undo goes back to this one.
  const tab = getLayout() === 'next' ? nextTab(ev, S.meta.tracked) : null;
  S.autoTab = tab && tab !== S.mode ? { id: ev.id, from: S.mode } : null;
  if (S.autoTab) S.mode = tab;
  if (['attack', 'opp_shot', 'kickout', 'turnover'].includes(ev.type)) closeFinger(); // a card or sub leaves it open
  saveLogged(ev);
  S.recent = [...S.recent, { id: ev.id, at: t }].slice(-CONFIG.RECENT_MAX);
  setTimeout(renderRecent, CONFIG.UNDO_WINDOW_MS + 50);
  if (S.needSpot) setTimeout(() => { renderStrip(); if (S.asking && !$('.panel').matches(':active')) render(); }, CONFIG.SPOT_WINDOW_MS + 50);
  render();
  return ev;
}

// Logged with the clock stopped: every event gets the same time, so say so.
function clockReminder() {
  banner('Clock stopped. Nothing was logged. Tap Start first.', 4000);
  $('#clockToggle').classList.add('nudge');
}

function patchEvent(id, patch) {
  S.log = updateEvent(S.log, id, patch, now());
  saveLogged(byId(id));
  render();
}

function removeEvent(id) {
  S.log = deleteEvent(S.log, id, now());
  saveLogged(byId(id));
  S.recent = S.recent.filter((r) => r.id !== id);
  render();
}

const byId = (id) => S.log.find((e) => e.id === id);

// Sin bin and sent off right now, from the log and the clock.
function cardsNow() {
  const c = S.meta.clock;
  return cardState(S.log, c.half, Clock.elapsedMs(c, now()), c.played, MC(), true);
}

// Marks one of our players: 'sentoff', 'binned' or ''. Works by squad id when
// there's a team list, else by shirt number.
function cardMarker() {
  const cs = cardsNow().ours;
  return (n, playerId = null) => {
    const is = (ev) => (playerId && ev.playerId ? ev.playerId === playerId : ev.player === n);
    return cs.off.some(is) ? 'sentoff' : cs.binned.some((b) => is(b.ev)) ? 'binned' : '';
  };
}

// Strip over the pitch: sin-bin countdowns and red cards, plus 15 v 14 etc.
function renderSinBin() {
  const st = cardsNow();
  const pill = (team, label, extra = '') => `<span class="bin-pill ${extra}">${tdot(team)}${esc(label)}</span>`;
  const who = (ev) => (ev.team === 'ours' ? (ev.player != null ? playerText(ev.player) : US) : `${them()}${ev.player != null ? ` #${ev.player}` : ''}`);
  const pills = [];
  for (const [team, k] of [['us', 'ours'], ['them', 'theirs']]) {
    for (const b of st[k].binned) pills.push(pill(team, `${who(b.ev)} ${Clock.formatDuration(b.leftMs + 999)}`, 'black'));
    for (const ev of st[k].off) pills.push(pill(team, `${who(ev)} off`, 'red'));
  }
  if (st.ours.men !== 15 || st.theirs.men !== 15) pills.unshift(`<span class="bin-pill men">${st.ours.men} v ${st.theirs.men}</span>`);
  $('#sinbin').innerHTML = pills.join('');
  // Redraw the field when someone goes in or comes back out.
  const key = [...st.ours.binned.map((b) => b.ev.id), ...st.ours.off.map((e) => e.id)].join();
  if (key !== S.binKey) { S.binKey = key; return true; }
  return false;
}

// ---------- live screen ----------
let pitch;
// The shot map follows the half being played: 2nd half shows 2nd-half shots
// (JJ, 2026-12-09). The 1st half and extra time show both halves.
function followHalf() {
  closeFinger();
  S.filters.half = S.meta?.clock?.half === 2 ? 2 : 'all';
}

// Nothing half-done in one match may carry into the next one.
function resetLive() {
  Object.assign(S, {
    mode: 'attack', pending: blankPending(), filters: { half: 'all', source: 'all', player: 'all' }, statsMap: 'shots-us',
    showSubs: false, moving: null, needSpot: null, recent: [], sheet: null, subMode: null, undone: null, howFor: null, binKey: '', autoTab: null, asking: null, finger: null, fingerAt: null,
  });
  lastLogTap = { key: '', at: 0 };
  koRepeatArmed = { team: '', at: 0 };
  flipArmed = 0;
  if ($('#sheet').open) $('#sheet').close();
  placeView(false);
}

function startLive() {
  banner('');
  resetLive();
  followHalf();
  if (!pitch) pitch = createPitch($('#pitch'), { onTap });
  S.lastActivity = now();
  show('live');
  render();
}

function onTap(p) {
  S.lastActivity = now();
  if (S.moving) {
    const { id, back } = S.moving;
    S.moving = null;
    placeEvent(id, p);
    if (back) openSheet(back);
    return;
  }
  const ask = spotAsk();
  if (ask) { S.needSpot = null; placeEvent(ask.id, p); return; }
  panelAt = 0;
  // One board, player question not answered: play moved on, so it stays as unsure.
  const left = S.asking?.id;
  S.asking = null;
  S.pending = { ...S.pending, x: p.x, y: p.y };
  if (onFinger()) openFinger({ x: p.x, y: p.y }); else render();
  if (left) askHow(left);
}

// ---------- "At the finger" (layout-finger.js) ----------
const onFinger = () => getLayout() === 'finger';

// at: the spot { x, y } in metres, or { py }, the height on screen of the side
// panel button tapped. A new spot keeps the choice only if it was made by hand.
function openFinger(at, kind = null) {
  const picked = kind != null || (!!S.finger?.picked && at.x != null);
  S.finger = { ...at, picked, kind: kind ?? (picked ? S.finger.kind : guessKind(S.log, S.meta.tracked, S.meta.clock.half, at.x == null ? null : at.y)) };
  S.subMode = null; // the block and a half-made sub would both ask for a player
  sheetMovedAt = now(); // a double tap on the pitch must not press a button that opens beside it
  render();
}

// Shut the block; what was half-done in it goes too.
function closeFinger() {
  if (!S.finger) return;
  S.finger = null;
  S.pending = blankPending();
  sheetMovedAt = now(); // a double tap on its last button must not land on the pitch behind
}

// Put something of this size beside a spot (or beside the side panel), within the pitch area.
function besideSpot(at, size) {
  const a = $('#pitch').getBoundingClientRect();
  return placeBlock(at.x != null ? pitch.toScreen(at.x, at.y) : { x: null, y: at.py }, { x: a.left, y: a.top, w: a.width, h: a.height }, size);
}

function renderFinger() {
  const box = $('#fingerBlock');
  box.hidden = !onFinger() || !S.finger;
  if (box.hidden) { renderFinger.html = ''; box.innerHTML = ''; return; }
  const html = blockHtml({ ...S.finger, tracked: S.meta.tracked, us: US, them: esc(themShort()), fromFree: S.pending.fromFree, stopped: !Clock.isRunning(S.meta.clock), noSpot: S.finger.x == null });
  if (html !== renderFinger.html) box.innerHTML = renderFinger.html = html; // only when changed: redrawing a button mid-tap loses the tap
  box.classList.toggle('stopped', !Clock.isRunning(S.meta.clock));
  if (!box.offsetParent) return; // on the stats screen: placed when we come back
  const p = besideSpot(S.finger, BLOCK);
  const o = box.offsetParent.getBoundingClientRect();
  Object.assign(box.style, { left: `${p.x - o.left}px`, top: `${p.y - o.top}px`, width: `${p.w}px`, height: `${p.h}px` });
}

// The player question is the usual sheet, put where the block was.
function placeWho() {
  const d = $('#sheet');
  const who = onFinger() && S.sheet?.kind === 'scorer' && !!S.sheet.at;
  d.classList.toggle('finger-who', who);
  const p = who ? besideSpot(S.sheet.at, WHO) : null;
  Object.assign(d.style, p ? { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` } : { left: '', top: '', width: '', height: '' });
}

// Everything on one pitch: this half's shots at both ends and the last kickout.
function fingerPitch() {
  const { half } = S.meta.clock;
  const f = { half, source: 'all', player: 'all' };
  const kind = S.finger?.kind;
  return {
    dir: S.meta.dir, mode: 'both', shots: [...shotList(S.log, f), ...oppShotList(S.log, f)],
    kickouts: sortEvents(activeEvents(S.log)).filter((e) => e.type === 'kickout' && e.half === half).slice(-1),
    koTeam: kind === 'ours' || kind === 'theirs' ? kind : null, koZones: {}, pending: S.pending.x == null ? null : S.pending,
  };
}

function fingerPanel() {
  if (S.subMode) return `${hintLine('')}${fieldChips(null)}`;
  const rows = sortEvents(activeEvents(S.log)).slice(-6).reverse().map((ev) => {
    const l = lastLabel(ev);
    const miss = missingDetails(ev, S.meta.tracked).map((m, i) => `${i ? 'no' : 'No'} ${m === 'spot on pitch' ? 'spot' : m}`).join(', ') || arcDoubt(ev, MC());
    return { id: ev.id, min: l.min, cls: l.cls, head: esc(l.head), sub: esc(l.sub), warn: miss && esc(miss) };
  });
  return panelHtml({ hint: S.finger && !S.moving ? '<p class="hint">Pick what it was, or tap another spot</p>' : hintLine('Tap the pitch where it happened'), tracked: S.meta.tracked, canSub: !!S.meta.lineup?.length, rows });
}

// Give a logged event its spot (same wrong-end check as when it's logged).
function placeEvent(id, p) {
  const ev = byId(id);
  if (!ev || ev.deleted) { render(); return; }
  patchEvent(id, isShot(ev) || ev.type === 'opp_shot' ? fixShotSpot(p, ev.team) : { x: p.x, y: p.y });
}

// A shot or kickout that should have a spot and hasn't.
const noSpot = (ev) => missingDetails(ev).includes('spot on pitch');

// The event the next pitch tap belongs to, if one was just logged with no spot.
// Only for a short while: later the tap is far more likely for the next shot.
function spotAsk() {
  const a = S.needSpot;
  const ev = a && now() - a.at < CONFIG.SPOT_WINDOW_MS ? byId(a.id) : null;
  return ev && noSpot(ev) && lastActive(S.log)?.id === ev.id ? a : null;
}

// Any other tap ends "Move spot" and "No spot. Tap the pitch".
function endSpotJobs() {
  if (S.moving) { S.moving = null; S.needSpot = null; render(); }
  else if (S.needSpot) { S.needSpot = null; renderStrip(); }
}

// Tiny team-colour mark (two-colour dot) to show which team something is about.
const tdot = (team) => `<i class="tdot ${team}" aria-hidden="true"></i>`;

function tabs() {
  const t = [['attack', 'Attack']];
  // Their shots, with a spot (JJ, 2026-12-13). Kept next to Attack.
  if (S.meta.tracked.opp_shots) t.push(['oppshot', `${esc(themShort())} shot`]);
  if (S.meta.tracked.kickouts_ours) t.push(['ours', `${US} KO`]);
  if (S.meta.tracked.kickouts_theirs) t.push(['theirs', `${esc(themShort())} KO`]);
  return t;
}

// Team names: always MSP for us, the opposition's name for them.
const US = CONFIG.TEAM_NAME;
// This match's config (its own half length).
const MC = () => matchConfig(S.meta);
const them = () => S.meta?.opposition || 'Opposition';
// Short form for tight spots (tabs, buttons, timeline): long names become
// initials, e.g. Gerald Griffins -> GG, Newcastle West -> NW.
function themShort() {
  return shortTeam(them());
}
const names = () => ({ us: US, them: them() });

const pct = (r) => (r.pct == null ? '–' : `${r.pct}%`);
const frac = (r) => `${r.n}/${r.d}`;

// Inside class="...": marks the chosen button for the eye and for VoiceOver.
const sel = (on) => (on ? 'on" aria-pressed="true' : '" aria-pressed="false');

// Players for an event in the edit sheet: the 15 who were on the pitch when it
// happened and always the event's own player. Everyone else is behind Subs.
function editPlayerChips(ev) {
  const lineup = S.meta?.lineup ?? [];
  const more = S.sheet?.subs;
  if (lineup.length) {
    const on = fieldAt(ev).slots.filter(Boolean);
    const own = lineupEntry(lineup, ev.player);
    if (own && !on.includes(own)) on.push(own);
    const rest = lineup.filter((p) => !on.includes(p));
    const chip = (p) => `<button class="chip named ${sel(ev.player === p.number)}" data-set-player="${p.number}">${nameTag(p)}</button>`;
    return `<div class="chips named five">${on.map(chip).join('')}${more ? rest.map(chip).join('') : ''}${rest.length ? `<button class="chip more" data-subs>${more ? 'Hide subs' : `Subs (${rest.length})`}</button>` : ''}${noPlayerChip(ev)}</div>`;
  }
  const { starters, max } = CONFIG.PLAYER_NUMBERS;
  const nums = Array.from({ length: more ? max : starters }, (_, i) => i + 1);
  if (ev.player != null && !nums.includes(ev.player)) nums.push(ev.player);
  return `<div class="chips">${nums.map((n) => `<button class="chip ${sel(ev.player === n)}" data-set-player="${n}">${n}${cardMarks('ours', n)}</button>`).join('')}<button class="chip more" data-subs>${more ? 'Less' : 'Subs'}</button>${noPlayerChip(ev)}</div>`;
}

// Who was on the pitch and on the bench just before an event.
const fieldAt = (ev) => fieldState(S.meta?.lineup, S.log.filter((e) => isBefore(e, ev)));

// Fix a sub: who came on (from the bench then) and who went off (from the pitch then).
function subPickers(ev) {
  const { slots, bench } = fieldAt(ev);
  const both = (list, id) => { const own = (S.meta.lineup ?? []).find((p) => p.playerId === id); return own && !list.includes(own) ? [...list, own] : list; };
  const chips = (list, id, attr) => `<div class="chips named five">${both(list, id).map((p) => `<button class="chip named ${sel(p.playerId === id)}" ${attr}="${p.playerId}">${nameTag(p)}</button>`).join('')}</div>`;
  return `${fieldState(S.meta?.lineup, S.log).misfits.includes(ev.id) ? '<p class="warn">Does not fit the subs before it, so it is not counted. Pick who really came on and off.</p>' : ''}
    <h3>On</h3>${chips(bench, ev.playerId, 'data-sub-fix-on')}
    <h3>Off</h3>${chips(slots.filter(Boolean), ev.offPlayerId, 'data-sub-fix-off')}
    <label class="toggle inline"><input type="checkbox" data-set-blood ${ev.outcome === 'blood' ? 'checked' : ''}><span>Blood sub</span></label>`;
}

// How far a half has got: the clock now, or how long it really lasted.
function halfSoFar(half) {
  const c = S.meta.clock;
  return half === c.half ? Clock.elapsedMs(c, now()) : (c.played?.[half] ?? Clock.halfLengthMs(half, MC()));
}

// Minute, half and (kickouts) whose kickout, at the top of the edit sheet.
function whenRow(ev) {
  if (ev.type === 'throw_in') return '';
  const t = S.meta.tracked ?? {};
  const halves = Array.from({ length: S.meta.clock.half }, (_, i) => i + 1);
  return `<div class="ev-when"><b>${Clock.matchMinute(ev.timeMs)}'</b><button data-ev-min="-1">−1 min</button><button data-ev-min="1">+1 min</button>
    ${halves.length > 1 ? `<div class="seg">${halves.map((h) => `<button class="${sel(h === ev.half)}" data-ev-half="${h}">${esc(Clock.halfLabel(h))}</button>`).join('')}</div>` : ''}
    ${ev.type === 'kickout' && t.kickouts_ours !== false && t.kickouts_theirs !== false ? `<div class="seg">${[['ours', US], ['theirs', esc(themShort())]].map(([k, l]) => `<button class="${sel(k === ev.team)}" data-ev-team="${k}">${l} kickout</button>`).join('')}</div>` : ''}</div>`;
}

// Two "Murphy S." on the team get more of the first name each.
let teamNames = { lineup: null, map: new Map() };
function btnName(name) {
  const lineup = S.meta?.lineup;
  if (teamNames.lineup !== lineup) teamNames = { lineup, map: buttonNames((lineup ?? []).map((p) => p.name)) };
  return teamNames.map.get(name) ?? surnameInitial(name);
}

const nameTag = (p) => {
  const nm = btnName(p.name);
  // Long names get a smaller size so they fit beside the number tag.
  return `<small>${p.number}</small><span class="nm${nm.length > 10 ? ' long' : ''}">${esc(nm)}</span>${cardMarks('ours', p.number, p.playerId)}`;
};

// Little card shapes (yellow / black / red) on a player's button once carded
// (JJ, 2026-12-09). Ours match by squad id when known, theirs by shirt number.
function cardMarks(team, number, playerId = null) {
  if (!S.meta) return '';
  const cards = sortEvents(activeEvents(S.log)).filter((ev) => ev.type === 'card' && ev.team === team
    && (team === 'ours' && playerId ? ev.playerId === playerId : ev.player === number));
  return cards.length ? `<span class="cmarks" aria-label="${cards.map((c) => c.outcome).join(', ')} card">${cards.map((c) => `<i class="cm ${c.outcome}"></i>`).join('')}</span>` : '';
}

// Sent off: can't be picked for anything new. (Sin bin: grey, but still
// tappable, as the clock can be a little out.)
const offAttr = (mark) => (mark === 'sentoff' ? 'disabled' : '');

// The 15 on the pitch, laid out like the team sheet. Subs are swapped in here.
function fieldChips(selected) {
  const lineup = S.meta?.lineup ?? [];
  const row = (cells) => `<div class="frow">${cells.join('')}</div>`;
  const mark = cardMarker();
  if (!lineup.length) {
    // No team picked: plain shirt numbers.
    const num = (n) => `<button class="chip ${mark(n)} ${sel(selected === n)}" data-player="${n}" ${offAttr(mark(n))}>${n}${cardMarks('ours', n)}</button>`;
    let html = `<div class="formation">${FORMATION_ROWS.map((r) => row(r.map(num))).join('')}</div>`;
    if (S.showSubs) {
      const extra = [];
      for (let n = 16; n <= CONFIG.PLAYER_NUMBERS.max; n++) extra.push(num(n));
      html += `<div class="chips">${extra.join('')}</div>`;
    }
    return html + `<div class="field-actions"><button class="chip more" data-subs>${S.showSubs ? 'Hide 16+' : 'Numbers 16+'}</button><button class="chip more" data-card-start>Card</button></div>`;
  }
  const { slots, bench } = fieldState(lineup, S.log);
  const sm = S.subMode;
  const chip = (p) => (p
    ? `<button class="chip named ${mark(p.number, p.playerId)} ${sm?.onId ? 'target' : ''} ${sel(!sm && selected === p.number)}" data-field-player="${p.number}" ${offAttr(mark(p.number, p.playerId))}>${nameTag(p)}</button>`
    : '<span class="chip empty"></span>');
  const field = `<div class="formation ${sm?.onId ? 'swapping' : ''}">${FORMATION_ROWS.map((r) => row(r.map((i) => chip(slots[i - 1])))).join('')}</div>`;
  if (!sm) return field + `<div class="field-actions"><button class="chip more" data-sub-start>Make a sub (${bench.length} on the bench)</button><button class="chip more" data-card-start>Card</button></div>`;
  const benchChips = bench.map((p) => `<button class="chip named ${sm.onId === p.playerId ? 'on' : ''}" data-sub-on="${esc(p.playerId)}">${nameTag(p)}</button>`).join('');
  return field + `<div class="sub-panel">
    <p class="hint strong">${sm.onId ? 'Now tap the player coming OFF (above)' : 'Tap the player coming ON'}</p>
    <div class="chips named">${benchChips || '<span class="muted">No one on the bench.</span>'}</div>
    <div class="row"><label class="toggle inline"><input type="checkbox" id="bloodSub" ${sm.blood ? 'checked' : ''}><span>Blood sub</span></label><button data-sub-cancel>Cancel</button></div>
  </div>`;
}

// The line above the buttons: what the next pitch tap does.
function hintLine(ask, set = 'Spot set ✓') {
  const mv = S.moving && byId(S.moving.id);
  if (mv) {
    const l = lastLabel(mv);
    return `<p class="hint moving"><span>Moving: <b>${esc(`${l.min} ${l.who ? `${l.who} ${l.head}` : `${l.sub}, ${l.head}`}`)}</b></span><button class="link" data-move-cancel>Cancel</button></p>`;
  }
  const stopped = Clock.isRunning(S.meta.clock) ? '' : '<b class="amb">Clock stopped</b> ';
  return `<p class="hint">${stopped}${S.pending.x == null ? ask : `${set} <button class="link" data-clear-spot>clear</button>`}</p>`;
}

// In a sheet that logs something: say why its buttons are grey.
const stoppedNote = () => (Clock.isRunning(S.meta.clock) ? '' : '<p><b class="amb">Clock stopped</b> Start it to log this.</p>');

function attackPanel() {
  const o = EVENT_TYPES.attack.outcomes;
  const btn = (k, cls) => `<button class="out ${cls}" data-attack="${k}">${o[k].label}</button>`;
  const p = S.pending;
  return `
    ${hintLine('Tap the pitch for the shot spot')}
    ${fieldChips(p.player)}
${S.subMode ? '' : `    <label class="toggle inline"><input type="checkbox" id="fromFree" ${p.fromFree ? 'checked' : ''}><span>From a free</span></label>
    <div class="outs">${btn('point', 'score')}${btn('two_point', 'score')}${btn('goal', 'score')}</div>
    <div class="outs">${btn('wide', 'miss')}${btn('short', 'miss')}${btn('blocked', 'miss')}</div>
    ${S.meta.tracked?.turnovers
    ? `<div class="outs">${btn('turnover', 'neutral')}<button class="out score" data-to="won">T/O won</button><button class="out miss two-line" data-to="lost">T/O lost<br>(no attack)</button></div>`
    : `<div class="outs one">${btn('turnover', 'neutral')}</div>`}`}`;
}

// Their shots: spot + outcome, no player (JJ, 2026-12-13). A scored shot
// goes straight onto their score, so the + Score sheet isn't needed.
function oppShotPanel() {
  const o = EVENT_TYPES.opp_shot.outcomes;
  const btn = (k, cls) => `<button class="out ${cls}" data-oppshot="${k}">${o[k].label}</button>`;
  const p = S.pending;
  const sh = oppShotList(S.log);
  const scored = sh.filter((x) => x.scored).length;
  return `
    ${hintLine(`Tap the pitch where ${esc(themShort())} shot from`)}
    <label class="toggle inline"><input type="checkbox" id="fromFree" ${p.fromFree ? 'checked' : ''}><span>From a free</span></label>
    <div class="outs tall">${btn('point', 'score')}${btn('two_point', 'score')}${btn('goal', 'score')}</div>
    <div class="outs tall">${btn('wide', 'miss')}${btn('short', 'miss')}${btn('blocked', 'miss')}</div>
    <p class="muted small">No player needed. Scores go on ${esc(themShort())}'s score. ${sh.length ? `So far: ${scored} scored from ${sh.length} shots.` : ''}</p>`;
}

// ev: the kickout being edited, to mark its result.
function kickoutButtons(attr = 'data-ko', ev = null) {
  const contest = ev && outcomeDef('kickout', ev.outcome).contest;
  const cur = ev && (contest === 'out' ? '0-out' : `${kickoutWeWon(ev) ? 1 : 0}-${contest}`);
  const btn = (k, cls, label) => `<button class="out ${cls} ${ev ? sel(k === cur) : ''}" ${attr}="${k}">${label}</button>`;
  return `
    <div class="outs two tall">
      ${btn('1-clean', 'score', `${tdot('us')}${US} won clean`)}
      ${btn('1-break', 'score', `${tdot('us')}${US} won break`)}
      ${btn('0-clean', 'miss', `${tdot('them')}${esc(themShort())} won clean`)}
      ${btn('0-break', 'miss', `${tdot('them')}${esc(themShort())} won break`)}
    </div>
    <div class="outs one tall">${btn('0-out', 'out-play', '✕ Out of play')}</div>`;
}

function cardColourButtons(selected, attr) {
  return `<div class="outs three">${Object.entries(EVENT_TYPES.card.outcomes).map(([k, v]) => `<button class="out card-${k} ${sel(selected === k)}" ${attr}="${k}">${v.label}</button>`).join('')}</div>`;
}

// Our players on the pitch now (or plain numbers with no team list).
function onFieldChips(selected) {
  const lineup = S.meta?.lineup ?? [];
  if (!lineup.length) return oppNumberChips(selected, 'data-card-player', 'ours');
  const { slots } = fieldState(lineup, S.log);
  const mark = cardMarker();
  return `<div class="chips named">${slots.filter(Boolean).map((p) => `<button class="chip named ${mark(p.number, p.playerId)} ${sel(selected === p.number)}" data-card-player="${p.number}" ${offAttr(mark(p.number, p.playerId))}>${nameTag(p)}</button>`).join('')}</div>`;
}

// Shirt-number buttons. The opposition's go 1 to 23 (JJ, 2026-12-09).
function oppNumberChips(selected, attr, team = 'theirs') {
  const chips = [];
  const max = team === 'theirs' ? CONFIG.OPP_NUMBERS_MAX : CONFIG.PLAYER_NUMBERS.max;
  const mark = team === 'ours' ? cardMarker() : () => '';
  for (let n = 1; n <= max; n++) chips.push(`<button class="chip ${mark(n)} ${sel(selected === n)}" ${attr}="${n}" ${offAttr(mark(n))}>${n}${cardMarks(team, n)}</button>`);
  return `<div class="chips">${chips.join('')}</div>`;
}

function kickoutPanel() {
  return `
    ${hintLine(getLayout() === 'next' ? `<b>${S.mode === 'ours' ? US : esc(themShort())} kickout:</b> tap where it landed` : 'Tap where the kickout landed')}
    ${kickoutButtons()}
    <p class="muted small">Out of play = lost for the kicker. Free won off the kickout = break, won by that team.</p>`;
}

// ---------- One board (layout-board.js) ----------
const isBoard = () => getLayout() === 'board';
// Buttons in the panel change under the finger when the board gives way to a
// question or comes back, so the second half of a double tap there is dropped.
let panelView = '';
let panelAt = 0;

function boardPanel() {
  const ev = S.asking && byId(S.asking.id);
  // Undone, or answered in the edit sheet meanwhile.
  if (!ev || ev.deleted || ev.player != null || ev.noPlayer) S.asking = null;
  const view = S.moving ? 'board' : S.subMode ? `sub ${S.subMode.onId}` : S.asking ? `ask ${ev.id} ${!!S.asking.subs}` : 'board';
  if (view !== panelView) { panelView = view; if (lastDown.panel) panelAt = now(); }
  if (view.startsWith('sub')) return boardSubPanel();
  if (view.startsWith('ask')) return boardAskPanel(ev);
  return boardHtml({ us: US, opp: esc(themShort()), tracked: S.meta.tracked ?? {}, fromFree: S.pending.fromFree, hint: hintLine('Tap the spot, then the result', '<b>Spot set. Now the result.</b>') });
}

function boardAskPanel(ev) {
  const q = scorerAsk(ev);
  const lineup = S.meta.lineup ?? [];
  const on = askField(ev).slots.filter(Boolean);
  const { starters, max } = CONFIG.PLAYER_NUMBERS;
  const bench = lineup.length ? lineup.filter((p) => !on.includes(p)).map((p) => q.chip(p.number, p)) : Array.from({ length: max - starters }, (_, i) => q.chip(starters + 1 + i));
  const note = noSpot(ev) && spotAsk() ? '<b class="amb">No spot</b> Tap the pitch to add it.' : 'Not sure? Tap Unsure, or just tap the pitch and carry on.';
  return boardAsk({ title: q.ask, note, rows: q.rows, bench, benchLabel: lineup.length ? `Subs (${bench.length})` : 'Numbers 16+', showBench: S.asking.subs, none: q.none, noun: q.noun });
}

function boardSubPanel() {
  const { slots, bench } = fieldState(S.meta.lineup ?? [], S.log);
  const mark = cardMarker();
  const off = (p) => (p ? `<button class="chip named ${mark(p.number, p.playerId)}" data-field-player="${p.number}" ${offAttr(mark(p.number, p.playerId))}>${nameTag(p)}</button>` : '<span class="chip empty"></span>');
  const on = bench.find((p) => p.playerId === S.subMode.onId);
  return boardSub({
    on: on && esc(playerText(on.number)), blood: S.subMode.blood,
    rows: FORMATION_ROWS.map((r) => `<div class="frow">${r.map((i) => off(slots[i - 1])).join('')}</div>`).join(''),
    bench: bench.map((p) => `<button class="chip named" data-sub-on="${esc(p.playerId)}">${nameTag(p)}</button>`),
  });
}

function filtersHtml() {
  const f = S.filters;
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-filter="${key}" data-value="${v}" class="${sel(String(f[key]) === String(v))}">${l}</button>`).join('')}</div>`;
  const players = [...new Set(shotList(S.log).map((s) => s.player).filter((p) => p != null))].sort((a, b) => a - b);
  return `
    ${seg('half', [['all', 'Both halves'], [1, '1st'], [2, '2nd']])}
    ${seg('source', [['all', 'All shots'], ['play', 'Play'], ['free', 'Frees']])}
    ${S.mode === 'oppshot' ? '' : `<select id="playerFilter" aria-label="Filter by player"><option value="all">All players</option>${players.map((p) => `<option value="${p}" ${String(f.player) === String(p) ? 'selected' : ''}>${esc(playerText(p))}</option>`).join('')}</select>`}`;
}

function render() {
  if (!S.meta) return;
  if (S.fixing) { fixRender(); return; }
  const m = S.meta;
  $('#editMatch').hidden = !notStarted();
  const sum = matchSummary(S.log, m.tracked);
  $('#scoreUs').textContent = formatScore(sum.score.us);
  $('#scoreThem').textContent = formatScore(sum.score.them);
  $('#oppName').textContent = them();
  // Tracking their shots: no badge (JJ, 2026-12-13); the card still opens the shot tab.
  $('#oppScoreBtn .add-score').hidden = !!m.tracked?.opp_shots;
  $('#oppScoreBtn').setAttribute('aria-label', `${them()} ${formatScore(sum.score.them)}. ${m.tracked?.opp_shots ? 'Log their shot' : 'Add or correct their score'}`);
  $('#usName').textContent = US;
  paintSwatch($('#swUs'), m.colours?.us ?? CONFIG.TEAM_COLOURS);
  paintSwatch($('#swThem'), m.colours?.them ?? CONFIG.OPP_COLOURS);
  renderClock();

  if (!tabs().some(([k]) => k === S.mode)) S.mode = 'attack';
  const live = $('#live');
  const board = isBoard();
  live.dataset.layout = getLayout();
  const [u1, u2] = m.colours?.us ?? CONFIG.TEAM_COLOURS;
  const [t1, t2] = m.colours?.them ?? CONFIG.OPP_COLOURS;
  Object.entries({ '--us1': u1, '--us2': u2, '--them1': t1, '--them2': t2 }).forEach(([k, v]) => live.style.setProperty(k, v));
  live.dataset.layout = getLayout();
  $('#tabs').classList.toggle('four', tabs().length > 3);
  $('#tabs').innerHTML = tabs().map(([k, l]) => `<button data-mode="${k}" role="tab" aria-selected="${S.mode === k}" class="${S.mode === k ? 'on' : ''}">${tdot(k === 'theirs' || k === 'oppshot' ? 'them' : 'us')}${l}</button>`).join('');
  $('#panelBody').innerHTML = board ? boardPanel() : onFinger() ? fingerPanel() : S.mode === 'attack' ? attackPanel() : S.mode === 'oppshot' ? oppShotPanel() : kickoutPanel();
  // Clock stopped: grey, but a tap still says why nothing was logged.
  $('#panelBody').classList.toggle('stopped', !Clock.isRunning(m.clock));
  renderStatsView();
  $('#filters').innerHTML = board ? boardTools(m.lineup?.length ? fieldState(m.lineup, S.log).bench.length : null) : onFinger() ? "This half's shots and the last kickout" : S.mode === 'attack' || S.mode === 'oppshot' ? filtersHtml() : '';
  const arrow = m.dir === 'right' ? `${US} attack →` : `← ${US} attack`;
  $('#dirLabel').textContent = arrow;

  const shotMode = S.mode === 'attack' || S.mode === 'oppshot';
  const ko = shotMode ? null : sum[S.mode === 'ours' ? 'kickoutsOurs' : 'kickoutsTheirs'];
  // One board: both teams' shots this half (each at its own end) and the last kickout.
  const half = { half: m.clock.half };
  if (board) pitch.render({ dir: m.dir, mode: 'attack', shots: [...shotList(S.log, half), ...oppShotList(S.log, half)],
    kickouts: sortEvents(activeEvents(S.log)).filter((e) => e.type === 'kickout' && e.half === half.half).slice(-1), pending: S.pending.x == null ? null : S.pending });
  else pitch.render(onFinger() ? fingerPitch() : {
    dir: m.dir,
    mode: shotMode ? 'attack' : 'kickout',
    // Their shots sit at our goal end, as they happened (not turned round).
    shots: S.mode === 'oppshot' ? oppShotList(S.log, S.filters) : shotList(S.log, S.filters),
    kickouts: activeEvents(S.log).filter((e) => e.type === 'kickout' && e.team === S.mode),
    koTeam: S.mode,
    koZones: ko?.zones ?? {},
    pending: S.pending.x == null ? null : S.pending,
  });
  renderFinger();
  renderRecent();
  S.binKey = '';
  renderSinBin();
  if (S.sheet && $('#sheet').open) renderSheet();
  fitPanel();
  fitNames($('#panelBody'));
  glide($('#live'));
}

// Make the logging panel fill the screen height with no scrolling: shrink or
// grow the button heights a step at a time. Uses layout sizes only (no zoom),
// which Safari reports reliably. Measuring is slow, so each layout is measured
// once and remembered: logging an event never moves a button.
const fits = new Map();
function fitPanel() {
  const p = document.querySelector('.panel');
  if (!p || isBoard() || $('#live').hidden || !p.clientHeight || matchMedia('(max-width: 900px)').matches) return;
  const m = S.meta;
  const key = [innerWidth, innerHeight, p.clientHeight, getLayout(), S.mode, tabs().map(([, l]) => l), S.showSubs, S.subMode ? 'sub' : '', m.lineup?.length, m.tracked?.turnovers].join('|');
  const set = (f) => p.style.setProperty('--fit', String(f));
  if (!fits.has(key)) {
    const over = () => p.scrollHeight > p.clientHeight + 1;
    let n = 100; // percent
    set(1);
    if (over()) while (n > 70 && over()) set((n -= 2) / 100);
    else { while (n < 125 && !over()) set((n += 2.5) / 100); if (over()) n -= 2.5; }
    fits.set(key, n / 100);
  }
  set(fits.get(key));
}
addEventListener('resize', () => { if (S.meta && !$('#live').hidden) { fitPanel(); renderFinger(); placeWho(); } });

// Shrink any player name that doesn't fit its button (long surnames, narrow
// bench buttons) instead of cutting it off with "...".
function fitNames(root) {
  for (const el of root?.querySelectorAll('.chip.named .nm') ?? []) {
    if (el.scrollWidth <= el.clientWidth + 0.5) continue;
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 0.5 && size > 10) {
      size -= 0.5;
      el.style.setProperty('font-size', `${size}px`, 'important');
    }
  }
}

// ---------- second screen: quick stats ----------
let statsPitch;
let statsKoPitch;
function statsHalves() {
  const used = new Set(activeEvents(S.log).map((e) => e.half));
  return [1, 2, 3, 4].filter((h) => h <= 2 || used.has(h));
}

function renderStatsView() {
  if ($('#statsView').hidden) return;
  const m = S.meta;
  // In the 1st half there is nothing to compare yet: one column.
  const only1 = m.clock.half === 1 && !activeEvents(S.log).some((e) => e.half > 1);
  const cols = only1 ? [{ label: Clock.halfLabel(1), sum: matchSummary(S.log, m.tracked) }]
    : [...statsHalves().map((h) => ({ label: Clock.halfLabel(h).replace(' half', ''), sum: matchSummary(S.log, m.tracked, h) })),
      { label: 'Total', sum: matchSummary(S.log, m.tracked) }];
  const cell = (r) => `${frac(r)}<small>${pct(r)}</small>`;
  const row = (label, fn) => `<tr><th scope="row">${label}</th>${cols.map((c) => `<td>${fn(c.sum)}</td>`).join('')}</tr>`;
  const section = (team, title) => `<tr class="sec ${team}"><th colspan="${cols.length + 1}">${title}</th></tr>`;
  // Headline numbers first, each with a bar.
  const tot = cols.at(-1).sum;
  const kpi = (label, r) => (r ? `<div class="skpi"><small>${label}</small><span><b>${pct(r)}</b><em>${frac(r)}</em></span><span class="sbar"><i style="width:${r.d ? (r.n / r.d) * 100 : 0}%"></i></span></div>` : '');
  // One table for everything: one row of headings, a named band per part.
  // The score is in the top bar already.
  let rows = `${section('us', `${US} attacks`)}
      ${row('Attacks', (s) => s.attacks.attacks)}
      ${row('Scores / attacks', (s) => cell(s.attacks.conversion))}
      ${row('Died without a shot', (s) => s.attacks.noShot)}
      ${row('Shots from play', (s) => cell(s.shots.fromPlay))}
      ${row('Shots from frees', (s) => cell(s.shots.fromFree))}
      ${row('Wides', (s) => s.attacks.byOutcome.wide)}`;
  if (m.tracked.turnovers) {
    const who = (t) => (t.mostLost ? `${esc(playerText(t.mostLost.player))} (${t.mostLost.n})` : '–');
    // How the ball was lost (optional tap): one row, same style as
    // "Clean / break / out", only once some have been tapped. Not tapped = the rest.
    const lostHowRows = tot.turnovers.lostHow.unset === tot.turnovers.lost ? ''
      : row(`Lost: ${Object.values(TURNOVER_LOST_HOW).map((v) => v.short.toLowerCase()).join(' / ')}`, (s) => Object.keys(TURNOVER_LOST_HOW).map((k) => s.turnovers.lostHow[k]).join(' / '));
    rows += `${section('us', `${US} turnovers`)}
      ${row('Won / lost (balance)', (s) => `${s.turnovers.won} / ${s.turnovers.lost} <small>${s.turnovers.balance > 0 ? '+' : s.turnovers.balance < 0 ? '−' : ''}${Math.abs(s.turnovers.balance)}</small>`)}
      ${row('Lost most', (s) => who(s.turnovers))}
      ${lostHowRows}`;
  }
  // Attack chains (how attacks started) are left off the match-day stats
  // screen (JJ 2026-12-18: too busy); they stay on the PDF page.
  if (m.tracked.opp_shots) {
    rows += `${section('them', `${esc(them())} shooting`)}
      ${row('Scores / shots', (s) => cell(s.oppShots.all))}
      ${row('From play / frees', (s) => `${frac(s.oppShots.fromPlay)} · ${frac(s.oppShots.fromFree)}`)}
      ${row('Wides / short / blocked', (s) => `${s.oppShots.wides} / ${s.oppShots.short} / ${s.oppShots.blocked}`)}`;
  }
  if (m.tracked.kickouts_ours) {
    rows += `${section('us', `${US} kickouts`)}
      ${row('Kept', (s) => cell(s.kickoutsOurs.kept))}
      ${row('Clean / break / out', (s) => `${s.kickoutsOurs.clean} / ${s.kickoutsOurs.break} / ${s.kickoutsOurs.out}`)}`;
  }
  if (m.tracked.kickouts_theirs) {
    rows += `${section('them', `${esc(them())} kickouts`)}
      ${row(`${US} won`, (s) => cell(s.kickoutsTheirs.weWon))}
      ${row('Clean / break / out', (s) => `${s.kickoutsTheirs.clean} / ${s.kickoutsTheirs.break} / ${s.kickoutsTheirs.out}`)}`;
  }
  let html = `<div class="skpis${tot.attacks.attacks || tot.kickoutsOurs?.kept?.d || tot.kickoutsTheirs?.weWon?.d ? '' : ' none'}">${kpi('Attacks scored', tot.attacks.conversion)}${kpi('Shots scored', tot.shots.all)}${m.tracked.kickouts_ours ? kpi('Our KOs kept', tot.kickoutsOurs.kept) : ''}${m.tracked.kickouts_theirs ? kpi('Their KOs won', tot.kickoutsTheirs.weWon) : ''}</div>
    <table class="stats-table one"><tr><th></th>${cols.map((c) => `<th scope="col">${c.label}</th>`).join('')}</tr>${rows}</table>`;
  const cc = (k) => { const c = tot.cards[k]; return [['Y', c.yellow], ['B', c.black], ['R', c.red]].filter(([, n]) => n).map(([l, n]) => `${n}${l}`).join(' ') || 'none'; };
  if (activeEvents(S.log).some((e) => e.type === 'card')) html += `<p class="muted note">Cards: ${US} ${cc('ours')} · ${esc(them())} ${cc('theirs')}</p>`;
  const flagged = flagSummary(m.unreliable, (h) => Clock.halfLabel(h).replace(' half', ''));
  if (flagged) html += `<p class="warn note">⚠ Not confident: ${esc(flagged)}</p>`;
  $('#statsTables').innerHTML = html;

  // Won / total by zone, from our point of view
  const total = cols.at(-1).sum;
  const grid = (title, k) => {
    if (!k) return '';
    const depths = ['long', 'mid', 'short'];
    const widths = ['left', 'centre', 'right'];
    return `<div class="zone-grid"><h3>${title}</h3><table><tr><th></th>${widths.map((w) => `<th>${w}</th>`).join('')}</tr>
      ${depths.map((d) => `<tr><th>${d}</th>${widths.map((w) => { const z = k.zones[`${d}-${w}`]; return `<td${z.total ? ` style="--won:${Math.round((z.weWon / z.total) * 100)}%" class="zt"` : ''}>${z.total ? `${z.weWon}/${z.total}` : '–'}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
  };
  $('#statsZones').innerHTML = `<p class="muted note">Kickouts by zone: ${US} won / total</p><div class="zone-grids">${grid(`${tdot('us')}${US} kickouts`, total.kickoutsOurs)}${grid(`${tdot('them')}${esc(them())} kickouts`, total.kickoutsTheirs)}</div>`;

  const played = m.clock?.played;
  const tlRows = ['scores', ...(m.tracked.kickouts_ours || m.tracked.kickouts_theirs ? ['kickouts'] : []), ...(m.tracked.turnovers ? ['turnovers'] : [])];
  $('#statsTimeline').innerHTML = timelineSvg(timelineMarks(S.log, played, MC()), timelineHalves(S.log, m.clock.half, played, MC()), { rows: tlRows, names: names() });
  if (!statsPitch) statsPitch = createPitch($('#statsPitch'), { onTap: () => {}, half: true });
  if (!statsKoPitch) statsKoPitch = createPitch($('#statsKoPitch'), { onTap: () => {} });
  for (const el of document.querySelectorAll('.stats-right svg.pitch')) el.setAttribute('preserveAspectRatio', 'xMidYMin'); // spare height goes below the map
  // One map at a time, flick between them (JJ 2026-12-18): shots MSP / opp,
  // kickouts MSP / opp. Only the ones tracked this match. Default: our shots.
  const maps = [
    ['shots-us', `${US} shots`, true],
    ['shots-them', `${esc(themShort())} shots`, m.tracked.opp_shots],
    ['ko-us', `${US} KOs`, m.tracked.kickouts_ours],
    ['ko-them', `${esc(themShort())} KOs`, m.tracked.kickouts_theirs],
  ].filter((x) => x[2]);
  if (!maps.some((x) => x[0] === S.statsMap)) S.statsMap = 'shots-us';
  const map = S.statsMap;
  $('#statsMapHead').innerHTML = maps.length > 1
    ? `Map <span class="seg small-seg map-seg">${maps.map(([id, label]) => `<button data-stats-map="${id}" class="${sel(id === map)}">${label}</button>`).join('')}</span>`
    : 'Shot map';
  const isKo = map.startsWith('ko-');
  $('#statsPitch').hidden = isKo;
  $('#statsKoPitch').hidden = !isKo;
  $('#statsZones').hidden = !isKo; // the zone tables go with the kickout maps
  if (isKo) {
    const team = map === 'ko-us' ? 'ours' : 'theirs';
    const k = total[team === 'ours' ? 'kickoutsOurs' : 'kickoutsTheirs'];
    statsKoPitch.render({ dir: 'right', mode: 'kickout', shots: [], kickouts: activeEvents(S.log).filter((e) => e.type === 'kickout' && e.team === team), koTeam: team, koZones: k?.zones ?? {}, pending: null, markSize: 1.5 }); // dots only: zone counts are in the tables below it
  } else {
    // Theirs turned round so their target goal is at the top too.
    const mapShots = map === 'shots-them' ? oppShotList(S.log).map((ev) => mirrored(ev)) : shotList(S.log);
    statsPitch.render({ dir: 'right', mode: 'attack', shots: mapShots, kickouts: [], koTeam: 'ours', koZones: {}, pending: null });
  }
  fitStats();
  // Again once the shot map and fonts have settled (iPad can lay out late).
  requestAnimationFrame(() => fitStats());
  setTimeout(fitStats, 300);
  document.fonts?.ready?.then(() => fitStats());
}

// Make the numbers as big as the screen allows, down to 13 px. Only if that is
// still too tall (extra time) is the column shrunk: transform: scale and layout
// heights (offsetHeight), not CSS zoom, which Safari on the iPad measures wrongly.
// The right-hand column needs none of this: its map takes the space that's left.
function fitStats() {
  const v = $('#statsView');
  if (v.hidden) return;
  const col = v.querySelector('.stats-left');
  Object.assign(col.style, { transform: '', width: '', marginBottom: '' });
  if (matchMedia('(max-width: 600px)').matches) return;
  const cs = getComputedStyle(v);
  const avail = v.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  let px = 17;
  const set = () => col.style.setProperty('--st', `${px}px`);
  set();
  while (px > 13 && col.offsetHeight > avail) { px -= 0.5; set(); }
  if (col.offsetHeight <= avail) return;
  const s = Math.max(0.55, avail / col.offsetHeight);
  Object.assign(col.style, { transformOrigin: '0 0', transform: `scale(${s})`, marginBottom: `${-col.offsetHeight * (1 - s)}px` });
}
addEventListener('resize', () => fitStats());


function placeView(stats) {
  $('#statsView').hidden = !stats;
  $('#live').classList.toggle('stats-on', stats);
  document.querySelector('.live-main').hidden = stats;
  $('#viewToggle').textContent = stats ? 'Back to logging' : 'Stats';
  $('#viewToggle').classList.toggle('on', stats);
}

function setView(view) {
  const stats = view === 'stats';
  endSpotJobs();
  placeView(stats);
  replay(stats ? $('#statsView') : document.querySelector('.live-main'), 'view-in');
  if (stats) renderStatsView(); else render();
}

// Flick left / right anywhere except on the pitch to switch screens.
{
  let sx = null;
  let sy = 0;
  $('#live').addEventListener('touchstart', (e) => {
    sx = e.target.closest('svg.pitch, input, select, textarea') ? null : e.touches[0].clientX;
    sy = e.touches[0].clientY;
  }, { passive: true });
  $('#live').addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 80 && Math.abs(dx) > 2 * Math.abs(dy)) setView(dx < 0 ? 'stats' : 'log');
  }, { passive: true });
}

// What the clock would show after a nudge (played time never goes below 0).
function clockAfter(ms) {
  const c = S.meta.clock;
  return `makes it ${Clock.formatCountdown(Math.max(0, Clock.elapsedMs(c, now()) + ms), c.half, MC())}`;
}

function renderClock() {
  const c = S.meta.clock;
  $('#halfLabel').textContent = Clock.halfLabel(c.half);
  const left = Clock.halfLengthMs(c.half, MC()) - Clock.elapsedMs(c, now());
  $('#clockTime').textContent = Clock.formatCountdown(Clock.elapsedMs(c, now()), c.half, MC());
  $('#clockTime').classList.toggle('over', left < 0);
  // Time gone in the half, counting up, small under the countdown (JJ, 2026-12-13).
  $('#clockGone').textContent = `${Clock.formatDuration(Clock.elapsedMs(c, now()))} gone`;
  const sheetClock = $('#sheetClock');
  if (sheetClock) {
    sheetClock.textContent = $('#clockTime').textContent;
    sheetClock.classList.toggle('over', left < 0);
    for (const el of document.querySelectorAll('[data-preview]')) el.textContent = clockAfter(Number(el.dataset.preview));
  }
  $('#clockToggle').textContent = Clock.isRunning(c) ? 'Pause' : 'Start';
  $('#clockToggle').classList.toggle('primary', !Clock.isRunning(c));
  if (Clock.isRunning(c)) $('#clockToggle').classList.remove('nudge');
  $('#editMatch').hidden = !notStarted();
  // Time since each team last scored
  for (const [team, id] of [['ours', '#sinceUs'], ['theirs', '#sinceThem']]) {
    const ms = Clock.msSince(lastScore(S.log, team), c, now(), MC(), c.played);
    $(id).textContent = ms == null ? 'no score yet' : `last score ${Clock.formatDuration(ms)} ago`;
  }
  $('#idleNudge').hidden = !Clock.idleNudgeDue(c, S.lastActivity, now());
}
setInterval(() => {
  if (!S.meta || $('#live').hidden) return;
  renderClock();
  if (renderSinBin()) render(); // someone went in the bin or came back
}, 500);
// The "still logging?" nudge is only a reminder: it never catches a tap
// (it sits over the pitch), and any tap on the live screen clears it.
$('#live').addEventListener('pointerdown', () => { if (!S.meta) return; S.lastActivity = now(); $('#idleNudge').hidden = true; }, { capture: true });

// ---------- Bottom strip: last event + timeline of this half ----------
// JJ, 2026-12-09: replaces the floating boxes. The last event stays in a
// square box (tap to fix, Undo); a line under it runs down for the first
// few seconds. The timeline shows this half: MSP above the line, them below.
function stripMark(ev) {
  if (ev.type === 'attack') {
    const o = outcomeDef('attack', ev.outcome);
    const kind = o.score ? (o.score === 'goal' ? 'score goal' : 'score') : o.shot ? 'miss' : 'to';
    return { lane: 'us', kind };
  }
  if (ev.type === 'opp_score' && ev.delta > 0) return { lane: 'them', kind: ev.outcome === 'goal' ? 'score goal' : 'score' };
  if (ev.type === 'opp_shot') {
    const o = outcomeDef('opp_shot', ev.outcome);
    return { lane: 'them', kind: o.score ? (o.score === 'goal' ? 'score goal' : 'score') : 'miss' };
  }
  return null;
}

// How an event reads in the last-event box: the result first (head), then who
// and what (sub). who: the player, where there is one.
function lastLabel(ev) {
  const min = `${Clock.matchMinute(ev.timeMs ?? 0)}'`;
  const def = outcomeDef(ev.type, ev.outcome);
  const nm = (n) => { const p = lineupEntry(S.meta?.lineup, n); return p ? btnName(p.name) : `#${n}`; };
  const opp = themShort();
  const free = ev.fromFree ? ' (free)' : '';
  if (ev.type === 'attack' || ev.type === 'turnover') {
    const who = ev.player != null ? nm(ev.player) : ev.noPlayer ? 'No player' : '';
    const how = howLabel(ev);
    const good = ev.type === 'turnover' ? ev.outcome === 'won' : def.score;
    return { min, who, head: `${def.label}${free}`, sub: `${who || US}${how ? `, ${how.toLowerCase()}` : ''}`, cls: good ? 'score' : def.shot || ev.type === 'turnover' ? 'miss' : 'neutral' };
  }
  if (ev.type === 'kickout') {
    const { contest } = def;
    const won = kickoutWeWon(ev);
    return { min, head: contest === 'out' ? 'Out of play' : `${won ? US : opp} won ${contest}`, sub: `${ev.team === 'ours' ? US : opp} kickout`, cls: won ? 'score' : 'miss' };
  }
  if (ev.type === 'opp_shot') return { min, head: `${def.label}${free}`, sub: `${opp} shot`, cls: 'neutral' };
  if (ev.type === 'opp_score') return { min, head: `${def.label}${ev.delta > 0 ? '' : ' taken off'}`, sub: `${opp} score`, cls: 'neutral' };
  if (ev.type === 'sub') return { min, head: `${nm(ev.player)} on`, sub: `${nm(ev.offPlayer)} off${ev.outcome === 'blood' ? ' (blood)' : ''}`, cls: 'neutral' };
  if (ev.type === 'card') return { min, head: def.label, sub: ev.team === 'ours' ? (ev.player != null ? nm(ev.player) : US) : `${opp}${ev.player != null ? ` #${ev.player}` : ''}`, cls: 'neutral' };
  return { min, head: `${ev.outcome === 'won' ? US : opp} won`, sub: 'Throw-in', cls: ev.outcome === 'won' ? 'score' : 'miss' }; // throw_in
}

// Optional "how" for a turnover: show the buttons in the strip for a few seconds.
function askHow(id) {
  const ev = byId(id);
  if (!ev || !howOptions(ev.type, ev.outcome)) return;
  S.howFor = { id, at: now() };
  renderStrip();
  setTimeout(renderStrip, CONFIG.TO_HOW_WINDOW_MS + 50);
}

// Edit sheet: "No player" for a turnover nobody is credited/blamed for. Sits beside Subs.
function noPlayerChip(ev) {
  if (!howOptions(ev.type, ev.outcome)) return '';
  return `<button class="chip none ${sel(ev.noPlayer)}" data-set-noplayer>No single player</button>`;
}

// "How" buttons in the edit sheet (tap again to clear).
function howButtons(ev, title) {
  const opts = howOptions(ev.type, ev.outcome);
  if (!opts) return '';
  return `<h3>${title} <small class="muted">optional</small></h3><div class="outs${Object.keys(opts).length > 3 ? ' four' : ''}">${HOW_ORDER.filter((k) => opts[k]).map((k) => `<button class="out ${sel(ev.how === k)}" data-set-how="${k}">${opts[k].label}</button>`).join('')}</div>`;
}

function renderStrip() {
  if (!S.meta) return;
  const c = S.meta.clock;
  const t = now();
  const len = Math.max(Clock.halfLengthMs(c.half, MC()), Clock.elapsedMs(c, t));
  const X = (ms) => `${Math.min(100, (ms / len) * 100).toFixed(2)}%`;
  const last = lastActive(S.log);
  const fresh = last && S.recent.find((r) => r.id === last.id);
  let box = '<div class="last empty"><span class="bar"></span><span class="tx"><b>Nothing logged yet</b><small>The last event shows here</small></span></div>';
  const undone = S.undone && t - S.undone.at < CONFIG.REDO_WINDOW_MS ? byId(S.undone.id) : null;
  if (undone?.deleted) {
    // Just undone: say what went, with a way to put it back.
    const l = lastLabel(undone);
    box = `<div class="last undone"><span class="bar"></span><span class="tx"><b>Undone: <s>${esc(l.head)}</s></b><small>${esc(l.min)} ${esc(l.sub)}</small></span>
      <button class="un" id="stripRedo">Redo</button></div>`;
  } else if (last) {
    const l = lastLabel(last);
    // Amber where something looks unfinished or wrong. Never blocks anything.
    const ask = spotAsk();
    const doubt = ask ? 'No spot. Tap the pitch' : noSpot(last) ? 'No spot' : arcDoubt(last, MC());
    const line = ask ? { at: ask.at, ms: CONFIG.SPOT_WINDOW_MS } : fresh ? { at: fresh.at, ms: CONFIG.UNDO_WINDOW_MS } : null;
    const run = line ? `<span class="run" style="--dur:${line.ms}ms;--delay:${line.at - t}ms"></span>` : '';
    box = `<div class="last ${l.cls}"><button class="tap" data-recent="${last.id}" aria-label="${esc(`Fix: ${l.min} ${l.head}, ${l.sub}${doubt ? `. ${doubt}` : ''}`)}"><span class="bar"></span><span class="tx"><b>${esc(l.head)}</b><small>${doubt ? `<em class="amb">${doubt}</em> ` : ''}${ask ? '' : `${esc(l.min)} ${esc(l.sub)}`}</small></span></button>
      <button class="un" id="stripUndo">Undo</button>${run}</div>`;
  }
  const marks = activeEvents(S.log).filter((ev) => ev.half === c.half).map((ev) => {
    const m = stripMark(ev);
    return m ? `<i class="m ${m.lane} ${m.kind}" style="left:${X(ev.timeMs ?? 0)}"></i>` : '';
  }).join('');
  const step = c.half <= 2 ? 5 : 2;
  const ticks = [];
  for (let m = 0; m * 60000 <= len; m += step) ticks.push(`<span class="tk" style="left:${X(m * 60000)}"><b>${m}'</b></span>`);
  const nowMs = Clock.elapsedMs(c, t);
  // Right after any turnover (won, lost, or an attack ending in one), big
  // skippable "how" buttons sit where the timeline is (no logging button
  // moves, nothing waits on them). Won: 3 buttons; lost: 4.
  const hw = S.howFor;
  const opts = hw && last?.id === hw.id && !last.how ? howOptions(last.type, last.outcome) : null;
  if (opts && t - hw.at < CONFIG.TO_HOW_WINDOW_MS) {
    const lost = opts !== TURNOVER_HOW;
    setStrip(`${box}<div class="to-how${lost ? ' lost' : ''}"><span class="q">${lost ? 'How lost?' : 'How?'}<small>optional</small></span>${HOW_ORDER.filter((k) => opts[k]).map((k) => `<button data-to-how="${k}">${opts[k].label}</button>`).join('')}<span class="run" style="--dur:${CONFIG.TO_HOW_WINDOW_MS}ms;--delay:${hw.at - t}ms"></span></div>`);
    return;
  }
  // Attack chains: who won the throw-in. Only at the start of each half:
  // gone after a tap, after anything else is logged, or after 30 s.
  if (S.meta.tracked?.attack_chains && Clock.isRunning(c) && nowMs < CONFIG.THROW_IN_WINDOW_MS
    && !activeEvents(S.log).some((ev) => ev.half === c.half)) { // gone once anything is logged this half
    setStrip(`${box}<div class="to-how"><span class="q">Throw-in<small>optional</small></span><button data-throw-in="won">${esc(US)} won</button><button class="them" data-throw-in="lost">${esc(themShort())} won</button><span></span><span class="run" style="--dur:${CONFIG.THROW_IN_WINDOW_MS}ms;--delay:${-nowMs}ms"></span></div>`);
    clearTimeout(renderStrip.ti);
    renderStrip.ti = setTimeout(renderStrip, CONFIG.THROW_IN_WINDOW_MS - nowMs + 50);
    return;
  }
  setStrip(`${box}<div class="tl"><span class="lab us">${esc(US)}</span><span class="lab them">${esc(themShort())}</span>
    <div class="track"><span class="played" style="width:${X(nowMs)}"></span><span class="axis"></span>${ticks.join('')}${marks}<span class="now" style="left:${X(nowMs)}"></span></div></div>`);
}
function setStrip(html) {
  $('#strip').innerHTML = html;
  // Long names: smaller rather than cut off.
  for (const el of document.querySelectorAll('#strip .tx b, #strip .tx small')) {
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth && size > 11) el.style.fontSize = `${size -= 0.5}px`;
  }
}
// Not while a finger is on it: redrawing a button mid-tap loses the tap.
setInterval(() => { if (S.meta && !$('#live').hidden && !$('#strip').matches(':active')) renderStrip(); }, 5000);

function renderRecent() {
  const t = now();
  S.recent = S.recent.filter((r) => t - r.at < CONFIG.UNDO_WINDOW_MS && byId(r.id) && !byId(r.id).deleted);
  renderStrip();
}

// ---------- dialogs ----------
function openSheet(sheet) {
  if (sheet.kind === 'scorer' && onFinger()) sheet = { ...sheet, at: S.fingerAt };
  if (sheet.kind !== S.sheet?.kind) S.exportFile = null;
  S.sheet = sheet;
  // Load the PDF maker as soon as a report button could be pressed, so the
  // save happens straight away on the tap (iPads refuse a save that comes late).
  if (sheet.kind === 'export' || sheet.kind === 'half' || sheet.kind === 'past') { loadJsPdf().catch(() => {}); loadCrest(); checkNet(); }
  renderSheet();
  if (sheet.scroll) { const l = $('#sheet .ev-list'); if (l) l.scrollTop = sheet.scroll; }
  sheetMovedAt = now();
  const d = $('#sheet');
  if (d.classList.contains('leaving')) { d.classList.remove('leaving'); clearTimeout(closeSheet.t); }
  if (!d.open) { d.showModal(); glide(d); if (sheet.at) fitNames(d); }
}
// Off the live screen the sheet slides away; on it, it shuts at once.
function closeSheet() {
  S.sheet = null;
  const d = $('#sheet');
  if (!d.open) return;
  sheetMovedAt = now();
  if (document.body.classList.contains('live-on') || matchMedia('(prefers-reduced-motion: reduce)').matches) { d.close(); return; }
  d.classList.add('leaving');
  const done = () => { clearTimeout(closeSheet.t); d.removeEventListener('animationend', onEnd); if (!d.classList.contains('leaving')) return; d.classList.remove('leaving'); if (!S.sheet) d.close(); };
  const onEnd = (e) => { if (e.target === d) done(); };
  d.addEventListener('animationend', onEnd);
  clearTimeout(closeSheet.t);
  closeSheet.t = setTimeout(done, 250); // backup if the animation never reports back
}

function eventLine(ev, nums, misfits = []) {
  const miss = missingDetails(ev, S.meta.tracked);
  const warn = [miss.length ? `missing ${miss.join(', ')}` : '', misfits.includes(ev.id) ? 'does not fit the other subs' : ''].filter(Boolean).join(', ');
  const parts = [`${Clock.halfLabel(ev.half).replace(' half', '')} ${Clock.matchMinute(ev.timeMs)}'`, describe(ev, names())];
  if (ev.type === 'sub') parts.push(`${playerText(ev.player)} on, ${playerText(ev.offPlayer)} off`);
  else if (ev.player) parts.push(playerText(ev.player));
  if (nums.get(ev.id)) parts.push(`attack ${nums.get(ev.id)}`);
  if (ev.type === 'attack' && S.meta.tracked?.attack_chains) {
    const st = attackStarts(S.log).get(ev.id); // ~100 events: cheap enough per row
    if (st) parts.push(st === 'unknown' ? 'start not logged' : `from ${CHAIN_STARTS.find((c) => c.id === st).label.toLowerCase()}`);
  }
  return `<button class="ev-row" data-edit="${ev.id}"><span>${esc(parts.join(' · '))}</span>${warn ? `<em class="warn">${esc(warn)}</em>` : ''}</button>`;
}

// "Not confident" toggles: one row per stat, one button per half.
function flagsHtml(halves) {
  const u = S.meta.unreliable ?? {};
  const short = (h) => Clock.halfLabel(h).replace(' half', '');
  return `<details class="flags" ${Object.keys(u).length ? 'open' : ''}><summary>Not confident about a stat?</summary>
    <p class="muted small">Flagged stats stay in the file, marked so the laptop script leaves them out of trends.</p>
    <div class="flag-grid">${flaggableStats(S.meta.tracked).map((st) => `<span>${esc(st.label)}</span>${halves.map((h) => `<button class="flag ${isFlagged(u, st.id, h) ? 'on' : ''}" data-flag="${st.id}:${h}">${isFlagged(u, st.id, h) ? '⚠ ' : ''}${short(h)}</button>`).join('')}`).join('')}</div>
  </details>`;
}

// Who was on when it was logged: One board can still be asking after a later sub.
const askField = (ev) => fieldState(S.meta.lineup ?? [], S.log.filter((e) => e.seq <= ev.seq));
// The player question after a result: its words and its player buttons.
function scorerAsk(ev) {
  const lineup = S.meta?.lineup ?? [];
  const mark = cardMarker();
  const chip = (n, p) => `<button class="chip ${p ? 'named' : ''} ${mark(n, p?.playerId)}" data-scorer="${n}" ${offAttr(mark(n, p?.playerId))}>${p ? nameTag(p) : `${n}${cardMarks('ours', n)}`}</button>`;
  const slots = lineup.length ? askField(ev).slots : null;
  const rows = FORMATION_ROWS.map((r) => `<div class="frow">${r.map((i) => (slots ? (slots[i - 1] ? chip(slots[i - 1].number, slots[i - 1]) : '<span class="chip empty"></span>') : chip(i))).join('')}</div>`).join('');
  const def = outcomeDef(ev.type, ev.outcome);
  const what = def.label.toLowerCase();
  const noun = ev.type === 'turnover' ? 'turnover' : def.score ? 'score' : def.shot ? 'shot' : 'attack';
  const ask = ev.type === 'turnover' ? (ev.outcome === 'won' ? 'Who won the ball back?' : 'Who lost the ball?')
    : def.score ? `Who scored the ${esc(what)}?` : def.shot ? `Who took the shot? (${esc(what)})` : 'Who had the ball? (turnover)';
  // Turnovers: "No single player" is a real answer (their stray kick, a
  // free, a miskick out). Plain button; the How? strip follows, same as
  // after picking a player (JJ 2026-12-23).
  const none = howOptions(ev.type, ev.outcome) ? '<button data-scorer-none>No single player</button>' : '';
  return { ask, noun, none, rows, chip };
}
// It is a sheet, or on One board it takes the panel's place.
function askScorer(id) {
  if (!isBoard()) { openSheet({ kind: 'scorer', id }); return; }
  S.asking = { id };
  render();
}
const scorerId = () => (S.sheet ? (S.sheet.kind === 'scorer' ? S.sheet.id : null) : S.asking?.id ?? null);
function closeScorer() {
  if (S.asking) { S.asking = null; render(); } else closeSheet();
}
// Unsure: the event stays as it is, with no player.
function skipScorer() { const id = scorerId(); closeScorer(); if (id) askHow(id); }

function renderSheet() {
  renderSheetBody();
  placeWho();
  $('#sheet').setAttribute('aria-label', $('#sheet h2')?.textContent ?? '');
  fitNames($('#sheet'));
  glide($('#sheet'));
}

function renderSheetBody() {
  const d = $('#sheet');
  const sh = S.sheet;
  const nums = attackNumbers(S.log);
  if (sh.kind === 'edit') {
    const ev = byId(sh.id);
    const o = EVENT_TYPES[ev.type].outcomes;
    let body = '';
    if (ev.type === 'attack') {
      body = `<div class="outs wrap">${Object.entries(o).map(([k, v]) => `<button class="out ${sel(ev.outcome === k)}" data-set-outcome="${k}">${v.label}</button>`).join('')}</div>
        ${ev.outcome === 'turnover' ? howButtons(ev, 'How was it lost?') : ''}
        <h3>Player</h3>${editPlayerChips(ev)}
        ${isShot(ev) ? `<label class="toggle inline"><input type="checkbox" data-set-free ${ev.fromFree ? 'checked' : ''}><span>From a free</span></label>` : ''}`;
    } else if (ev.type === 'opp_shot') {
      body = `<div class="outs wrap">${Object.entries(o).map(([k, v]) => `<button class="out ${sel(ev.outcome === k)}" data-set-opp-shot="${k}">${v.label}</button>`).join('')}</div>
        <label class="toggle inline"><input type="checkbox" data-set-free ${ev.fromFree ? 'checked' : ''}><span>From a free</span></label>`;
    } else if (ev.type === 'kickout') {
      body = kickoutButtons('data-set-ko', ev);
    } else if (ev.type === 'sub') {
      body = subPickers(ev);
    } else if (ev.type === 'turnover') {
      body = `<div class="outs two">${Object.entries(o).map(([k, v]) => `<button class="out ${sel(ev.outcome === k)}" data-set-to="${k}">${v.label}</button>`).join('')}</div>
        ${howButtons(ev, ev.outcome === 'won' ? 'How was it won?' : 'How was it lost?')}
        <h3>Player</h3>${editPlayerChips(ev)}`;
    } else if (ev.type === 'throw_in') {
      body = `<div class="outs two"><button class="out ${ev.outcome === 'won' ? 'on' : ''}" data-set-throw="won">${esc(US)} won</button><button class="out ${ev.outcome === 'lost' ? 'on' : ''}" data-set-throw="lost">${esc(them())} won</button></div>`;
    } else if (ev.type === 'card') {
      body = `${cardColourButtons(ev.outcome, 'data-set-card')}
        <h3>Player</h3>${ev.team === 'ours' ? editPlayerChips(ev) : oppNumberChips(ev.player, 'data-set-player')}`;
    }
    const canMove = ev.type === 'attack' || ev.type === 'kickout' || ev.type === 'opp_shot';
    d.innerHTML = `<h2>${esc(describe(ev, names()))}</h2>
      <p class="muted">${esc(Clock.halfLabel(ev.half))}${nums.get(ev.id) ? ` · attack ${nums.get(ev.id)}` : ''}${ev.x == null && canMove ? ' · no spot yet' : ''}</p>
      ${whenRow(ev)}
      ${body}
      <div class="row end">
        ${canMove ? '<button data-move>Move spot</button>' : ''}
        <button class="danger" data-delete>Delete</button>
        <button class="primary" data-close>Done</button>
      </div>`;
  } else if (sh.kind === 'events') {
    const evs = sortEvents(activeEvents(S.log)).reverse();
    const { misfits } = fieldState(S.meta.lineup, S.log);
    d.innerHTML = `${S.fixing ? `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>v ${esc(them())}: events (${evs.length})</h2></div>` : `<h2>Events (${evs.length})</h2>`}<p class="muted">Tap any event to fix or delete it.${S.fixing ? ' Changes are saved as you make them.' : ''}</p>
      <div class="ev-list">${evs.map((ev) => eventLine(ev, nums, misfits)).join('') || '<p class="muted">Nothing logged yet.</p>'}</div>
      <div class="row end"><button class="primary" data-close>Close</button></div>`;
  } else if (sh.kind === 'half') {
    const c = S.meta.clock;
    const { misfits } = fieldState(S.meta.lineup, S.log);
    const gaps = sortEvents(activeEvents(S.log)).filter((ev) => misfits.includes(ev.id) || (ev.half === c.half && missingDetails(ev, S.meta.tracked).length));
    // Forgot to pause at the whistle? The half's length feeds sin-bin times and reports.
    const ran = Clock.elapsedMs(c, now());
    const long = ran > Clock.halfLengthMs(c.half, MC()) + 8 * 60000;
    d.innerHTML = `<h2>End of ${esc(Clock.halfLabel(c.half))}</h2>
      ${long ? `<p class="warn">The clock says this half ran ${Clock.formatDuration(ran)}. If it was left running after the whistle, Cancel, then tap the clock time to set it right first.</p>` : ''}
      ${gaps.length ? `<p>${gaps.length} event${gaps.length > 1 ? 's' : ''} to check. Tap to fix, or carry on.</p><div class="ev-list gaps">${gaps.map((ev) => eventLine(ev, nums, misfits)).join('')}</div>` : '<p>No missing details. ✓</p>'}
      ${c.half === 1 ? `<div class="export-list"><button class="${S.exportFile?.kind === 'half' ? 'on' : ''}" data-pick-file="half"><b>Half-time report</b><small>PDF for the manager</small></button></div>${S.exportFile ? saveBoxHtml() : ''}` : ''}
      ${flagsHtml([c.half])}
      <label class="toggle inline"><input type="checkbox" id="flipNext" ${sh.noFlip ? '' : 'checked'}><span>Flip ends for the next half</span></label>
      <div class="row end"><button data-close>Cancel</button>${c.half >= 2 ? '<button class="danger" data-end-match>End match (full time)</button>' : ''}${c.half < Clock.HALVES.length ? `<button class="primary" data-confirm-half>Go to ${esc(Clock.halfLabel(c.half + 1))}</button>` : ''}</div>`;
  } else if (sh.kind === 'card') {
    const ready = sh.colour && (sh.team === 'theirs' || sh.player != null);
    d.innerHTML = `<h2>Card</h2>${stoppedNote()}
      <div class="seg"><button data-card-team="ours" class="${sel(sh.team === 'ours')}">${tdot('us')}${US}</button><button data-card-team="theirs" class="${sel(sh.team === 'theirs')}">${tdot('them')}${esc(themShort())}</button></div>
      ${cardColourButtons(sh.colour, 'data-card-colour')}
      <h3>${sh.team === 'ours' ? 'Who?' : 'Who? (optional)'}</h3>
      ${sh.team === 'ours' ? onFieldChips(sh.player) : oppNumberChips(sh.player, 'data-card-player')}
      <p class="muted small">Black = ${CONFIG.SIN_BIN_MIN} min sin bin. Red = off for the rest of the match. A 2nd yellow: log a red.</p>
      <div class="row end"><button data-close>Cancel</button><button class="primary" data-card-log ${ready && Clock.isRunning(S.meta.clock) ? '' : 'disabled'}>Log card</button></div>`;
  } else if (sh.kind === 'opp') {
    d.innerHTML = `<h2>${esc(them())} scored</h2>${stoppedNote()}
      <div class="outs opp-big${Clock.isRunning(S.meta.clock) ? '' : ' stopped'}">
        <button class="out score" data-opp="point" data-delta="1">Point</button>
        <button class="out score" data-opp="two_point" data-delta="1">2-pointer</button>
        <button class="out score" data-opp="goal" data-delta="1">Goal</button>
      </div>
      <h3>Correct a mistake</h3>
      <div class="row"><button data-opp="point" data-delta="-1">Take off 1 point</button><button data-opp="two_point" data-delta="-1">Take off a 2-pointer</button><button data-opp="goal" data-delta="-1">Take off a goal</button></div>
      <div class="row end"><button data-close>Cancel</button></div>`;
  } else if (sh.kind === 'squad') {
    const rows = sortSquad(S.squad).map((p) => `<div class="sq-row">
      <input type="number" inputmode="numeric" data-sq="${esc(p.id)}" data-field="number" value="${p.number ?? ''}" placeholder="No." aria-label="Usual number">
      <input data-sq="${esc(p.id)}" data-field="name" value="${esc(p.name)}" aria-label="Name">
      ${tagButtons(p.id, positionTags(p.position))}
      <button class="small ${sh.armed === p.id ? 'danger' : ''}" data-sq-del="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">${sh.armed === p.id ? 'Tap again' : 'Remove'}</button></div>`).join('');
    const known = new Set(S.squad.map((p) => p.name.toLowerCase()));
    const fresh = (sh.adding ?? []).filter((p) => !known.has(p.name.toLowerCase()));
    const old = (sh.adding?.length ?? 0) - fresh.length;
    const s = (n) => `${n} player${n === 1 ? '' : 's'}`;
    const ask = sh.adding ? `<div class="sq-ask"><p><b>${fresh.length ? `Add ${s(fresh.length)}?` : `Update ${s(old)} already on the list?`}</b>${fresh.length && old ? ` ${old} more ${old === 1 ? 'is' : 'are'} already on the list and will be updated.` : ''}<br>
        <span class="muted small">${esc(sh.adding.slice(0, 4).map((p) => [p.number, p.name, p.position].filter(Boolean).join(' ')).join(', '))}${sh.adding.length > 4 ? '…' : ''}</span></p>
        <button data-sq-add-no>Cancel</button><button class="primary" data-sq-add-yes>${fresh.length ? `Add ${s(fresh.length)}` : `Update ${s(old)}`}</button></div>` : '';
    d.innerHTML = `<div class="sheet-head"><h2>Team list (${S.squad.length})</h2><button class="primary push-right" data-close>Done</button></div>
      <p class="muted small">Everyone who could play. Usual number is optional. Tap GK, DEF, MID or FOR for where they play (more than one is fine). You pick the match-day team when you set up a match.</p>
      <p id="sqMsg" class="amber" role="status">${esc(sh.msg ?? '')}</p>
      <div class="sq-list">${rows || '<p class="muted">No players yet.</p>'}</div>
      ${ask || `<h3>Add players</h3>
      <p class="muted small">One per line, like <b>14, Sean Murphy, MID FOR</b> (number and position optional). You can paste columns straight from Excel.</p>
      <textarea id="sqPaste" rows="2" placeholder="14, Sean Murphy, MID FOR" aria-label="Players to add">${esc(sh.text ?? '')}</textarea>
      <div class="row">
        <button class="primary" data-sq-add>Add to list</button>
        <label class="filebtn">Import file<input type="file" id="sqFile" accept=".csv,.txt,text/csv,text/plain" hidden></label>
        <button data-sq-export>Export list</button>
      </div>`}`;
  } else if (sh.kind === 'scorer') {
    const { ask, noun, none, rows, chip } = scorerAsk(byId(sh.id));
    if (sh.at) {
      const lineup = S.meta?.lineup ?? [];
      const subs = lineup.length ? askField(byId(sh.id)).bench.map((p) => chip(p.number, p)) : Array.from({ length: CONFIG.PLAYER_NUMBERS.max - 15 }, (_, i) => chip(i + 16));
      d.innerHTML = whoHtml({ ask, rows, bench: subs.join(''), subs: sh.subs, none, noun });
      return;
    }
    d.innerHTML = `<h2>${ask}</h2>
      <p class="muted">Players on the pitch now. <b>Unsure</b> = someone did, but you don't know who: kept and listed at half time to fix.</p>
      <div class="formation scorer-pick">${rows}</div>
      <div class="row end"><button class="danger" data-scorer-cancel>Cancel ${noun}</button>${none}<button data-scorer-skip>Unsure</button></div>`;
  } else if (sh.kind === 'list') {
    const title = sh.id === 'venue' ? 'Venues' : 'Opposition teams';
    d.innerHTML = `<h2>${title} (${S.lists[sh.id].length})</h2>
      <p class="muted">Remove takes two taps, so nothing goes by accident. Add new names by typing them in the box on the match screen.</p>
      <div class="list-edit">${S.lists[sh.id].map((x) => `<div class="le-row"><span>${esc(x)}</span><button class="small ${sh.armed === x ? 'danger' : ''}" data-list-del="${esc(x)}">${sh.armed === x ? 'Tap again to remove' : 'Remove'}</button></div>`).join('') || '<p class="muted">Empty.</p>'}</div>
      <div class="row end"><button class="primary" data-close>Done</button></div>`;
  } else if (sh.kind === 'past') {
    d.innerHTML = pastSheetHtml();
  } else if (sh.kind === 'replace') {
    d.innerHTML = replaceHtml(sh.list);
  } else if (sh.kind === 'past-details') {
    d.innerHTML = detailsSheetHtml();
  } else if (sh.kind === 'spot') {
    const ev = byId(sh.id);
    d.innerHTML = `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>${esc(describe(ev, names()))}</h2></div><p class="muted">Tap where it was. ${US} attack →</p><div id="spotPitch"></div>`;
    drawSpotPitch(ev);
  } else if (sh.kind === 'clock') {
    const c = S.meta.clock;
    // Labels follow the countdown on screen; each button shows what the clock will read.
    const adj = (ms, label) => `<button data-nudge="${ms}"><b>${label}</b><small data-preview="${ms}">${clockAfter(ms)}</small></button>`;
    d.innerHTML = `<h2>Adjust the clock</h2>
      <p class="muted">Match it to the referee. ${Clock.isRunning(c) ? 'The clock keeps running while you adjust.' : 'The clock is stopped.'}</p>
      <div class="clock-adjust">
        ${adj(60000, '−1 min')}${adj(10000, '−10 s')}
        <div class="now"><small>${esc(Clock.halfLabel(c.half))}</small><b id="sheetClock">${Clock.formatCountdown(Clock.elapsedMs(c, now()), c.half, MC())}</b></div>
        ${adj(-10000, '+10 s')}${adj(-60000, '+1 min')}
      </div>
      <div class="row end">${canGoBack() ? `<button class="push-left" data-half-back>Back to ${esc(Clock.halfLabel(c.half - 1))}</button>` : ''}<button class="primary" data-close>Done</button></div>`;
  } else if (sh.kind === 'help') {
    d.innerHTML = helpHtml();
  } else if (sh.kind === 'layout') {
    d.innerHTML = layoutChoice();
  } else if (sh.kind === 'export') {
    const pick = (kind, title, sub) => `<button class="${S.exportFile?.kind === kind ? 'on' : ''}" data-pick-file="${kind}"><b>${title}</b><small>${sub}</small></button>`;
    // Back button at the top too (JJ, 2026-12-13: needed a way out of Export).
    d.innerHTML = `<div class="sheet-head"><button class="back" data-close>‹ Back to match</button><h2>Export</h2></div>
      <p class="muted">1. Pick a file. 2. <b>Open</b> the report here, or <b>Save file</b> to keep or send it.</p>
      <div class="export-list four">
        ${pick('half', 'Half-time report', 'PDF, 1st half')}
        ${pick('full', 'Full-time report', 'PDF, whole match')}
        ${pick('phone', 'Phone version', 'PDF, tall pages for a phone')}
        ${pick('zip', 'Full match data', '.zip for the laptop and backup')}
      </div>
      ${saveBoxHtml()}
      <div class="folds">${notesBoxHtml(S.meta.notes)}${flagsHtml(statsHalves())}</div>
      <p class="muted">${S.meta.exportedAt ? `Match data last saved ${new Date(S.meta.exportedAt).toLocaleTimeString()}${isBackedUp(S.meta) ? '.' : ', but it has changed since.'}` : 'Match data not saved yet.'}</p>
      <div class="row end"><button class="push-left" data-to-menu>Main menu (match stays open)</button><button data-close>Cancel</button></div>`;
  }
}

// What each button means, so every game is logged the same way (JJ, 2026-12-13).
function helpHtml() {
  const t = esc(themShort());
  const board = isBoard();
  const sw = (cls, label) => `<span class="hb ${cls}">${label}</span>`;
  return `<div class="sheet-head"><button class="back" data-close>‹ Back</button><h2>What each button means</h2><button class="push-right" data-open-layout>Match screen: ${LAYOUTS[getLayout()].label}</button></div>
    <div class="help-cols"><div>
    <h3>Attack</h3>
    <p>Starts when ${US} carry or kick the ball past <b>our own ${CONFIG.ATTACK_START_LINE_M}</b> in possession. Recycling back out is the same attack. Ends on a <b>shot</b> or a <b>turnover</b>. A foul won does <b>not</b> end it.</p>
    <h3>Shots</h3>
    <p>${sw('score', 'Point')} ${sw('score', '2-pointer')} ${sw('score', 'Goal')} = scored. 2-pointer = from outside the ${CONFIG.TWO_POINT_ARC_M} m arc.</p>
    <p>${sw('miss', 'Wide')} missed the posts. ${sw('miss', board ? 'Short' : 'Dropped short')} fell short / caught by the keeper. ${sw('miss', 'Blocked')} blocked or saved.</p>
    <p>Tick <b>From a free</b> for frees, penalties, 45s and marks.</p>
    <h3>Turnovers</h3>
    <p>${sw('neutral', 'Turnover')}${board ? '' : ' <b>grey</b>'}: our attack ended because we lost the ball. Ends the attack.</p>
    <p>${sw(board ? 'neutral' : 'score', 'T/O won')}${board ? '' : ' <b>green</b>'}: we won the ball back from ${t} in open play (tackle, interception, loose ball). Not kickouts.</p>
    <p>${sw(board ? 'neutral' : 'miss', 'T/O lost')}${board ? '' : ' <b>red</b>'}: we lost the ball <b>before</b> an attack started (inside our own ${CONFIG.ATTACK_START_LINE_M}). Never for a lost attack, or it counts twice.</p>
    <p class="muted">A free given away in possession is a turnover. Don't know who? <b>Unsure</b>. Nobody to credit (stray kick, free, miskick out)? <b>No single player</b>. After a player, optional <b>How?</b> buttons show for ${CONFIG.TO_HOW_WINDOW_MS / 1000} s.</p>
    </div><div>
    <h3>Kickouts</h3>
    <p>Tap where it landed, then who won it.</p>
    <p><b>Clean</b>: caught or picked up uncontested. A mark = won clean.<br><b>Break</b>: contested, it breaks loose; whoever gets the ground ball wins it.<br><b>Out of play</b>: lost for the kicker.<br>Free won off the kickout = <b>break</b>, won by the team given the free.<br>Two kickouts in a row by one team: the second needs a second tap (stops double logs).</p>
    <h3>${t} shots</h3>
    <p>Tap where they shot from, then the outcome. No player. Scores go on their score automatically.${board ? '' : ' Tap their score card to jump to this tab.'}</p>
    <h3>Cards</h3>
    <p>Yellow: noted. Black: ${CONFIG.SIN_BIN_MIN} min sin bin, the player is marked off. Red: off for the rest of the match. A 2nd yellow: log a red.</p>
    <h3>Clock</h3>
    <p>Nothing logs while the clock is stopped. Tap the time to nudge it to the referee's watch, or to go back if Next half was tapped by mistake.</p>
    ${S.meta?.tracked?.attack_chains ? `<h3>Attack chains</h3><p>An attack starts from the last ball ${US} won. Log each ${sw(board ? 'neutral' : 'score', 'T/O won')} <b>before</b> its attack, or it shows "start not logged".</p>` : ''}
    </div></div>
    <div class="row end"><button class="primary" data-close>Done</button></div>`;
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Club crest for the PDF header, as a data URL (loaded with jsPDF).
let crestLoading = null;
function loadCrest() {
  crestLoading ??= fetch('icons/crest.png').then((r) => r.blob()).then((b) => new Promise((res) => {
    const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(b);
  })).catch(() => null);
  return crestLoading;
}

// jsPDF is big, so it's only loaded the first time a report is made.
let jsPdfLoading = null;
function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  jsPdfLoading ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'vendor/jspdf/jspdf.umd.min.js';
    tag.onload = () => resolve(window.jspdf.jsPDF);
    tag.onerror = () => { jsPdfLoading = null; reject(new Error('Could not load the PDF maker')); };
    document.head.appendChild(tag);
  });
  return jsPdfLoading;
}

// Saving is two taps on purpose: tap 1 makes the file, tap 2 saves it.
// iPads only open the save/share menu straight from a tap, so the file
// must be ready before that tap.
const FILE_LABELS = { half: 'Half-time report', full: 'Full-time report', phone: 'Phone version', zip: 'Full match data' };

// The match being exported: the past match open in the list, else the live one.
const exportCtx = () => (S.sheet?.kind === 'past' && S.past ? S.past : { meta: S.meta, log: S.log });

function matchSlug(meta) {
  return `${meta.date}_${(meta.opposition || 'match').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
}

async function prepareFile(kind) {
  S.exportFile = { kind, status: 'making' };
  renderSheet();
  try {
    let name; let data; let type;
    const ctx = exportCtx();
    // When the data was gathered, not when it is saved: anything logged in between isn't in the file.
    const builtAt = Math.max(now(), ctx.meta.changedAt ?? 0);
    if (kind === 'zip') {
      const slug = matchSlug(ctx.meta);
      // Saved at full time before "End match": count the half being played too.
      const c = ctx.meta.clock;
      const played = c && ctx.meta.status === 'live' ? { ...(c.played ?? {}), [c.half]: Clock.elapsedMs(c, now()) } : (c?.played ?? {});
      const meta = { ...ctx.meta, exportedAt: builtAt, clock: { ...c, played } };
      data = zipFiles([
        { name: `${slug}_events.csv`, text: eventsToCsv(ctx.log, matchConfig(ctx.meta), ctx.meta.lineup ?? [], played, ctx.meta.unreliable) },
        { name: `${slug}_header.json`, text: JSON.stringify(matchHeader(meta), null, 2) },
      ]);
      name = `${slug}_match.zip`; type = 'application/zip';
    } else {
      const JsPDF = await loadJsPdf();
      data = makeReportPdf(JsPDF, ctx.meta, ctx.log, kind, CONFIG, await loadCrest()).output('arraybuffer');
      name = reportFileName(ctx.meta, kind, CONFIG); type = 'application/pdf';
    }
    if (S.exportFile?.kind !== kind) return; // picked something else meanwhile
    S.exportFile = { kind, status: 'ready', name, data, type, builtAt, matchId: ctx.meta.id };
  } catch (err) {
    console.error(err);
    S.exportFile = { kind, status: 'error', message: err.message };
  }
  if (S.sheet) renderSheet();
}

// Internet check for sending files (WhatsApp, Mail) (JJ, 2026-12-15). The iPad's
// own "online" can be wrong with weak signal, so really reach the server: a HEAD
// request skips the offline copy. Any answer means online.
S.net = 'unknown';
async function checkNet() {
  let state = 'offline';
  if (navigator.onLine !== false) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    try { await fetch(`manifest.webmanifest?net=${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: ctl.signal }); state = 'online'; } catch { /* offline */ }
    clearTimeout(t);
  }
  if (state !== S.net) { S.net = state; if (S.sheet?.kind === 'export' || S.sheet?.kind === 'past') renderSheet(); }
}
addEventListener('online', checkNet);
addEventListener('offline', checkNet);
const netWarnHtml = () => (S.net === 'offline'
  ? '<span class="warn net-warn"><b>No internet:</b> WhatsApp and Mail won\'t send yet. Save to Files still works.</span>' : '');

// The no-internet line takes the place of the save box's small note.
function saveBoxHtml() {
  const f = S.exportFile;
  if (!f) return `<div class="save-box muted">${S.net === 'offline' ? netWarnHtml() : 'Nothing picked yet.'}</div>`;
  const label = FILE_LABELS[f.kind];
  if (f.status === 'making') return `<div class="save-box muted making">Making the ${label.toLowerCase()}…</div>`;
  if (f.status === 'error') return `<div class="save-box bad">Could not make the ${label.toLowerCase()}: ${esc(f.message)}</div>`;
  const note = {
    ready: '<b>Save file</b> opens the iPad save menu: pick <b>Save to Files</b> (iCloud Drive or OneDrive), AirDrop, Mail…',
    saved: '✓ Saved. Pick another file above, or Close.',
    downloaded: '✓ Sent to your Downloads folder.',
    cancelled: 'Not saved (menu closed). Tap Save file to try again.',
    failed: `Not saved: ${esc(f.message ?? '')}. Tap Save file to try again.`,
  }[f.status];
  return `<div class="save-box ${f.status === 'saved' || f.status === 'downloaded' ? 'good' : ''}">
    <div class="save-name">${esc(f.name)}</div>
    <div class="row">${f.kind === 'zip' ? '' : '<button class="primary big" data-open-file>Open</button>'}
    <button class="${f.kind === 'zip' ? 'primary ' : ''}big" data-save-file>Save file…</button></div>
    <small>${S.net === 'offline' && f.status !== 'saved' && f.status !== 'downloaded' ? netWarnHtml() : note}</small></div>`;
}

function markSaved(f, status) {
  f.status = status;
  if (f.kind !== 'zip') return;
  if (S.past?.meta.id === f.matchId) { S.past.meta = { ...S.past.meta, exportedAt: f.builtAt }; saveMatch(S.past.meta); }
  else if (S.meta?.id === f.matchId) { S.meta = { ...S.meta, exportedAt: f.builtAt }; saveMeta(); }
}

// Must run straight from the tap (no waiting before navigator.share).
function saveFile() {
  const f = S.exportFile;
  if (!f?.data) return;
  const file = new File([f.data], f.name, { type: f.type });
  const touch = navigator.maxTouchPoints > 0; // iPad: share menu; laptop: normal download
  if (touch && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] })
      .then(() => markSaved(f, 'saved'))
      .catch((err) => {
        if (err.name === 'AbortError') f.status = 'cancelled';
        else if (err.name === 'NotAllowedError') return fallbackDownload(f);
        else { f.status = 'failed'; f.message = err.message; }
      })
      .finally(() => S.sheet && renderSheet());
    return;
  }
  fallbackDownload(f);
}

async function fallbackDownload(f) {
  try { await download(f.name, f.data, f.type); markSaved(f, 'downloaded'); }
  catch (err) { f.status = 'failed'; f.message = err.message; }
  if (S.sheet) renderSheet();
}

// ---------- one click handler for the whole app ----------
let lastLogTap = { key: '', at: 0 };
let flipArmed = 0;
let lastUndoAt = 0; // a double tap on Undo must not hit the Redo that takes its place

// A quick second tap in the same place, just after a sheet opened or shut, was
// meant for what was there before. Swallow it, on the pitch too.
let sheetMovedAt = 0;
let lastDown = { x: -99, y: -99, panel: false };
let strayTap = false;
document.addEventListener('pointerdown', (e) => {
  strayTap = !!S.meta && !$('#live').hidden && now() - sheetMovedAt < CONFIG.DOUBLE_TAP_MS && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 30;
  lastDown = { x: e.clientX, y: e.clientY, panel: !!e.target.closest?.('#panelBody') };
  if (strayTap) e.stopPropagation();
}, true);
document.addEventListener('click', (e) => {
  if (!strayTap) return;
  strayTap = false;
  e.stopPropagation();
  e.preventDefault();
}, true);

// For a button that needs a second tap: the first one only changes its words.
// A double tap is still one tap.
function secondTap(b, text) {
  const at = Number(b.dataset.armed ?? 0);
  if (at) return now() - at >= CONFIG.DOUBLE_TAP_MS;
  b.dataset.armed = String(now());
  b.textContent = text;
  return false;
}
const halfLeftMs = () => Clock.halfLengthMs(S.meta.clock.half, MC()) - Clock.elapsedMs(S.meta.clock, now());

// "Next half" by mistake: it can be taken back until something is logged in the new half.
function canGoBack() {
  const c = S.meta.clock;
  return S.meta.prevHalf?.clock.half === c.half - 1 && !activeEvents(S.log).some((e) => e.half === c.half);
}

// Second kickout in a row by one team: first tap warns, a tap within this time logs it.
let koRepeatArmed = { team: '', at: 0 };
const KO_REPEAT_CONFIRM_MS = 6000;
// Shot spot at the wrong end: flip it and say so.
function fixShotSpot(p, team) {
  const f = shotSpotFix(p.x, p.y, team);
  if (f.flipped) { banner('That spot was in their own half, so it was moved to the other end. Edit it if wrong.', 5000); }
  return { x: f.x, y: f.y };
}
// Undo: gone from the numbers, with Redo offered for a few seconds.
function undoEvent(id) {
  S.undone = { id, at: now() };
  if (S.autoTab?.id === id) { S.mode = S.autoTab.from; S.autoTab = null; }
  removeEvent(id);
  setTimeout(renderStrip, CONFIG.REDO_WINDOW_MS + 50);
}
// Done in the edit sheet goes back to the list it was opened from.
function backToList() {
  const back = S.sheet?.kind === 'edit' ? S.sheet.back : null;
  if (back) openSheet(back); else closeSheet();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, tr[data-profile], tr[data-past]');
  if (!b) return;
  if (handleSetupClick(b)) return;
  if (handleHomeClick(b)) return;
  if (!S.meta) return;
  const d = b.dataset;
  if (S.fixing && handleFixClick(d)) return;
  if (isBoard() && b.closest('#panelBody') && now() - panelAt < CONFIG.DOUBLE_TAP_MS) return;
  // The player sheet belongs to the event just logged; any other button ends a spot job.
  const answers = S.asking && !S.sheet && !!b.closest('.b-ask');
  if (S.sheet?.kind !== 'scorer' && !answers) endSpotJobs();
  const inSheet = !!b.closest('#sheet');
  const editing = inSheet && S.sheet?.kind === 'edit' ? byId(S.sheet.id) : null;
  // Nothing is logged while the clock is stopped (corrections to their score are fine).
  const logs = d.attack || d.oppshot || d.to || d.ko || (d.opp && Number(d.delta) > 0) || (d.fieldPlayer && S.subMode?.onId) || d.cardLog !== undefined;
  if (logs && !Clock.isRunning(S.meta.clock)) { clockReminder(); return; }
  // A double tap on a logging button must not log twice (found in testing).
  if (logs) {
    const key = `${b.id}|${JSON.stringify(d)}`;
    if (key === lastLogTap.key && now() - lastLogTap.at < CONFIG.DOUBLE_TAP_MS) return;
    lastLogTap = { key, at: now() };
    if (onFinger()) { const r = b.getBoundingClientRect(); S.fingerAt = b.closest('#fingerBlock') ? S.finger : { py: r.top + r.height / 2 }; }
  }

  // The player sheet opens under the finger: a double tap must not pick someone.
  if (S.sheet?.kind === 'scorer' && now() - lastLogTap.at < CONFIG.DOUBLE_TAP_MS) return;

  if (d.moveCancel !== undefined) return; // endSpotJobs has done it
  if (d.fingerClose !== undefined) { closeFinger(); render(); return; }
  if (d.fingerKind) { S.finger = { ...S.finger, kind: d.fingerKind, picked: true }; render(); return; }
  if (d.fingerNospot !== undefined) { S.pending = blankPending(); const r = b.getBoundingClientRect(); openFinger({ py: r.top + r.height / 2 }); return; }
  if (d.mode) {
    S.autoTab = null;
    if (d.mode === S.mode) return; // already here: keep the player and spot picked
    // Tiny slide of the buttons panel so the switch isn't a hard cut (taps still work during it).
    const order = tabs().map(([k]) => k);
    const dir = order.indexOf(d.mode) >= order.indexOf(S.mode) ? 1 : -1;
    S.mode = d.mode; S.pending = blankPending(); render();
    $('#panelBody').style.setProperty('--dx', `${dir * 14}px`);
    replay($('#panelBody'), 'tab-in'); // the pitch just swaps (JJ: a fade there flashed)
  }
  else if (d.subs !== undefined) { if (S.sheet) { S.sheet.subs = !S.sheet.subs; renderSheet(); } else if (S.asking) { S.asking.subs = !S.asking.subs; render(); } else { S.showSubs = !S.showSubs; render(); } }
  else if (d.subStart !== undefined) { S.subMode = { onId: null, blood: false }; render(); }
  else if (d.subOn) { S.subMode = { ...S.subMode, onId: d.subOn }; render(); }
  else if (d.subCancel !== undefined) { S.subMode = null; render(); }
  else if (d.flag) { const [stat, half] = d.flag.split(':'); S.meta = { ...S.meta, unreliable: toggleFlag(S.meta.unreliable, stat, half) }; saveChange(); renderSheet(); renderStatsView(); }
  else if (b.id === 'idleNudge') { S.lastActivity = now(); $('#idleNudge').hidden = true; }
  else if (d.cardStart !== undefined) openSheet({ kind: 'card', team: 'ours', colour: null, player: null });
  else if (S.sheet?.kind === 'card' && d.cardTeam) { S.sheet = { ...S.sheet, team: d.cardTeam, player: null }; renderSheet(); }
  else if (S.sheet?.kind === 'card' && d.cardColour) { S.sheet.colour = d.cardColour; renderSheet(); }
  else if (S.sheet?.kind === 'card' && d.cardPlayer) { const n = Number(d.cardPlayer); S.sheet.player = S.sheet.player === n ? null : n; renderSheet(); }
  else if (S.sheet?.kind === 'card' && d.cardLog !== undefined) {
    const { team, colour, player } = S.sheet;
    closeSheet();
    if (team === 'ours') S.pending.player = null;
    logEvent({ type: 'card', team, outcome: colour, player, playerId: team === 'ours' ? undefined : null });
  }
  else if (editing && d.setTo) patchEvent(editing.id, { outcome: d.setTo }); // a "how" that no longer fits is dropped
  else if (editing && d.setHow) patchEvent(editing.id, { how: editing.how === d.setHow ? null : d.setHow });
  else if (d.throwIn) logEvent({ type: 'throw_in', outcome: d.throwIn }, 0); // stamped 0:00 so it comes first
  else if (editing && d.setThrow) patchEvent(editing.id, { outcome: d.setThrow });
  else if (d.toHow) { const id = S.howFor?.id; S.howFor = null; if (id && byId(id)) patchEvent(id, { how: d.toHow }); }
  else if (editing && d.setCard) patchEvent(editing.id, { outcome: d.setCard });
  else if (d.fieldPlayer) {
    const n = Number(d.fieldPlayer);
    if (S.subMode?.onId) {
      const on = S.meta.lineup.find((p) => p.playerId === S.subMode.onId);
      const off = lineupEntry(S.meta.lineup, n);
      const blood = S.subMode.blood;
      S.subMode = null;
      S.pending.player = null; // may be the one going off
      logEvent({ type: 'sub', outcome: blood ? 'blood' : 'standard', player: on.number, offPlayer: off.number, offPlayerId: off.playerId });
    } else if (!S.subMode) { S.pending.player = S.pending.player === n ? null : n; render(); }
  }
  else if (d.player) { const n = Number(d.player); S.pending.player = S.pending.player === n ? null : n; render(); }
  else if (d.clearSpot !== undefined) { S.pending.x = S.pending.y = null; render(); }
  else if (d.attack) {
    const shot = EVENT_TYPES.attack.outcomes[d.attack].shot;
    const p = S.pending;
    const spot = shot ? fixShotSpot(p, 'ours') : { x: p.x, y: p.y };
    S.pending = blankPending();
    const ev = logEvent({ type: 'attack', outcome: d.attack, player: p.player, ...spot, fromFree: shot && p.fromFree });
    // A shot with no player picked: ask who took it (players on the pitch now).
    const ask = p.player == null && (shot || S.meta.tracked?.player_on_attacks !== false);
    if (ask) askScorer(ev.id);
    else if (d.attack === 'turnover') askHow(ev.id);
  } else if (d.oppshot) {
    const p = S.pending;
    S.pending = blankPending();
    logEvent({ type: 'opp_shot', outcome: d.oppshot, ...fixShotSpot(p, 'theirs'), fromFree: p.fromFree });
  } else if (d.to) {
    const p = S.pending;
    S.pending = blankPending();
    const ev = logEvent({ type: 'turnover', outcome: d.to, player: p.player });
    // Player first, then "how" (JJ): the how buttons wait for the player sheet.
    if (p.player == null) askScorer(ev.id); else askHow(ev.id);
  } else if (d.ko) {
    const [we, contest] = d.ko.split('-');
    const team = d.koTeam ?? S.mode; // whose kickout: said by the button, else by the tab
    const prev = repeatKickout(S.log, team);
    const confirmed = koRepeatArmed.team === team && now() - koRepeatArmed.at < KO_REPEAT_CONFIRM_MS;
    if (prev && !confirmed) {
      koRepeatArmed = { team, at: now() };
      const who = team === 'ours' ? US : them();
      banner(`Two ${who} kickouts in a row? Not logged. Tap again if right.`, KO_REPEAT_CONFIRM_MS);
      return;
    }
    koRepeatArmed = { team: '', at: 0 };
    if (prev) banner('');
    const { x, y } = S.pending;
    S.pending = blankPending();
    logEvent({ type: 'kickout', team, outcome: kickoutOutcome(team, we === '1', contest), x, y });
  } else if (b.id === 'oppScoreBtn') {
    // Tracking their shots: their score comes from the shot tab instead.
    if (isBoard() && S.meta.tracked?.opp_shots) banner(`${them()} score? Tap the spot, then their result on the right.`, 4000);
    if (S.meta.tracked?.opp_shots && onFinger()) openFinger(S.finger ?? { py: 0 }, 'oppshot');
    else if (S.meta.tracked?.opp_shots) { if (S.mode !== 'oppshot') { S.mode = 'oppshot'; S.pending = blankPending(); render(); } } else openSheet({ kind: 'opp' });
  }
  else if (d.opp) {
    const delta = Number(d.delta);
    if (delta < 0) {
      // Take the wrong tap itself out of the log, so each half and the timeline
      // come right too. Only with no such score to remove is a minus logged.
      const wrong = sortEvents(activeEvents(S.log)).filter((ev) => ev.type === 'opp_score' && ev.outcome === d.opp && ev.delta > 0).at(-1);
      if (wrong) { closeSheet(); undoEvent(wrong.id); return; }
      const s = oppScore(S.log);
      if ((d.opp === 'goal' ? s.goals : s.points) < CONFIG.SCORE_VALUES[d.opp === 'goal' ? 'point' : d.opp]) return;
    }
    if (inSheet) closeSheet();
    logEvent({ type: 'opp_score', outcome: d.opp, delta });
  } else if (b.id === 'stripUndo') {
    const last = lastActive(S.log);
    if (!last || now() - lastUndoAt < CONFIG.DOUBLE_TAP_MS) return;
    lastUndoAt = now();
    undoEvent(last.id);
  } else if (b.id === 'stripRedo') {
    if (now() - lastUndoAt < CONFIG.DOUBLE_TAP_MS) return;
    lastUndoAt = now();
    const id = S.undone?.id;
    S.undone = null;
    if (id && byId(id)?.deleted) patchEvent(id, { deleted: false });
  }
  else if (b.id === 'clockToggle') {
    const c = S.meta.clock;
    S.meta = { ...S.meta, clock: Clock.isRunning(c) ? Clock.stop(c, now()) : Clock.start(c, now()) };
    S.lastActivity = now();
    // Restarting a half whose time is up: usually the next half should have been started.
    if (Clock.isRunning(S.meta.clock) && Clock.elapsedMs(c, now()) >= Clock.halfLengthMs(c.half, MC()) && c.half < Clock.HALVES.length) {
      banner(`${Clock.halfLabel(c.half)} time is up. New half? Pause and tap Next half first.`, 6000);
    }
    saveMeta(); render();
  } else if (d.nudge) { S.meta = { ...S.meta, clock: Clock.nudge(S.meta.clock, Number(d.nudge), now()) }; saveMeta(); renderClock(); }
  else if (d.halfBack !== undefined && canGoBack()) {
    const { clock, dir } = S.meta.prevHalf;
    S.meta = { ...S.meta, clock, dir, prevHalf: null };
    S.undone = null;
    followHalf();
    saveMeta(); render();
  }
  else if (b.id === 'nextHalf') openSheet({ kind: 'half' });
  else if (b.id === 'clockAdjust') openSheet({ kind: 'clock' });
  else if (b.id === 'viewToggle') setView($('#statsView').hidden ? 'stats' : 'log');
  else if (b.id === 'flip') {
    // Mid-half a flip sends every later shot to the wrong end, so it takes two taps.
    if (now() - flipArmed < CONFIG.DOUBLE_TAP_MS) return; // a double tap is one tap
    if (halfUnderway() && now() - flipArmed > 4000) {
      flipArmed = now();
      b.textContent = 'Flip? Tap again';
      b.classList.add('armed');
      setTimeout(() => { b.textContent = 'Flip ends'; b.classList.remove('armed'); }, 4000);
      return;
    }
    flipArmed = 0;
    b.textContent = 'Flip ends'; b.classList.remove('armed');
    S.meta = { ...S.meta, dir: S.meta.dir === 'right' ? 'left' : 'right' }; saveMeta(); render();
  }
  else if (b.id === 'openEvents') openSheet({ kind: 'events' });
  else if (b.id === 'openExport') openSheet({ kind: 'export' });
  else if (b.id === 'openHelp') openSheet({ kind: 'help' });
  else if (b.id === 'editMatch' && notStarted()) showSetup(S.meta);
  else if (d.recent) openSheet({ kind: 'edit', id: d.recent });
  else if (d.filter) { S.filters[d.filter] = d.value; render(); }
  else if (d.statsMap) { S.statsMap = d.statsMap; renderStatsView(); }
  // dialog buttons
  else if (d.close !== undefined) backToList();
  else if (d.edit) openSheet({ kind: 'edit', id: d.edit, back: { ...S.sheet, scroll: $('#sheet .ev-list')?.scrollTop } });
  else if (editing && d.evMin) patchEvent(editing.id, shiftTime(editing, Number(d.evMin) * 60000, halfSoFar(editing.half)));
  else if (editing && d.evHalf) patchEvent(editing.id, moveToHalf(editing, Number(d.evHalf), halfSoFar(Number(d.evHalf))));
  // Wrong kickout tab: who won the ball stays as tapped.
  else if (editing && d.evTeam) patchEvent(editing.id, { team: d.evTeam, outcome: kickoutOutcome(d.evTeam, kickoutWeWon(editing), outcomeDef('kickout', editing.outcome).contest) });
  else if (editing && d.subFixOn) { const p = S.meta.lineup.find((x) => x.playerId === d.subFixOn); patchEvent(editing.id, { player: p.number, playerId: p.playerId }); }
  else if (editing && d.subFixOff) { const p = S.meta.lineup.find((x) => x.playerId === d.subFixOff); patchEvent(editing.id, { offPlayer: p.number, offPlayerId: p.playerId }); }
  else if (editing && d.setOutcome) patchEvent(editing.id, { outcome: d.setOutcome, fromFree: EVENT_TYPES.attack.outcomes[d.setOutcome].shot && editing.fromFree });
  else if (editing && d.setPlayer) { const n = Number(d.setPlayer); const player = editing.player === n ? null : n; patchEvent(editing.id, { player, playerId: player == null || editing.team === 'theirs' ? null : playerIdFor(player) }); }
  else if (editing && d.setNoplayer !== undefined) patchEvent(editing.id, editing.noPlayer ? { noPlayer: false } : { player: null, playerId: null, noPlayer: true });
  else if (editing && d.setOppShot) patchEvent(editing.id, { outcome: d.setOppShot });
  else if (editing && d.setKo) { const [we, contest] = d.setKo.split('-'); patchEvent(editing.id, { outcome: kickoutOutcome(editing.team, we === '1', contest) }); }
  else if (editing && d.move !== undefined) {
    S.moving = { id: editing.id, back: S.sheet.back };
    S.mode = editing.type === 'kickout' ? editing.team : editing.type === 'opp_shot' ? 'oppshot' : 'attack';
    S.finger = null;
    S.pending = blankPending();
    banner('');
    closeSheet();
    render();
  } else if (editing && d.delete !== undefined) { const { id } = editing; const back = S.sheet.back; closeSheet(); removeEvent(id); if (back) openSheet(back); }
  else if (d.confirmHalf !== undefined) {
    const left = halfLeftMs();
    if (left > 0 && !secondTap(b, `${Clock.formatDuration(left)} left. Tap again`)) return;
    const flip = $('#flipNext').checked;
    const stopped = Clock.stop(S.meta.clock, now());
    // Kept so it can be taken back. Tapped early = play is still going on, so that clock keeps running.
    const prevHalf = { clock: left > 0 ? S.meta.clock : stopped, dir: S.meta.dir };
    S.meta = { ...S.meta, prevHalf, clock: Clock.nextHalf(stopped), dir: flip ? (S.meta.dir === 'right' ? 'left' : 'right') : S.meta.dir };
    followHalf();
    S.asking = null;
    saveChange(); closeSheet(); render();
  } else if (d.scorer && scorerId()) {
    const n = Number(d.scorer);
    const id = scorerId();
    closeScorer();
    if (byId(id)) { patchEvent(id, { player: n, playerId: playerIdFor(n) }); askHow(id); }
  } else if (d.scorerNone !== undefined && scorerId()) {
    const id = scorerId();
    closeScorer();
    if (byId(id)) { patchEvent(id, { player: null, playerId: null, noPlayer: true }); askHow(id); }
  } else if (d.scorerSkip !== undefined) { skipScorer();
  } else if (d.scorerCancel !== undefined && scorerId()) { const id = scorerId(); closeScorer(); if (byId(id)) removeEvent(id);
  } else if (d.pickFile) { prepareFile(d.pickFile);
  } else if (d.saveFile !== undefined) { saveFile(); }
  else if (d.toMenu !== undefined) { closeSheet(); showHome(); }
  else if (d.endMatch !== undefined) {
    const left = halfLeftMs();
    const why = [left > 0 ? `${Clock.formatDuration(left)} left` : '', isBackedUp(S.meta) ? '' : S.meta.exportedAt ? 'Changed since the export' : 'Not exported'].filter(Boolean).join('. ');
    if (why && !secondTap(b, `${why}. Tap again to end`)) return;
    S.meta = { ...S.meta, status: 'finished', clock: Clock.endMatch(Clock.stop(S.meta.clock, now())) };
    saveMeta(); closeSheet(); showHome();
  }
});

// Notes: keep every keystroke (the sheet can redraw), save when typing stops for
// a moment, when the box loses focus, and when the page goes away.
let notesDue = null; // { past, timer }
function saveNotes() {
  if (!notesDue) return;
  clearTimeout(notesDue.timer);
  const { past } = notesDue;
  notesDue = null;
  if (!past) { if (S.meta) saveChange(); } else if (S.past) { S.past.meta = stamped(S.past.meta); saveMatch(S.past.meta); }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveNotes();
  else if (!S.meta && onMenu()) checkForUpdate(); // an app left open for weeks still hears of a new version
});
addEventListener('pagehide', () => { saveNotes(); releaseLive(); });
// Brought back by the Back button: another tab may have had the match meanwhile.
addEventListener('pageshow', (e) => { if (e.persisted && S.meta) { if (allSaved()) location.reload(); else takeLive({ lost: lostLive }).then((ok) => { if (!ok) lostLive(); }); } });
const notesOwner = () => (S.sheet?.kind === 'past' ? S.past?.meta : S.sheet?.kind === 'export' ? S.meta : null);
document.addEventListener('toggle', (e) => { if (e.target.classList?.contains('notes-fold')) S.notesOpen = e.target.open; }, true);
document.addEventListener('input', (e) => {
  if (e.target.id === 'sqPaste' && S.sheet) S.sheet.text = e.target.value; // kept when the sheet redraws
  if (e.target.id !== 'matchNotes' || !notesOwner()) return;
  notesOwner().notes = e.target.value;
  clearTimeout(notesDue?.timer);
  notesDue = { past: S.sheet.kind === 'past', timer: setTimeout(saveNotes, 500) };
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'matchNotes') {
    const m = notesOwner();
    if (!m) return;
    m.notes = e.target.value.trim();
    clearTimeout(notesDue?.timer);
    notesDue = { past: m !== S.meta };
    saveNotes();
    return;
  }
  if (handleSetupChange(e.target)) return;
  if (!S.meta) return;
  if (!S.sheet) endSpotJobs();
  if (e.target.id === 'fromFree') S.pending.fromFree = e.target.checked;
  else if (e.target.id === 'flipNext' && S.sheet) S.sheet.noFlip = !e.target.checked;
  else if (e.target.dataset.setBlood !== undefined && S.sheet?.kind === 'edit') patchEvent(S.sheet.id, { outcome: e.target.checked ? 'blood' : 'standard' });
  else if (e.target.id === 'bloodSub' && S.subMode) S.subMode.blood = e.target.checked;
  else if (e.target.id === 'playerFilter') { S.filters.player = e.target.value; render(); }
  else if (e.target.dataset.setFree !== undefined && S.sheet?.kind === 'edit') patchEvent(S.sheet.id, { fromFree: e.target.checked });
});

$('#pdfView').addEventListener('close', (e) => clearPdf(e.target));
$('#sheet').addEventListener('close', () => {
  saveNotes();
  S.sheet = null;
  if (S.fixing) { endFix(); refreshMenu(); }
  S.notesOpen = false;
  if (!$('#setup').hidden) renderTeamPick();
});

boot();
