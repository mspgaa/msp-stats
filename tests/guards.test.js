// Guards from the Oola match (2026-12-13): a double-logged kickout and a shot
// spot tapped at the wrong end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { shotSpotFix } from '../src/pitch.js';
import { repeatKickout, deleteEvent } from '../src/log.js';
import { makeLog } from './helpers.js';

const { lengthM: L, widthM: W } = CONFIG.PITCH;

test('our shot in our own half beyond the 65 is turned round', () => {
  const f = shotSpotFix(20, 30, 'ours');
  assert.deepEqual(f, { x: W - 20, y: L - 30, flipped: true });
});

test('their shot at our attacking end is turned round (the Oola point)', () => {
  const f = shotSpotFix(26.6, 124.4, 'theirs');
  assert.equal(f.flipped, true);
  assert.ok(Math.abs(f.x - 58.4) < 1e-9 && Math.abs(f.y - 15.6) < 1e-9);
});

test('normal shots and long ones up to the 65 are left alone', () => {
  assert.equal(shotSpotFix(40, 120, 'ours').flipped, false);
  assert.equal(shotSpotFix(40, L - CONFIG.SHOT_MAX_M, 'ours').flipped, false);
  assert.equal(shotSpotFix(40, 14, 'theirs').flipped, false);
  assert.equal(shotSpotFix(40, CONFIG.SHOT_MAX_M, 'theirs').flipped, false);
  assert.equal(shotSpotFix(40, CONFIG.SHOT_MAX_M + 1, 'theirs').flipped, true);
});

test('no spot: nothing to fix', () => {
  assert.deepEqual(shotSpotFix(null, null, 'ours'), { x: null, y: null, flipped: false });
});

test('second kickout by the same team with nothing between is caught', () => {
  const { log, mk } = makeLog();
  const ko = mk('kickout', 'won_clean', { team: 'ours', x: 14, y: 28 });
  assert.equal(repeatKickout(log, 'ours'), ko);
  assert.equal(repeatKickout(log, 'theirs'), null);
});

test('subs and cards between do not count as play', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'won_clean', { team: 'ours' });
  mk('sub', 'standard', { player: 16, offPlayer: 15 });
  mk('card', 'yellow', { team: 'theirs' });
  assert.ok(repeatKickout(log, 'ours'));
});

test('any play between, or a deleted kickout, clears it', () => {
  const { log, mk } = makeLog();
  mk('kickout', 'lost_break', { team: 'ours' });
  mk('opp_shot', 'wide', { x: 40, y: 20 });
  assert.equal(repeatKickout(log, 'ours'), null);
  const { log: l2, mk: m2 } = makeLog();
  m2('attack', 'wide', { player: 14 });
  const k = m2('kickout', 'won_clean', { team: 'theirs' });
  assert.equal(repeatKickout(deleteEvent(l2, k.id, 0), 'theirs'), null);
  assert.equal(repeatKickout([], 'ours'), null);
});
