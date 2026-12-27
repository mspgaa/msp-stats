// The menu pages as HTML: Home, Season overview, Players and one player's
// profile (JJ picked the side-menu mockup, 2026-12-23). Pure functions:
// data in, HTML out. app.js loads the data and handles the taps.

import { formatScore } from '../stats/index.js';
import { TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';
import { POSITION_TAGS } from '../squad.js';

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
      <span class="mr-main"><b>v ${esc(m.opposition || '?')}${m.status === 'closed' ? ' <em class="tag">not finished</em>' : ''}</b><small>${esc(date)} · ${esc(m.competition || '')}${venue && m.venue ? ` · ${esc(m.venue)}` : ''}</small></span>
      <span class="mr-score">${formatScore(r.us)}<small>${formatScore(r.them)}</small></span></button>`;
}

export const recordText = (rows) => {
  const n = { W: 0, D: 0, L: 0 };
  for (const { r } of rows) if (r) n[r.result] += 1;
  return `W ${n.W} · D ${n.D} · L ${n.L}`;
};

// rows: [{ m, r }] newest first.
export function homeLastHtml(all, niceDate) {
  const rows = all.filter((x) => x.r); // without any that can't be read
  if (!rows.length) return '';
  const { m, r } = rows[0];
  return `<h3>Last match</h3>
    <div class="last-match"><p>${res(r.result)} <b>v ${esc(m.opposition || '?')}</b> <span class="muted">${esc(niceDate(m.date))} · ${esc(m.competition || '')}</span></p>
      <strong>${formatScore(r.us)} <small>to</small> ${formatScore(r.them)}</strong>
      <button class="btn-like" data-past="${esc(m.id)}">Open match and reports</button></div>
    <h3>Season so far</h3>
    <div class="kpis k2">${kpi('Played', rows.length, recordText(rows))}${kpi('Last five', `<span class="form">${rows.slice(0, 5).reverse().map((x) => res(x.r.result)).join('')}</span>`, 'newest on the right')}</div>`;
}

const HOME_MATCHES = 5;
export function homeMatchesHtml(rows, niceDate) {
  if (!rows.length) return '<h3>Previous matches</h3><p class="empty muted">No matches saved on this iPad yet. Start a new match, or import backups.</p>';
  return `<h3>Previous matches</h3><div class="group">${rows.slice(0, HOME_MATCHES).map((x, i) => matchRow(x, niceDate(x.m.date), i, false)).join('')}</div>
    ${rows.length > HOME_MATCHES ? `<button class="link show-all" id="goMatches">Show all ${rows.length}</button>` : ''}`;
}

const NO_MATCHES = '<p class="muted">No finished matches saved for this yet.</p>';
const LEADERS = 7;

// s: seasonSummary, players: [playerProfile]
export function seasonHtml(s, players) {
  if (!s.played) return NO_MATCHES;
  const known = new Set(players.map((p) => p.id));
  const row = (id, name, cells) => `<tr ${known.has(id) ? `data-profile="${esc(id)}"` : ''}><th>${esc(name)}</th>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  const none = '<tr><td colspan="3" class="muted">None logged.</td></tr>';
  const winners = players.filter((p) => p.turnovers.won).sort((a, b) => b.turnovers.won - a.turnovers.won || a.turnovers.lost - b.turnovers.lost).slice(0, LEADERS);
  return `<div class="kpis k4">
      ${kpi('Played', s.played, `W ${s.won} · D ${s.drawn} · L ${s.lost}`)}
      ${kpi('Scored', (s.for.total / s.played).toFixed(1), `a game · ${gaa(s.for)} in all`)}
      ${kpi('Conceded', (s.against.total / s.played).toFixed(1), `a game · ${gaa(s.against)} in all`)}
      ${kpi('Attacks', s.attacksPerGame, 'a game')}
      ${kpi('Scores / attacks', pct(s.conversion), frac(s.conversion))}
      ${kpi('Shots scored', pct(s.shooting), frac(s.shooting))}
      ${kpi('Our kickouts kept', pct(s.kickoutsKept), frac(s.kickoutsKept))}
      ${kpi('Their kickouts we won', pct(s.theirKickoutsWon), frac(s.theirKickoutsWon))}
    </div>
    <div class="two">
      <div><h3>Top scorers</h3><table class="stats-table tap"><tr><th>Player</th><th>Score</th><th>Total</th></tr>
        ${s.scorers.slice(0, LEADERS).map((p) => row(p.key, p.name, [gaa(p), p.total])).join('') || none}</table></div>
      <div><h3>Most turnovers won</h3><table class="stats-table tap"><tr><th>Player</th><th>Won</th><th>Lost</th></tr>
        ${winners.map((p) => row(p.id, p.name, [p.turnovers.won, p.turnovers.lost])).join('') || none}</table></div>
    </div>`;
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

function playerTable(players, group) {
  const gk = group === 'GK';
  return `<table class="stats-table tap plist">
    <tr><th>Player</th><th class="l">Plays</th><th>Games</th>${gk ? '<th>Kickouts kept</th>' : '<th>Score</th><th>Shots scored</th>'}<th>T/O won</th><th>T/O lost</th></tr>
    ${players.map((p) => `<tr data-profile="${esc(p.id)}"><th>${esc(p.name)}</th><td class="l">${tagText(p.tags)}</td><td>${p.games}</td>
      ${gk ? `<td>${p.kickouts.all.d ? `${frac(p.kickouts.all)} <small>${pct(p.kickouts.all)}</small>` : '–'}</td>` : `<td>${p.score.total ? gaa(p.score) : '–'}</td><td>${p.shooting.d ? frac(p.shooting) : '–'}</td>`}
      <td>${p.turnovers.won || '–'}</td><td>${p.turnovers.lost || '–'}</td></tr>`).join('')}</table>`;
}

// group: 'all' or a tag. In All every player shows once, under their first
// tag, untagged at the bottom. In a tag's list, everyone who has that tag.
export function playersHtml(players, group) {
  const has = (t) => players.filter((p) => p.tags.includes(t));
  const seg = [['all', 'All', players.length], ...POSITION_TAGS.map((t) => [t, t, has(t).length])]
    .map(([v, label, n]) => `<button class="${v === group ? 'on' : ''}" data-player-group="${v}">${label} <small>${n}</small></button>`).join('');
  let body;
  if (!players.length) body = '<p class="muted">No players yet. Add them in Home, Team list.</p>';
  else if (group === 'all') {
    const sections = [...POSITION_TAGS.map((t) => [GROUP_NAMES[t], players.filter((p) => p.tags[0] === t), t]), ['No tag yet', players.filter((p) => !p.tags.length), null]];
    // Anyone who has played comes before anyone who hasn't.
    for (const [, list] of sections) list.sort((a, b) => (b.games > 0) - (a.games > 0));
    body = sections.filter(([, list]) => list.length).map(([name, list, t]) => `<h3>${name}</h3>${playerTable(list, t)}`).join('');
  } else {
    const list = has(group).sort((a, b) => SORT[group](b) - SORT[group](a));
    body = list.length ? playerTable(list, group) : `<p class="muted">Nobody is tagged ${group} yet. Open a player and tap ${group}, or use Home, Team list.</p>`;
  }
  return `<div class="seg sel ptabs" data-glide-key="player-group">${seg}</div>${body}`;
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
    gk ? kpi('Kickouts kept', pct(p.kickouts.all), frac(p.kickouts.all)) : '',
    kpi('Scored', gaa(p.score), `${p.play.total} play, ${p.free.total} frees`),
    kpi('Shots scored', pct(p.shooting), p.shooting.d ? frac(p.shooting) : 'no shots'),
    kpi('Turnovers won', t.tracked ? t.won : '–', t.tracked ? `${t.wonPerGame} a game${t.tracked < p.games ? '*' : ''}` : 'not tracked'),
    gk ? '' : kpi('Turnovers lost', t.lost, inAttack),
  ].filter(Boolean);
  const tabs = gk ? [['kickouts', 'Kickouts'], ['all', 'Shots']] : [['all', 'All'], ['play', 'Play'], ['free', 'Frees']];
  const left = view === 'kickouts'
    ? `<table class="stats-table"><tr><th>Length</th><th>Kept</th><th>%</th></tr>${Object.entries(DEPTHS).map(([k, label]) => `<tr><th>${label}</th><td>${frac(p.kickouts.byDepth[k])}</td><td>${pct(p.kickouts.byDepth[k])}</td></tr>`).join('')}</table>`
    : '<div id="playerPitch" class="mini-pitch"></div>';
  const cards = Object.entries(p.cards).filter(([, n]) => n).map(([c, n]) => `<span>${n} ${c}</span>`).join('') || 'None';
  const row = (m) => `<tr data-past="${esc(m.id)}"><th>${esc(shortDate(m.date))} <b>${esc(m.opposition || '?')}</b>${m.started ? '' : ' <small>sub</small>'}${m.cards.map((c) => `<i class="cm ${esc(c)}" title="${esc(c)} card"></i>`).join('')}</th>
    ${gk ? `<td>${m.kickouts.d ? frac(m.kickouts) : '–'}</td>` : ''}<td>${m.score.total ? gaa(m.score) : '–'}</td><td>${m.shots.d ? frac(m.shots) : '–'}</td><td>${m.turnoversTracked ? m.won : '·'}</td><td>${m.lost || '–'}</td></tr>`;
  const partly = t.tracked < p.games;
  return `<div class="kpis k5">${kpis.join('')}</div>
    <div class="two profile">
      <div><div class="map-head"><h3>${view === 'kickouts' ? 'Kickouts by length' : 'Shot map'}</h3><div class="seg sel" data-glide-key="player-map">${tabs.map(([v, l]) => `<button class="${v === view ? 'on' : ''}" data-player-map="${v}">${l}</button>`).join('')}</div></div>
        ${left}
        <dl class="facts"><dt>Turnovers won</dt><dd>${howText(t.wonHow, TURNOVER_HOW) || 'No reasons logged'}</dd><dt>Turnovers lost</dt><dd>${howText(t.lostHow, TURNOVER_LOST_HOW) || 'No reasons logged'}</dd><dt>Cards</dt><dd>${cards}</dd></dl></div>
      <div><h3>Match by match</h3><table class="stats-table tap dense"><tr><th>Match</th>${gk ? '<th>Kickouts</th>' : ''}<th>Score</th><th>Shots</th><th>T/O won</th><th>Lost</th></tr>${p.matches.map(row).join('')}</table>
        ${partly ? `<p class="muted small">· = not tracked that day.${t.tracked ? ' * = per game tracked.' : ''}</p>` : ''}</div>
    </div>`;
}
