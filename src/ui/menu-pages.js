// The menu pages as HTML: Home, Season overview, Players and one player's
// profile (JJ picked the side-menu mockup, 2026-12-23). Pure functions:
// data in, HTML out. app.js loads the data and handles the taps.

import { formatScore } from '../stats/index.js';
import { TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';
import { POSITION_TAGS } from '../squad.js';
import { isBackedUp } from '../backup.js';
import { leftOutText } from '../stats/trusted.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const gaa = (s) => `${s.goals}-${String(s.points).padStart(2, '0')}`;
const pct = (r) => (r.pct == null ? '–' : `${r.pct}%`);
const frac = (r) => `${r.n}/${r.d}`;
const kpi = (label, value, sub = '') => `<div class="kpi"><small>${label}</small><b>${value}</b><small>${sub || '&nbsp;'}</small></div>`;
const res = (r) => `<span class="res ${r}">${r}</span>`;

export function matchRow({ m, r }, date, i = 0, venue = true) {
  if (!r) return `<button class="match-row" data-past="${esc(m.id)}" style="--i:${Math.min(i, 14)}"><span class="res">?</span><span class="mr-main"><b>v ${esc(m.opposition || '?')} <em class="tag">can't be read</em></b><small>${esc(date)}</small></span></button>`;
  return `<button class="match-row" data-past="${esc(m.id)}" style="--i:${Math.min(i, 14)}">
      ${res(r.result)}
      <span class="mr-main"><b>v ${esc(m.opposition || '?')}${m.status === 'closed' ? ' <em class="tag">not finished</em>' : ''}${isBackedUp(m) ? '' : ' <em class="amber nb">not backed up</em>'}</b><small>${esc(date)} · ${esc(m.competition || '')}${venue && m.venue ? ` · ${esc(m.venue)}` : ''}</small></span>
      <span class="mr-score">${formatScore(r.us)}<small>${formatScore(r.them)}</small></span></button>`;
}

export const recordText = (rows) => {
  const n = { W: 0, D: 0, L: 0 };
  for (const { r } of rows) if (r) n[r.result] += 1;
  return `W ${n.W} · D ${n.D} · L ${n.L}`;
};

// Season choice, shared by Home, Season and Players. Nothing to choose with one year.
export function yearSeg(years, year) {
  if (years.length < 2) return '';
  return `<div class="seg sel years" role="group" aria-label="Season" data-glide-key="year">${years.map((y) => `<button class="${y === year ? 'on' : ''}" data-year="${y}">${y}</button>`).join('')}</div>`;
}

// rows: [{ m, r }] newest first. season: the ones in the picked year.
export function homeLastHtml(all, niceDate, season = all, years = [], year = '') {
  const rows = all.filter((x) => x.r); // without any that can't be read
  if (!rows.length) return all.length ? '' : '<h3>Getting started</h3><p>First put your own players in <b>Team list</b> below. Then tap <b>New match</b>.</p>';
  const { m, r } = rows[0];
  return `<h3>Last match</h3>
    <div class="last-match"><p>${res(r.result)} <b>v ${esc(m.opposition || '?')}</b> <span class="muted">${esc(niceDate(m.date))} · ${esc(m.competition || '')}</span></p>
      <strong>${formatScore(r.us)} <small>to</small> ${formatScore(r.them)}</strong>
      <button class="btn-like" data-past="${esc(m.id)}">Open match and reports</button></div>
    <div class="map-head"><h3>${years.length > 1 ? `Season ${year}` : 'Season so far'}</h3>${yearSeg(years, year)}</div>
    <p class="so-far"><b>${season.length} played</b> ${recordText(season)}</p>
    <p class="so-far"><span class="form">${season.slice(0, 5).reverse().map((x) => res(x.r.result)).join('')}</span> <span class="muted">last ${Math.min(5, season.length)}, newest on the right</span></p>`;
}

// "2 matches not backed up", or nothing.
export function backupText(metas) {
  const n = metas.filter((m) => !isBackedUp(m)).length;
  return n ? `${n} match${n === 1 ? '' : 'es'} not backed up` : '';
}

const HOME_MATCHES = 5;
export function homeMatchesHtml(rows, niceDate) {
  if (!rows.length) return '<h3>Previous matches</h3><p class="empty muted">No matches saved on this iPad yet. Start a new match, or import backups.</p>';
  return `<h3>Previous matches</h3><div class="group">${rows.slice(0, HOME_MATCHES).map((x, i) => matchRow(x, niceDate(x.m.date), i, false)).join('')}</div>
    ${rows.length > HOME_MATCHES ? `<button class="show-all" id="goMatches">Show all ${rows.length}</button>` : ''}`;
}

// ---------- players ----------
const GROUP_NAMES = { GK: 'Goalkeepers', DEF: 'Defenders', MID: 'Midfield', FOR: 'Forwards' };
const tagText = (tags) => tags.map((t) => `<i class="ptag">${t}</i>`).join('');
export const isKeeper = (p) => (p.tags.length ? p.tags.includes('GK') : p.kickouts.all.d > 0);

// Best first inside a tag's own list.
const SORT = {
  GK: (p) => p.kickouts.all.d,
  DEF: (p) => p.turnovers.won,
  MID: (p) => p.turnovers.won + p.score.total,
  FOR: (p) => p.score.total,
};

const shotsCell = (r) => (r?.d ? `${frac(r)} <small>${pct(r)}</small>` : '–');
const num1 = (v) => (v == null ? '–' : v.toFixed(1));
// Columns you can sort by. Percentages compare the %, then who had more tries.
const byPct = (r) => (r?.d ? r.n / r.d + r.d / 1e6 : -1);
const COLS = {
  name: { label: 'Player', by: (p) => p.name.toLowerCase(), up: true },
  games: { label: 'Games', by: (p) => p.games, cell: (p) => p.games },
  score: { label: 'Score', by: (p) => p.score.total, cell: (p) => (p.score.total ? gaa(p.score) : '–') },
  perGame: { label: 'A game', by: (p) => p.perGame ?? -1, cell: (p) => (p.score.total ? num1(p.perGame) : '–') },
  last: { label: 'A game, last 3', by: (p) => p.last?.perGame ?? -1, cell: (p) => (p.last && p.score.total ? num1(p.last.perGame) : '–') },
  shots: { label: 'Shots scored', by: (p) => byPct(p.shooting), cell: (p) => shotsCell(p.shooting) },
  lastShots: { label: 'Shots, last 3', by: (p) => byPct(p.last?.shooting), cell: (p) => (p.last?.shooting.d ? frac(p.last.shooting) : '–') },
  kickouts: { label: 'Kickouts kept', by: (p) => byPct(p.kickouts.all), cell: (p) => shotsCell(p.kickouts.all) },
  lastKickouts: { label: 'Kept, last 3', by: (p) => byPct(p.last?.kickouts), cell: (p) => shotsCell(p.last?.kickouts) },
  won: { label: 'T/O won', by: (p) => p.turnovers.won, cell: (p) => p.turnovers.won || '–' },
  lost: { label: 'T/O lost', by: (p) => p.turnovers.lost, cell: (p) => p.turnovers.lost || '–' },
};
const OUTFIELD = ['games', 'score', 'perGame', 'last', 'shots', 'lastShots', 'won', 'lost'];
const KEEPER = ['games', 'kickouts', 'lastKickouts', 'won', 'lost'];

// sort: { key, back } (back = tapped twice, the other way round) or null.
export function sortPlayers(players, sort) {
  const col = COLS[sort?.key];
  if (!col) return players;
  const dir = (col.up ? 1 : -1) * (sort.back ? -1 : 1);
  return [...players].sort((a, b) => { const [x, y] = [col.by(a), col.by(b)]; return (x < y ? -1 : x > y ? 1 : 0) * dir; });
}

function playerTable(players, group, sort) {
  const cols = group === 'GK' ? KEEPER : OUTFIELD;
  const head = (k) => `<th class="c-${k}" aria-sort="${sort?.key === k ? (!!COLS[k].up === !sort.back ? 'ascending' : 'descending') : 'none'}"><button class="th${sort?.key === k ? ' on' : ''}" data-sort="${k}">${COLS[k].label}</button></th>`;
  return `<table class="stats-table tap plist ${group === 'GK' ? 'gk' : ''}">
    <tr>${head('name')}<th class="l">Plays</th>${cols.map(head).join('')}</tr>
    ${players.map((p) => `<tr data-profile="${esc(p.id)}"><th>${esc(p.name)}</th><td class="l">${tagText(p.tags)}</td>${cols.map((k) => `<td>${COLS[k].cell(p)}</td>`).join('')}</tr>`).join('')}</table>`;
}

const MIN_SHOTS = [0, 5, 10, 20];

// group: 'all' or a tag. In All every player shows once, under their first
// tag, untagged at the bottom. In a tag's list, everyone who has that tag.
// Sorting by a column ranks everyone shown in one list.
export function playersHtml(everyone, group, sort = null, minShots = 0) {
  const players = everyone.filter((p) => p.shooting.d >= minShots);
  const has = (t) => players.filter((p) => p.tags.includes(t));
  const seg = [['all', 'All', players.length], ...POSITION_TAGS.map((t) => [t, t, has(t).length])]
    .map(([v, label, n]) => `<button class="${v === group ? 'on' : ''}" data-player-group="${v}">${label} <small>${n}</small></button>`).join('');
  const least = MIN_SHOTS.map((n) => `<button class="${n === minShots ? 'on' : ''}" data-min-shots="${n}">${n ? `${n}+` : 'Any'}</button>`).join('');
  let body;
  if (!everyone.length) body = '<p class="muted">No players yet. Add them in Home, Team list.</p>';
  else if (!players.length) body = `<p class="muted">Nobody has ${minShots} shots yet.</p>`;
  else if (group === 'all' && sort) body = playerTable(sortPlayers(players, sort), 'all', sort);
  else if (group === 'all') {
    const sections = [...POSITION_TAGS.map((t) => [GROUP_NAMES[t], players.filter((p) => p.tags[0] === t), t]), ['No tag yet', players.filter((p) => !p.tags.length), null]];
    // Anyone who has played comes before anyone who hasn't.
    for (const [, list] of sections) list.sort((a, b) => (b.games > 0) - (a.games > 0));
    body = sections.filter(([, list]) => list.length).map(([name, list, t]) => `<h3>${name}</h3>${playerTable(list, t)}`).join('');
  } else {
    const list = sort ? sortPlayers(has(group), sort) : has(group).sort((a, b) => SORT[group](b) - SORT[group](a));
    body = list.length ? playerTable(list, group, sort) : `<p class="muted">Nobody is tagged ${group} yet. Open a player and tap ${group}, or use Home, Team list.</p>`;
  }
  return `<div class="ptabs"><div class="seg sel" data-glide-key="player-group">${seg}</div>
    <span class="muted small">Shots at least</span><div class="seg sel" role="group" aria-label="Shots at least" data-glide-key="min-shots">${least}</div></div>${body}
    ${players.some((p) => p.last) ? '<p class="muted small">Tap a heading to sort. A game = points a game. Last 3 = their own last 3 games.</p>' : ''}`;
}

// Tag buttons, on the profile and in the team list.
export function tagButtons(id, tags) {
  return `<span class="tag-set" role="group" aria-label="Positions">${POSITION_TAGS.map((t) => `<button type="button" class="${tags.includes(t) ? 'on' : ''}" aria-pressed="${tags.includes(t)}" data-tag="${t}" data-tag-player="${esc(id)}">${t}</button>`).join('')}</span>`;
}

const howText = (counts, defs) => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span>${esc(defs[k]?.label ?? k)} <b>${n}</b></span>`).join('');
const DEPTHS = { short: 'Short (to the 45)', mid: 'Middle (45 to halfway)', long: 'Long (past halfway)' };

// view: 'kickouts' | 'all' | 'play' | 'free' (left-hand box)
export function profileHtml(p, view, shortDate) {
  if (!p.games) return `<p class="muted">No games in the matches saved on this iPad${p.listed ? '' : ', and not on the team list'}.</p>`;
  const gk = isKeeper(p);
  const t = p.turnovers;
  const inAttack = 'incl. attacks lost';
  const kpis = [
    kpi('Games', p.games, `${p.started} started`),
    gk ? kpi('Kickouts kept', pct(p.kickouts.all), `${frac(p.kickouts.all)}${p.last ? `, last 3 ${frac(p.last.kickouts)}` : ''}`) : '',
    kpi('Scored', gaa(p.score), `${p.play.total} play, ${p.free.total} frees`),
    gk ? '' : kpi('A game', num1(p.perGame), p.last ? `last 3: ${num1(p.last.perGame)}` : 'points'),
    kpi('Shots scored', pct(p.shooting), p.shooting.d ? `${frac(p.shooting)}${p.last?.shooting.d ? `, last 3 ${frac(p.last.shooting)}` : ''}` : 'no shots'),
    kpi('Turnovers won', t.tracked ? t.won : '–', t.tracked ? `${t.wonPerGame} a game${t.tracked < p.games ? '*' : ''}` : 'not tracked'),
    gk ? '' : kpi('Turnovers lost', t.lost, inAttack),
  ].filter(Boolean);
  const tabs = gk ? [['kickouts', 'Kickouts'], ['all', 'Shots']] : [['all', 'All'], ['play', 'Play'], ['free', 'Frees']];
  const mapBox = view === 'kickouts'
    ? `<table class="stats-table"><tr><th>Length</th><th>Kept</th><th>%</th></tr>${Object.entries(DEPTHS).map(([k, label]) => `<tr><th>${label}</th><td>${frac(p.kickouts.byDepth[k])}</td><td>${pct(p.kickouts.byDepth[k])}</td></tr>`).join('')}</table>`
    : '<div id="playerPitch" class="mini-pitch"></div>';
  const cards = Object.entries(p.cards).filter(([, n]) => n).map(([c, n]) => `<span>${n} ${c}</span>`).join('') || 'None';
  const row = (m) => `<tr data-past="${esc(m.id)}"><th>${esc(shortDate(m.date))} <b>${esc(m.opposition || '?')}</b>${m.started ? '' : ' <small>sub</small>'}${m.cards.map((c) => `<i class="cm ${esc(c)}" title="${esc(c)} card"></i>`).join('')}</th>
    ${gk ? `<td>${m.kickouts.d ? frac(m.kickouts) : '–'}</td>` : ''}<td>${m.score.total ? gaa(m.score) : '–'}</td><td>${m.shots.d ? frac(m.shots) : '–'}</td><td>${m.turnoversTracked ? m.won : '·'}</td><td>${m.lost || '–'}</td></tr>`;
  const partly = t.tracked < p.games;
  const left = [['shot', p.left.shots], ['kickout', p.left.kickouts]].map(([k, l]) => (leftOutText(l) ? `${leftOutText(l)} of the ${k} figures` : '')).filter(Boolean).join(', ');
  return `<div class="kpis k${kpis.length}">${kpis.join('')}</div>
    <div class="two profile">
      <div><div class="map-head"><h3>${view === 'kickouts' ? 'Kickouts by length' : 'Shot map'}</h3><div class="seg sel" data-glide-key="player-map">${tabs.map(([v, l]) => `<button class="${v === view ? 'on' : ''}" data-player-map="${v}">${l}</button>`).join('')}</div></div>
        ${mapBox}
        <dl class="facts"><dt>Turnovers won</dt><dd>${howText(t.wonHow, TURNOVER_HOW) || 'No reasons logged'}</dd><dt>Turnovers lost</dt><dd>${howText(t.lostHow, TURNOVER_LOST_HOW) || 'No reasons logged'}</dd><dt>Cards</dt><dd>${cards}</dd></dl></div>
      <div><h3>Match by match</h3><table class="stats-table tap dense"><tr><th>Match</th>${gk ? '<th>Kickouts</th>' : ''}<th>Score</th><th>Shots</th><th>T/O won</th><th>Lost</th></tr>${p.matches.map(row).join('')}</table>
        ${partly ? `<p class="muted small">· = not tracked that day.${t.tracked ? ' * = per game tracked.' : ''}</p>` : ''}${left ? `<p class="amber small">Not confident: ${left}.</p>` : ''}</div>
    </div>`;
}
