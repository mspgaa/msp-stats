import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastAndEarlier, seasonSummary, seasonYears } from '../src/stats/season.js';
import { kickoutsByMatch, seasonKickouts, seasonShooting, seasonTurnovers, shotSide } from '../src/stats/season-detail.js';
import { leftOutText, trusted } from '../src/stats/trusted.js';
import { linkPlayers, playerProfile } from '../src/stats/players.js';
import { editDetails, reopenMatch } from '../src/reopen.js';
import { overviewHtml, homeTrendHtml, kickoutsHtml, turnoversHtml } from '../src/ui/season-pages.js';
import { backupText, sortPlayers, yearSeg } from '../src/ui/menu-pages.js';
import { matchSummary } from '../src/stats/index.js';
import { makeLog } from './helpers.js';

const r = (x) => [x.n, x.d];
// A match with 1 of 2 shots scored each half, one lost ball and a kickout each way.
function match(meta = {}) {
  const { log, mk } = makeLog();
  for (const half of [1, 2]) {
    mk('attack', 'point', { player: 14, playerId: 'p14', x: 42, y: 120 }, { half });
    mk('attack', 'wide', { player: 14, playerId: 'p14', x: 10, y: 110, fromFree: true }, { half });
    mk('attack', 'turnover', { player: 14, playerId: 'p14', how: 'error' }, { half });
    mk('kickout', 'won_clean', { team: 'ours', x: 10, y: 30 }, { half });
    mk('kickout', 'lost_break', { team: 'theirs', x: 80, y: 100 }, { half });
  }
  return { meta: { id: 'm', date: '2027-05-01', tracked: {}, lineup: [{ playerId: 'p14', name: 'Ted Larch', number: 14, role: 'start' }], ...meta }, log };
}

test('not confident: a flagged half leaves the percentages, never the score', () => {
  const list = [match(), match({ unreliable: { shots: [1] } }), match({ unreliable: { kickouts_ours: [1, 2] } })];
  const s = seasonSummary(list);
  assert.equal(s.for.total, 6);
  assert.equal(s.scorers[0].total, 6);
  assert.deepEqual(r(s.shooting), [5, 10]);
  assert.deepEqual(r(s.conversion), [5, 15]); // the whole half goes, not just its shots
  assert.deepEqual(r(s.kickoutsKept), [4, 4]);
  assert.deepEqual([s.left.shots, s.left.kickouts_ours], [{ matches: 0, halves: 1 }, { matches: 1, halves: 0 }]);
  assert.equal(s.attacksPerGame, 6); // only whole matches
  assert.equal(leftOutText(s.left.kickouts_ours), '1 match left out');
  assert.equal(leftOutText({ matches: 2, halves: 1 }), '2 matches and 1 half left out');
  assert.equal(leftOutText(s.left.attacks), '1 half left out');
  assert.equal(leftOutText({ matches: 0, halves: 0 }), '');
});

test('not confident: same for a player, who keeps the score', () => {
  const { matches, players } = linkPlayers([match(), match({ id: 'm2', unreliable: { shots: [2] } })], []);
  const p = playerProfile(players[0], matches);
  assert.equal(p.score.total, 4);
  assert.deepEqual(r(p.shooting), [3, 6]);
  assert.deepEqual([p.shots.length, p.left.shots, p.perGame, p.last], [6, { matches: 0, halves: 1 }, 2, null]);
});

test('last 3 against the rest: newest first, counts add up, needs 4 matches', () => {
  const list = [1, 2, 3, 4, 5].map((n) => match({ id: `m${n}` }));
  assert.equal(lastAndEarlier(list.slice(0, 3)), null);
  const p = lastAndEarlier(list);
  assert.deepEqual([p.last.played, p.earlier.played, p.earlierN], [3, 2, 2]);
  assert.deepEqual([r(p.last.fromPlay), r(p.earlier.fromPlay)], [[6, 6], [4, 4]]);
  assert.deepEqual([r(p.last.noShot), r(p.last.keptByLength.short), r(p.last.keptByLength.long), r(p.last.breaksWon)], [[6, 18], [6, 6], [0, 0], [6, 6]]);
  assert.equal(homeTrendHtml(null), '');
  assert.match(homeTrendHtml(p), /<td>–<\/td>/); // no long kickouts: a dash, not 0%
});

test('season totals are the match reports added up', () => {
  const list = [match(), match({ id: 'm2' })];
  const each = list.map((m) => matchSummary(m.log, m.meta.tracked));
  const s = seasonSummary(list);
  assert.equal(s.shooting.n, each.reduce((n, x) => n + x.shots.all.n, 0));
  assert.equal(s.kickoutsKept.d, each.reduce((n, x) => n + x.kickoutsOurs.kept.d, 0));
});

test('shooting: zones by arc and side, play and frees, no-spot shots kept out of zones', () => {
  assert.deepEqual([shotSide(42.5, 100), shotSide(5, 125), shotSide(80, 125)], ['centre', 'left', 'right']);
  const m = match();
  m.log.push({ ...m.log[0], id: 'x', x: null, y: null });
  const d = seasonShooting([m]);
  assert.deepEqual([r(d.all), r(d.total.all), d.noSpot], [[3, 5], [2, 4], 1]);
  assert.deepEqual([r(d.inside.centre), r(d.beyond.left)], [[2, 2], [0, 2]]);
  assert.deepEqual(r(seasonShooting([m], 'free').all), [0, 2]);
  assert.equal(d.bands.reduce((n, b) => n + b.d, 0), 4);
});

