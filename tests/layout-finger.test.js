import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, WHO, GAP, guessKind, kinds, placeBlock } from '../src/ui/layout-finger.js';

const all = { opp_shots: true, kickouts_ours: true, kickouts_theirs: true };
const ev = (seq, type, outcome, more = {}) => ({ id: String(seq), seq, half: 1, type, outcome, deleted: false, ...more });

test('finger block: inside the pitch area and never over the spot', () => {
  for (const area of [{ x: 6, y: 125, w: 828, h: 471 }, { x: 6, y: 125, w: 828, h: 579 }, { x: 0, y: 90, w: 768, h: 471 }]) {
    for (const size of [BLOCK, WHO]) for (let i = 0; i <= 40; i++) for (let j = 0; j <= 20; j++) {
      const s = { x: area.x + (area.w * i) / 40, y: area.y + (area.h * j) / 20 };
      const b = placeBlock(s, area, size);
      assert.ok(b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h, JSON.stringify([s, b]));
      assert.ok(Math.max(b.x - s.x, s.x - b.x - b.w) >= GAP - 1, JSON.stringify([s, b]));
    }
  }
});

test('finger block: no spot goes to the panel edge', () => {
  const b = placeBlock({ x: null, y: 100 }, { x: 6, y: 125, w: 828, h: 471 }, WHO);
  assert.deepEqual([b.x + b.w, b.y], [834, 125]);
});

test('finger guess: a score or wide means the other team\'s kickout', () => {
  assert.equal(guessKind([ev(1, 'attack', 'point')], all, 1, 120), 'theirs');
  assert.equal(guessKind([ev(1, 'opp_shot', 'wide')], all, 1, 20), 'ours');
  assert.equal(guessKind([ev(1, 'opp_score', 'point', { delta: 1 })], all, 1, 120), 'ours');
  assert.equal(guessKind([ev(1, 'attack', 'wide'), ev(2, 'sub', 'standard'), ev(3, 'card', 'yellow')], all, 1, 20), 'theirs');
  assert.equal(guessKind([ev(1, 'attack', 'wide')], all, 1), 'theirs'); // no spot
});

test('finger guess: otherwise the end that was tapped', () => {
  for (const log of [[], [ev(1, 'kickout', 'won_clean')], [ev(1, 'attack', 'short')], [ev(1, 'attack', 'point', { deleted: true })]]) {
    assert.equal(guessKind(log, all, 1, 120), 'attack');
    assert.equal(guessKind(log, all, 1, 20), 'oppshot');
  }
  assert.equal(guessKind([ev(1, 'attack', 'point')], all, 2, 120), 'attack'); // new half: a throw-in
  assert.equal(guessKind([ev(1, 'opp_score', 'point', { delta: -1 })], all, 1, 120), 'attack');
});

test('finger guess and choices: only what is tracked', () => {
  assert.deepEqual(kinds({}), ['attack']);
  assert.deepEqual(kinds(all), ['attack', 'oppshot', 'ours', 'theirs']);
  for (const y of [null, 20, 120]) assert.equal(guessKind([ev(1, 'attack', 'point')], {}, 1, y), 'attack');
  assert.equal(guessKind([], { kickouts_ours: true }, 1, 20), 'ours');
});
