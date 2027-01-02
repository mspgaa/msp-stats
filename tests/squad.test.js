import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldState, startingSlots, buildLineup, lineupEntry, lineupProblems, mergeSquad, parseSquadText, shortName, squadToCsv } from '../src/squad.js';

test('paste accepts number, name and position in any order, skips headers', () => {
  const players = parseSquadText('Number,Name,Position\n14, Sean Murphy, FF\nCian O\'Brien\t3\nTom Kelly\n\n');
  assert.deepEqual(players, [
    { name: 'Sean Murphy', number: 14, position: 'FF' },
    { name: "Cian O'Brien", number: 3, position: '' },
    { name: 'Tom Kelly', number: null, position: '' },
  ]);
});

test('merging updates players with the same name instead of duplicating', () => {
  let n = 0;
  const id = () => `p${++n}`;
  let squad = mergeSquad([], parseSquadText('Sean Murphy, 14\nTom Kelly'), id);
  squad = mergeSquad(squad, parseSquadText('sean murphy, 11'), id);
  assert.equal(squad.length, 2);
  assert.equal(squad.find((p) => p.name === 'Sean Murphy').number, 11);
  assert.ok(squadToCsv(squad).startsWith('number,name,position\n11,Sean Murphy,'));
});

test('match-day lineup: starters first, numbers can change per game', () => {
  const squad = [
    { id: 'a', name: 'Sean Murphy', number: 14, position: 'FF' },
    { id: 'b', name: 'Tom Kelly', number: 9, position: '' },
    { id: 'c', name: 'Joe Bloggs', number: 20, position: '' },
  ];
  const lu = buildLineup(squad, { a: { role: 'start', number: 13 }, b: { role: 'sub', number: 9 }, c: { role: 'out' } });
  assert.deepEqual(lu.map((p) => [p.name, p.number, p.role]), [['Sean Murphy', 13, 'start'], ['Tom Kelly', 9, 'sub']]);
  assert.equal(lineupEntry(lu, 13).playerId, 'a');
  assert.deepEqual(lineupProblems(lu), []);
});

test('duplicate or missing numbers are flagged', () => {
  const lu = [
    { playerId: 'a', name: 'A', number: 5, role: 'start' },
    { playerId: 'b', name: 'B', number: 5, role: 'start' },
    { playerId: 'c', name: 'C', number: null, role: 'sub' },
  ];
  assert.equal(lineupProblems(lu).length, 2);
});

test('short name is the surname', () => {
  assert.equal(shortName('Sean Óg Murphy'), 'Murphy');
  assert.equal(shortName('Pelé'), 'Pelé');
});

test('subs swap into the position of the player going off, and undo restores', () => {
  const lineup = [
    ...Array.from({ length: 15 }, (_, i) => ({ playerId: `s${i + 1}`, name: `Starter ${i + 1}`, number: i + 1, role: 'start' })),
    { playerId: 'b1', name: 'Bench One', number: 22, role: 'sub' },
  ];
  assert.equal(startingSlots(lineup)[8].playerId, 's9');
  const sub = { id: 'e1', type: 'sub', outcome: 'standard', playerId: 'b1', player: 22, offPlayerId: 's9', offPlayer: 9, half: 1, timeMs: 600000, seq: 1, deleted: false };
  const after = fieldState(lineup, [sub]);
  assert.equal(after.slots[8].playerId, 'b1');
  assert.deepEqual(after.bench.map((p) => p.playerId), ['s9']);
  assert.equal(fieldState(lineup, [{ ...sub, deleted: true }]).slots[8].playerId, 's9');
});

test('a starter wearing an odd number fills the free position', () => {
  const lineup = [{ playerId: 'a', name: 'A', number: 1, role: 'start' }, { playerId: 'b', name: 'B', number: 21, role: 'start' }];
  const slots = startingSlots(lineup);
  assert.equal(slots[0].playerId, 'a');
  assert.equal(slots[1].playerId, 'b');
});

import { surnameInitial } from '../src/squad.js';
test('player buttons show surname and first initial', () => {
  assert.equal(surnameInitial('Eoin Bosco Ryan'), 'Ryan E.');
  assert.equal(surnameInitial('George Lloyd'), 'Lloyd G.');
  assert.equal(surnameInitial('Pele'), 'Pele');
});

import { placePlayer, normalizePicks, nextSubNumber } from '../src/squad.js';
test('team picker: drop on a position sets the number, swaps, subs get 16+', () => {
  let p = {};
  p = placePlayer(p, 'a', { slot: 14 });
  assert.deepEqual(p.a, { role: 'start', number: 14 });
  p = placePlayer(p, 'b', { slot: 3 });
  p = placePlayer(p, 'b', { slot: 14 }); // swap: a goes to 3
  assert.deepEqual([p.a, p.b], [{ role: 'start', number: 3 }, { role: 'start', number: 14 }]);
  p = placePlayer(p, 'c', { sub: true });
  p = placePlayer(p, 'd', { sub: true });
  assert.deepEqual([p.c.number, p.d.number], [16, 17]);
  p = placePlayer(p, 'c', { slot: 14 }); // sub onto a position: b becomes the sub, keeps 16
  assert.deepEqual([p.c, p.b], [{ role: 'start', number: 14 }, { role: 'sub', number: 16 }]);
  p = placePlayer(p, 'e', { slot: 3 }); // from the bank onto a taken spot: a back to the bank
  assert.equal(p.a, undefined);
  p = placePlayer(p, 'e', { bank: true });
  assert.equal(p.e, undefined);
  assert.equal(nextSubNumber({ x: { role: 'sub', number: 16 } }), 17);
});

