import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkPlayers, playerProfile } from '../src/stats/players.js';
import { mergeSquad, parseSquadText, positionTags, togglePositionTag } from '../src/squad.js';
import { makeLog } from './helpers.js';

const line = (ids) => ids.map(([playerId, name, number, role = 'start']) => ({ playerId, name, number, role, position: '' }));

test('position tags: more than one, old position names, SUB means none', () => {
  assert.deepEqual(positionTags('MID FOR'), ['MID', 'FOR']);
  assert.deepEqual(positionTags('for/mid'), ['MID', 'FOR']);
  assert.deepEqual(positionTags('CHB'), ['DEF']);
  assert.deepEqual(positionTags('GK'), ['GK']);
  assert.deepEqual(positionTags('SUB'), []);
  assert.deepEqual(positionTags(undefined), []);
  assert.equal(togglePositionTag('FOR', 'MID'), 'MID FOR');
  assert.equal(togglePositionTag('MID FOR', 'MID'), 'FOR');
  assert.equal(togglePositionTag('SUB', 'DEF'), 'DEF');
  assert.equal(togglePositionTag('DEF', 'DEF'), '');
});

test('team list text: two tags in one cell or two, and SUB never wipes tags', () => {
  assert.deepEqual(parseSquadText('9, Tom Kelly, MID FOR\n10, Joe Daly, MID, FOR').map((p) => [p.name, p.position]), [['Tom Kelly', 'MID FOR'], ['Joe Daly', 'MID FOR']]);
  const squad = [{ id: 'a', name: 'Tom Kelly', number: 9, position: 'MID FOR' }];
  assert.equal(mergeSquad(squad, parseSquadText('17, Tom Kelly, SUB'), () => 'x')[0].position, 'MID FOR');
  assert.equal(mergeSquad(squad, parseSquadText('17, Tom Kelly, DEF'), () => 'x')[0].position, 'DEF');
});

test('profile adds up scores, shots, turnovers and cards over matches', () => {
  const a = makeLog();
  const me = { player: 14, playerId: 'p14' };
  a.mk('attack', 'goal', { ...me, x: 40, y: 130 });
  a.mk('attack', 'two_point', { ...me, fromFree: true });
  a.mk('attack', 'wide', me);
  a.mk('attack', 'turnover', { ...me, how: 'error' });
  a.mk('turnover', 'won', { ...me, how: 'forced' });
  a.mk('turnover', 'won', me);
  a.mk('turnover', 'lost', me);
  a.mk('card', 'yellow', { ...me, team: 'ours' });
  a.mk('attack', 'point', { player: 13, playerId: 'p13' });
  a.mk('attack', 'point', me).deleted = true;
  const b = makeLog();
  b.mk('attack', 'point', me);
  const lineup = line([['p14', 'Tom Lloyd', 14], ['p13', 'Joe Daly', 13]]);
  const { matches, players } = linkPlayers([
    { meta: { id: 'm1', date: '2027-01-01', opposition: 'A', tracked: { turnovers: true }, lineup }, log: a.log },
    { meta: { id: 'm2', date: '2027-02-01', opposition: 'B', tracked: {}, lineup }, log: b.log },
  ], [{ id: 'p14', name: 'Tom Lloyd', number: 14, position: 'FF' }]);
  const p = playerProfile(players.find((x) => x.id === 'p14'), matches);
  assert.deepEqual([p.games, p.started, p.tags, p.listed], [2, 2, ['FOR'], true]);
  assert.deepEqual(p.score, { goals: 1, points: 3, total: 6 });
  assert.deepEqual([p.play.total, p.free.total], [4, 2]);
  assert.deepEqual([p.shooting.n, p.shooting.d], [3, 4]);
  assert.deepEqual(p.turnovers, { tracked: 1, won: 2, lost: 2, wonPerGame: 2, wonHow: { forced: 1 }, lostHow: { error: 1 } });
  assert.deepEqual(p.cards, { yellow: 1, black: 0, red: 0 });
  assert.deepEqual(p.matches.map((m) => [m.id, m.score.total, m.turnoversTracked]), [['m2', 1, false], ['m1', 5, true]]); // newest first
});

test('games: a sub counts once on, an unused sub does not', () => {
  const a = makeLog();
  a.mk('sub', 'standard', { player: 16, playerId: 's1', offPlayer: 14, offPlayerId: 'p14' });
  const lineup = line([['p14', 'Tom Lloyd', 14], ['s1', 'Sub One', 16, 'sub'], ['s2', 'Sub Two', 17, 'sub']]);
  const { matches, players } = linkPlayers([{ meta: { id: 'm1', lineup }, log: a.log }], []);
  const games = Object.fromEntries(players.map((p) => { const r = playerProfile(p, matches); return [p.id, [r.games, r.started]]; }));
  assert.deepEqual(games, { p14: [1, 1], s1: [1, 0], s2: [0, 0] });
});

test('kickouts go to whoever was in goal at the time', () => {
  const a = makeLog();
  a.mk('kickout', 'won_clean', { team: 'ours', x: 40, y: 30 });
  a.mk('kickout', 'lost_break', { team: 'ours', x: 40, y: 80 });
  a.mk('kickout', 'won_clean', { team: 'theirs', x: 40, y: 80 });
  a.mk('sub', 'standard', { player: 16, playerId: 'k2', offPlayer: 1, offPlayerId: 'k1' });
  a.mk('kickout', 'won_break', { team: 'ours', x: 40, y: 60 });
  const { matches, players } = linkPlayers([{ meta: { id: 'm1', lineup: line([['k1', 'Keeper One', 1], ['k2', 'Keeper Two', 16, 'sub']]) }, log: a.log }], []);
  const [one, two] = players.map((p) => playerProfile(p, matches).kickouts);
  assert.deepEqual([one.all.n, one.all.d, two.all.n, two.all.d], [1, 2, 1, 1]);
  assert.deepEqual([one.byDepth.short.n, one.byDepth.long.d, two.byDepth.mid.n], [1, 1, 1]);
});

test('same player under a new id (new iPad, imported matches) is one profile', () => {
  const a = makeLog();
  a.mk('attack', 'point', { player: 14, playerId: 'old' });
  const b = makeLog();
  b.mk('attack', 'goal', { player: 14, playerId: 'new' });
  const { matches, players } = linkPlayers([
    { meta: { id: 'm1', lineup: line([['old', 'tom  lloyd', 14]]) }, log: a.log },
    { meta: { id: 'm2', lineup: line([['new', 'Tom Lloyd', 14]]) }, log: b.log },
  ], [{ id: 'new', name: 'Tom Lloyd', position: '' }]);
  assert.equal(players.length, 1);
  assert.deepEqual([playerProfile(players[0], matches).games, playerProfile(players[0], matches).score.total], [2, 4]);
});