test('kickouts: their side is turned to our left and right, not tracked is not 0', () => {
  const list = [match(), match({ id: 'm2', tracked: { kickouts_theirs: false } })];
  list[1].log = list[1].log.filter((ev) => ev.team !== 'theirs');
  const k = seasonKickouts(list, 'theirs');
  assert.deepEqual([k.from, k.of, k.taken, r(k.byLength.short.right), r(k.byLength.short.left)], [1, 2, 2, [2, 2], [0, 0]]); // x 80 = our right
  assert.deepEqual(kickoutsByMatch(list).map((m) => m.theirs && r(m.theirs)), [[2, 2], null]);
  const html = kickoutsHtml(seasonKickouts(list, 'ours'), k, kickoutsByMatch(list), (d) => d);
  assert.match(html, /from 1 of 2 matches/);
  assert.match(html, /not tracked/);
});

test('turnovers: only from matches that tracked them', () => {
  const on = match({ id: 'm2', tracked: { turnovers: true } });
  const t = seasonTurnovers([match(), on], new Map([['p14', 'Ted Larch']]));
  assert.deepEqual([t.from, t.of, t.lost, t.lostInAttack, t.lostHow.error, t.players[0].name, t.players[0].lost], [1, 2, 2, 2, 2, 'Ted Larch', 2]);
  assert.match(turnoversHtml(t, []), /From <b>1 of 2<\/b> matches/);
  const none = turnoversHtml(seasonTurnovers([match()]), []);
  assert.match(none, /not tracked/);
  assert.doesNotMatch(none, /\b0\b/);
});

test('overview shows the last 3 only when there is something to compare', () => {
  const list = [1, 2, 3].map((n) => match({ id: `m${n}` }));
  assert.doesNotMatch(overviewHtml(seasonSummary(list), lastAndEarlier(list), []), /Last 3/);
  list.push(match({ id: 'm4' }));
  assert.match(overviewHtml(seasonSummary(list), lastAndEarlier(list), []), /Last 3<\/th><th>Earlier 1/);
});

test('years: newest first, no picker with one', () => {
  const years = seasonYears([{ date: '2027-01-02' }, { date: '2028-01-02' }, { date: '', createdAt: Date.UTC(2027, 5) }]);
  assert.deepEqual(years, ['2028', '2027']);
  assert.equal(yearSeg(['2027'], '2027'), '');
  assert.match(yearSeg(years, '2028'), /class="on" data-year="2028"/);
});

test('backed up line counts matches changed since the last file', () => {
  assert.equal(backupText([{ exportedAt: 5, changedAt: 4 }, { exportedAt: 5, changedAt: 6 }, {}]), '2 matches not backed up');
  assert.equal(backupText([{ exportedAt: 5 }]), '');
});

test('players sort by a column, both ways', () => {
  const p = (name, total, n, d) => ({ name, score: { total }, shooting: { n, d } });
  const list = [p('Bob', 5, 1, 2), p('Al', 9, 1, 4), p('Cy', 0, 0, 0)];
  const order = (sort) => sortPlayers(list, sort).map((x) => x.name);
  assert.deepEqual(order({ key: 'score' }), ['Al', 'Bob', 'Cy']);
  assert.deepEqual(order({ key: 'score', back: true }), ['Cy', 'Bob', 'Al']);
  assert.deepEqual(order({ key: 'name' }), ['Al', 'Bob', 'Cy']);
  assert.deepEqual(order({ key: 'shots' }), ['Bob', 'Al', 'Cy']); // no shots goes last
  assert.deepEqual(order(null), ['Bob', 'Al', 'Cy']);
});

test('reopen: in progress again, clock stopped where the last half ended', () => {
  const { log } = match();
  const meta = { id: 'm', status: 'finished', clock: { half: 2, runningSince: 123, bankedMs: 36 * 60000, played: { 1: 35 * 60000, 2: 36 * 60000 } } };
  const out = reopenMatch(meta, log, 999);
  assert.deepEqual([out.status, out.changedAt, out.clock], ['live', 999, { half: 2, runningSince: null, bankedMs: 36 * 60000, played: { 1: 35 * 60000 } }]);
  assert.equal(meta.status, 'finished');
  // Imported: the clock only knows how long each half ran.
  const imp = reopenMatch({ ...meta, clock: { half: 2, runningSince: null, bankedMs: 0, played: { 1: 1, 2: 34 * 60000 } } }, log, 1);
  assert.equal(imp.clock.bankedMs, 34 * 60000);
  // Nothing recorded: at least as late as the last event.
  assert.equal(reopenMatch({ ...meta, clock: undefined }, log, 1).clock.bankedMs, Math.max(...log.filter((e) => e.half === 2).map((e) => e.timeMs)));
});

test('match details: blank opposition or date is refused, the rest is kept', () => {
  const meta = { id: 'm', status: 'finished', opposition: 'A', date: '2027-01-01', competition: 'League', notes: 'wet' };
  assert.ok(editDetails(meta, { opposition: '  ', date: '2027-01-01' }, 1).problem);
  assert.ok(editDetails(meta, { opposition: 'B', date: '' }, 1).problem);
  assert.deepEqual(editDetails(meta, { opposition: ' New  Team ', date: '2027-01-02', venue: ' Home ', competition: 'Challenge' }, 7).meta,
    { id: 'm', status: 'finished', opposition: 'New Team', date: '2027-01-02', venue: 'Home', competition: 'Challenge', notes: 'wet', changedAt: 7 });
});

test('trusted: turnovers need the toggle, kickouts only an explicit off', () => {
  assert.deepEqual([trusted([match()], 'turnovers').from, trusted([match()], 'kickouts_ours').from], [0, 1]);
});