test('old picks are tidied: duplicate or out-of-range starters become subs', () => {
  const p = normalizePicks({ a: { role: 'start', number: 3 }, b: { role: 'start', number: 3 }, c: { role: 'start', number: 22 }, d: { role: 'out', number: 1 }, e: { role: 'sub', number: null } });
  assert.deepEqual(p.a, { role: 'start', number: 3 });
  assert.equal(p.b.role, 'sub');
  assert.equal(p.c.role, 'sub');
  assert.equal(p.d, undefined);
  assert.equal(new Set([p.b.number, p.c.number, p.e.number]).size, 3);
});

test('surnames keep their particles (O, Mac, de, Ní...)', () => {
  assert.equal(surnameInitial('Conor O Connor'), 'O Connor C.');
  assert.equal(surnameInitial('Padraig Mac Giolla Phadraig'), 'Mac Giolla Phadraig P.');
  assert.equal(surnameInitial('Tadhg de Búrca'), 'de Búrca T.');
  assert.equal(surnameInitial('Seán Ó Sé'), 'Ó Sé S.');
  assert.equal(surnameInitial("Cian O'Brien"), "O'Brien C.");
  assert.equal(shortName('Sean Óg Murphy'), 'Murphy');
  assert.equal(shortName('Conor O Connor'), 'O Connor');
  assert.equal(surnameInitial(''), '');
});

test('FW / DF / GKP are read as positions, not names', () => {
  const p = parseSquadText('41, Padraig Mac Giolla Phadraig, FW\n44, Tadhg de Búrca, DF\n1, Ann Keeper, GKP');
  assert.deepEqual(p.map((x) => [x.name, x.position]), [['Padraig Mac Giolla Phadraig', 'FW'], ['Tadhg de Búrca', 'DF'], ['Ann Keeper', 'GKP']]);
});

import { buttonNames, decodeListFile, pickClashes } from '../src/squad.js';
test('two players who shorten the same get more of the first name', () => {
  const n = buttonNames(['Sean Murphy', 'Seamus Murphy', 'Tom Murphy', 'Sean O Brien', 'Sean Og Ryan', 'Sean Ryan', 'Ann Daly', 'Ann Daly']);
  assert.deepEqual([...n.values()], ['Murphy Sean', 'Murphy Seam.', 'Murphy T.', 'O Brien S.', 'Ryan Sean O.', 'Ryan Sean', 'Daly A.']);
  assert.deepEqual([...buttonNames(['Sean Murphy', 'Shane Murphy']).values()], ['Murphy Se.', 'Murphy Sh.']);
});

test('typed sub numbers are kept, clashes are listed, 1-15 is allowed', () => {
  const p = normalizePicks({ a: { role: 'sub', number: 16 }, b: { role: 'sub', number: 16 }, c: { role: 'sub', number: 5 }, d: { role: 'sub', number: null }, e: { role: 'start', number: 4 } });
  assert.deepEqual([p.a.number, p.b.number, p.c.number, p.d.number], [16, 16, 5, 17]);
  assert.deepEqual(pickClashes(p), [16]);
  assert.deepEqual(pickClashes({ a: { role: 'start', number: 5 }, b: { role: 'sub', number: 5 } }), [5]);
  assert.match(lineupProblems([{ name: 'X', number: 120 }])[0], /1 to 99/);
});

test('team list files: quoted cells, surname first, odd numbers, old Windows accents', () => {
  const p = parseSquadText('\ufeffNumber,Player name,Position\r\n14,"Murphy, Sean",FF\r100,"Tom ""Tucker"" Kelly"\n0;Joe Daly;MID');
  assert.deepEqual(p, [{ name: 'Sean Murphy', number: 14, position: 'FF' }, { name: 'Tom "Tucker" Kelly', number: null, position: '' }, { name: 'Joe Daly', number: null, position: 'MID' }]);
  const utf8 = new TextEncoder().encode('Seán Ó Sé');
  assert.equal(decodeListFile(utf8.buffer), 'Seán Ó Sé');
  assert.equal(decodeListFile(new Uint8Array([0x53, 0x65, 0xe1, 0x6e]).buffer), 'Seán');
});

test('a sub that no longer fits is skipped and reported', () => {
  const lineup = Array.from({ length: 18 }, (_, i) => ({ playerId: `p${i + 1}`, name: `A P${i + 1}`, number: i + 1, role: i < 15 ? 'start' : 'sub' }));
  const sub = (seq, on, off) => ({ id: `s${seq}`, seq, half: 1, timeMs: seq, type: 'sub', outcome: 'standard', playerId: `p${on}`, offPlayerId: `p${off}` });
  assert.deepEqual(fieldState(lineup, [sub(1, 16, 10), sub(2, 17, 16)]).misfits, []);
  const f = fieldState(lineup, [sub(1, 18, 10), sub(2, 17, 16), sub(3, 18, 11)]); // 16 never came on; 18 is on already
  assert.deepEqual(f.misfits, ['s2', 's3']);
  assert.equal(f.slots[9].number, 18);
  assert.equal(f.slots[10].number, 11);
});
