// The Season page as HTML: Overview, Shooting, Kickouts, Turnovers, plus the
// "Last 3 matches" table on Home. Data in, HTML out. Every percentage shows
// its counts. "Not tracked" is said in words, never shown as 0.

import { CONFIG } from '../config.js';
import { TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';
import { leftOutText } from '../stats/trusted.js';
import { esc } from './menu-pages.js';

const gaa = (s) => `${s.goals}-${String(s.points).padStart(2, '0')}`;
const cell = (r) => (r?.d ? `${r.pct}% <small>${r.n}/${r.d}</small>` : '–');
const one = (v) => (v == null ? '–' : v.toFixed(1));
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const SIDES = ['left', 'centre', 'right'];
const LENGTHS = { short: 'Short', mid: 'Middle', long: 'Long' };

export const SEASON_VIEWS = [['overview', 'Overview'], ['shooting', 'Shooting'], ['kickouts', 'Kickouts'], ['turnovers', 'Turnovers']];
export const seasonTabs = (view) => SEASON_VIEWS.map(([v, l]) => `<button class="${v === view ? 'on' : ''}" data-season-view="${v}">${l}</button>`).join('');

export const NO_MATCHES = '<p class="muted">No finished matches saved for this yet.</p>';
// "Not confident" line under a table, only when something was left out.
const leftNote = (...lefts) => {
  const total = lefts.reduce((a, l) => ({ matches: a.matches + l.matches, halves: a.halves + l.halves }), { matches: 0, halves: 0 });
  return leftOutText(total) ? `<p class="amber small">Marked not confident: ${leftOutText(total)}.</p>` : '';
};
const nameRow = (known, id, name, cells) => `<tr ${known.has(id) ? `data-profile="${esc(id)}"` : ''}><th>${esc(name)}</th>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;

// ---------- overview ----------
const LEADERS = 5;
// s: seasonSummary, pair: lastAndEarlier (or null), players: [playerProfile]
export function overviewHtml(s, pair, players) {
  const known = new Set(players.map((p) => p.id));
  const cols = [s, ...(pair ? [pair.last, pair.earlier] : [])];
  const row = (label, fn) => `<tr><th>${label}</th>${cols.map((c) => `<td>${fn(c)}</td>`).join('')}</tr>`;
  const sub = (label) => `<span class="sub-row">${label}</span>`;
  const none = '<tr><td colspan="3" class="muted">None logged.</td></tr>';
  const winners = players.filter((p) => p.turnovers.won).sort((a, b) => b.turnovers.won - a.turnovers.won || a.turnovers.lost - b.turnovers.lost).slice(0, LEADERS);
  return `<div class="two wide-left"><div>
      <table class="stats-table season-main"><tr><th>W ${s.won} · D ${s.drawn} · L ${s.lost}</th><th>All ${s.played}</th>${pair ? `<th>Last ${pair.last.played}</th><th>Earlier ${pair.earlierN}</th>` : ''}</tr>
        ${row('Scored a game', (c) => one(c.scoredPerGame))}
        ${row('Conceded a game', (c) => one(c.concededPerGame))}
        ${row('Attacks a game', (c) => one(c.attacksPerGame))}
        ${row('Attacks scored', (c) => cell(c.conversion))}
        ${row('Attacks lost, no shot', (c) => cell(c.noShot))}
        ${row('Shots scored', (c) => cell(c.shooting))}
        ${row(sub('from play'), (c) => cell(c.fromPlay))}
        ${row(sub('from frees'), (c) => cell(c.fromFree))}
        ${row('Our kickouts kept', (c) => cell(c.kickoutsKept))}
        ${row('Their kickouts won', (c) => cell(c.theirKickoutsWon))}
        ${row('Kickout breaks won', (c) => cell(c.breaksWon))}
      </table>${overviewLeft(s.left)}</div>
    <div><h3>Top scorers</h3><table class="stats-table tap"><tr><th>Player</th><th>Score</th><th>Total</th></tr>
        ${s.scorers.slice(0, LEADERS).map((p) => nameRow(known, p.key, p.name, [gaa(p), p.total])).join('') || none}</table>
      <h3>Most turnovers won</h3><table class="stats-table tap"><tr><th>Player</th><th>Won</th><th>Lost</th></tr>
        ${winners.map((p) => nameRow(known, p.id, p.name, [p.turnovers.won, p.turnovers.lost])).join('') || none}</table></div>
    </div>`;
}
// Say which stats had something left out.
function overviewLeft(left) {
  const parts = [['attacks', left.attacks], ['our kickouts', left.kickouts_ours], ['their kickouts', left.kickouts_theirs]].filter(([, l]) => leftOutText(l)).map(([k, l]) => `${k}, ${leftOutText(l)}`);
  return parts.length ? `<p class="amber small">Marked not confident: ${parts.join('; ')}. Scores still count.</p>` : '';
}

// ---------- shooting ----------
// d: seasonShooting, source: 'all' | 'play' | 'free'
export function shootingHtml(d, source, players) {
  const tabs = [['all', 'All'], ['play', 'Play'], ['free', 'Frees']].map(([v, l]) => `<button class="${v === source ? 'on' : ''}" data-season-shots="${v}">${l}</button>`).join('');
  const zone = (label, z) => `<tr><th>${label}</th>${[...SIDES, 'all'].map((w) => `<td>${cell(z[w])}</td>`).join('')}</tr>`;
  const mine = (p) => p.shots.filter((x) => source === 'all' || x.fromFree === (source === 'free'));
  const score = (p) => (source === 'all' ? p.score : source === 'play' ? p.play : p.free);
  const shooters = players.map((p) => { const l = mine(p); const n = l.filter((x) => x.scored).length; return { p, n, d: l.length, pct: l.length ? Math.round((100 * n) / l.length) : null }; })
    .filter((x) => x.d).sort((a, b) => b.d - a.d || b.n - a.n).slice(0, LEADERS);
  const known = new Set(players.map((p) => p.id));
  const notes = [d.noSpot ? `${d.noSpot} shot${d.noSpot === 1 ? ' has' : 's have'} no spot, so ${d.noSpot === 1 ? 'it is' : 'they are'} not on the map or in the zones.` : ''].filter(Boolean).join(' ');
  return `<div class="two season-shots">
      <div><div class="map-head"><h3>Where we shoot from</h3><div class="seg sel" data-glide-key="season-shots">${tabs}</div></div>
        <div id="seasonPitch" class="mini-pitch"></div>
        <p class="muted small key"><i class="k score"></i>Point <i class="k two"></i>2-pointer <i class="k goal"></i>Goal <i class="k miss"></i>Missed</p></div>
      <div><h3>Shots scored</h3><table class="stats-table zones"><tr><th></th>${SIDES.map((w) => `<th>${cap(w)}</th>`).join('')}<th>All</th></tr>
          ${zone('Inside arc', d.inside)}${zone('Beyond arc', d.beyond)}${zone('All', d.total)}</table>
        <table class="stats-table zones"><tr><th></th>${d.bands.map((b) => `<th>${b.label}</th>`).join('')}</tr><tr><th>Distance</th>${d.bands.map((b) => `<td>${cell(b)}</td>`).join('')}</tr></table>
        <p class="line">Missed: <b>${d.wide}</b> wide, <b>${d.short}</b> short, <b>${d.blocked}</b> blocked</p>
        <table class="stats-table tap"><tr><th>Most shots</th><th>Shots scored</th><th>Score</th></tr>
          ${shooters.map(({ p, ...r }) => nameRow(known, p.id, p.name, [cell(r), gaa(score(p))])).join('') || '<tr><td colspan="3" class="muted">None logged.</td></tr>'}</table>
        ${notes ? `<p class="muted small">${notes}</p>` : ''}${leftNote(d.left)}</div>
    </div>`;
}

// ---------- kickouts ----------
const MATCH_COLS = 10;
// ours, theirs: seasonKickouts; byMatch: kickoutsByMatch (newest first)
export function kickoutsHtml(ours, theirs, byMatch, shortDate) {
  const side = (title, k, verb) => {
    if (!k.from) return `<div><h3>${title}</h3><p class="muted">Not tracked in these matches.</p></div>`;
    const row = (label, r, cls = '') => `<tr class="${cls}"><th>${label}</th>${[...SIDES, 'all'].map((w) => `<td>${cell(r[w])}</td>`).join('')}</tr>`;
    return `<div><h3>${title}: how many we ${verb}${k.from < k.of ? ` <small class="muted">from ${k.from} of ${k.of} matches</small>` : ''}</h3>
      <table class="stats-table zones"><tr><th></th><th>Our left</th><th>Centre</th><th>Our right</th><th>All</th></tr>
        ${Object.entries(LENGTHS).map(([d, l]) => row(l, k.byLength[d])).join('')}${row('All', k.allLengths, 'sum')}</table>
      <table class="stats-table"><tr><th>Who won it</th><th>Clean</th><th>Break</th><th>Out of play</th><th>Total</th></tr>
        <tr><th>${CONFIG.TEAM_NAME}</th><td>${k.usClean}</td><td>${k.usBreak}</td><td>${verb === 'won' ? k.usOut : '–'}</td><td>${k.usWon.n}</td></tr>
        <tr><th>Them</th><td>${k.themClean}</td><td>${k.themBreak}</td><td>${verb === 'won' ? '–' : k.themOut}</td><td>${k.taken - k.usWon.n}</td></tr></table>
      ${k.noSpot ? `<p class="muted small">${k.noSpot} with no spot: only in who won it.</p>` : ''}${leftNote(k.left)}</div>`;
  };
  const shown = byMatch.slice(0, MATCH_COLS).reverse(); // oldest to newest, left to right
  const mrow = (label, k) => `<tr><th>${label}</th>${shown.map((m) => `<td>${m[k] ? `${m[k].pct}%<small>${m[k].n}/${m[k].d}</small>` : '<small>not tracked</small>'}</td>`).join('')}</tr>`;
  return `<div class="two">${side('Our kickouts', ours, 'kept')}${side('Their kickouts', theirs, 'won')}</div>
    <p class="muted small">Our right = the side of our 10 and 13. Short = to the 45, middle = 45 to halfway, long = past halfway.</p>
    <h3>Match by match${byMatch.length > MATCH_COLS ? `, last ${MATCH_COLS}` : ''} <small class="muted">newest on the right</small></h3>
    <table class="stats-table by-match"><tr><th></th>${shown.map((m) => `<th><span>${esc(m.opposition || '?')}</span>${esc(shortDate(m.date))}</th>`).join('')}</tr>
      ${mrow('Ours kept', 'ours')}${mrow('Theirs won', 'theirs')}</table>`;
}

// ---------- turnovers ----------
export function turnoversHtml(t, players) {
  if (!t.from) return `<p class="muted">Turnovers were not tracked in ${t.of === 1 ? 'this match' : `these ${t.of} matches`}. Switch them on under "Stats to track" when you set up a match.</p>`;
  const known = new Set(players.map((p) => p.id));
  const how = (title, counts, defs, total) => {
    const given = total - counts.unset;
    return `<h3>${title} <small class="muted">reason logged for ${given} of ${total}</small></h3>
      <table class="stats-table"><tr><th>Reason</th><th>Times</th></tr>${Object.entries(defs).map(([k, d]) => [d.label, counts[k]]).sort((a, b) => b[1] - a[1]).map(([l, n]) => `<tr><th>${l}</th><td>${given ? `${n} <small>${Math.round((100 * n) / given)}%</small>` : '–'}</td></tr>`).join('')}</table>`;
  };
  const people = t.players.slice(0, 11);
  return `<p class="line">From <b>${t.from} of ${t.of}</b> matches${t.from < t.of ? ' (the others did not track turnovers)' : ''}. Won <b>${t.won}</b>, lost <b>${t.lost}</b>${t.games ? `: ${one(t.won / t.games)} won and ${one(t.lost / t.games)} lost a game` : ''}.</p>${leftNote(t.left)}
    <div class="two"><div>${how('How we lost it', t.lostHow, TURNOVER_LOST_HOW, t.lost)}
        <p class="line">Lost in an attack: <b>${t.lostInAttack}</b>. Lost before an attack started: <b>${t.lost - t.lostInAttack}</b>.</p>
        ${how('How we won it', t.wonHow, TURNOVER_HOW, t.won)}</div>
      <div><h3>Players</h3><table class="stats-table tap dense"><tr><th>Most lost first</th><th>Lost</th><th>Won</th></tr>
        ${people.map((r) => nameRow(known, r.id, r.name, [r.lost, r.won])).join('') || '<tr><td colspan="3" class="muted">None logged.</td></tr>'}</table></div></div>`;
}

// ---------- Home: last 3 matches beside the earlier ones ----------
export function homeTrendHtml(pair) {
  if (!pair) return '';
  const cols = [['Shots scored, play', (s) => s.fromPlay], ['Shots scored, frees', (s) => s.fromFree], ['Attacks lost, no shot', (s) => s.noShot],
    ['Kickouts kept, short', (s) => s.keptByLength.short], ['Kickouts kept, middle', (s) => s.keptByLength.mid], ['Kickouts kept, long', (s) => s.keptByLength.long], ['Kickout breaks won', (s) => s.breaksWon]];
  const row = (label, s) => `<tr><th>${label}</th>${cols.map(([, fn]) => `<td>${cell(fn(s))}</td>`).join('')}</tr>`;
  return `<table class="stats-table trend"><tr><th></th>${cols.map(([l]) => `<th>${l}</th>`).join('')}</tr>
    ${row('Last 3 matches', pair.last)}${row(`Earlier ${pair.earlierN}`, pair.earlier)}</table>`;
}
