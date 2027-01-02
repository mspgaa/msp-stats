import test from 'node:test';
import assert from 'node:assert/strict';
import { getLayout, nextTab, setLayout } from '../src/ui/layouts.js';

const all = { kickouts_ours: true, kickouts_theirs: true, opp_shots: true };
const next = (type, outcome, tracked = all, more = {}) => nextTab({ type, outcome, ...more }, tracked);

test('next up: a score or wide opens the other team\'s kickout', () => {
  for (const o of ['point', 'two_point', 'goal', 'wide']) {
    assert.equal(next('attack', o), 'theirs', o);
    assert.equal(next('opp_shot', o), 'ours', o);
  }
  assert.equal(next('opp_score', 'point', all, { delta: 1 }), 'ours');
});

test('next up: ball still in play', () => {
  for (const o of ['short', 'blocked', 'turnover']) assert.equal(next('attack', o), null, o);
  for (const o of ['short', 'blocked']) assert.equal(next('opp_shot', o), 'attack', o);
  assert.equal(next('kickout', 'won_clean'), 'attack');
  for (const t of ['card', 'sub', 'turnover', 'throw_in']) assert.equal(next(t, 'won'), null, t);
  assert.equal(next('opp_score', 'point', all, { delta: -1 }), null);
});

test('next up: never opens a kickout tab that is not tracked', () => {
  assert.equal(next('attack', 'point', { kickouts_ours: true }), 'attack');
  assert.equal(next('opp_shot', 'wide', { kickouts_theirs: true }), 'attack');
});

test('match screen: Next up unless Tabs was picked', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = {};
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } });
  try {
    assert.equal(getLayout(), 'next');
    setLayout('tabs');
    assert.equal(getLayout(), 'tabs');
    store['msp.layout'] = 'board'; // a version that is gone
    assert.equal(getLayout(), 'next');
  } finally {
    if (real) Object.defineProperty(globalThis, 'localStorage', real); else delete globalThis.localStorage;
  }
});
