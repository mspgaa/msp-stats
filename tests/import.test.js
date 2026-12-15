import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { eventsToCsv, matchHeader } from '../src/csv.js';
import { crc32, zipFiles } from '../src/zip.js';
import { csvToEvents, headerToMeta, matchesFromFiles, parseCsv, unzipFiles } from '../src/import.js';
import { makeLog } from './helpers.js';

function sampleMatch() {
  const { log, mk } = makeLog();
  mk('attack', 'point', { player: 14, playerId: 'p14', x: 120.3, y: 40.1 });
  mk('attack', 'turnover', { fromFree: true });
  mk('kickout', 'won_clean', { team: 'ours', x: 60, y: 20 }, { half: 2 });
  mk('opp_score', 'goal', { team: 'theirs', delta: -1 });
  mk('sub', 'standard', { player: 16, playerId: 'p16', offPlayer: 9, offPlayerId: 'p9' });
  log[1].deleted = true;
  const meta = {
    id: 'm1', opposition: 'Na Fianna, "B"', date: '2026-11-02', venue: 'Home', competition: 'League',
    camera: 'stand_side', notes: 'Wet, strong wind to the town end. #6 out injured.', tracked: { attacks: true }, lineup: [{ playerId: 'p14', name: 'Ann Murphy', number: 14, role: 'start' }],
    colours: { us: ['#d71920', '#ffffff'], them: ['#000000', '#ffff00'] }, createdAt: Date.parse('2026-11-02T14:00:00Z'),
  };
  return { log, meta };
}

test('import: CSV round trip keeps every event field (time to the second)', () => {
  const { log, meta } = sampleMatch();
  const back = csvToEvents(eventsToCsv(log, undefined, meta.lineup));
  assert.equal(back.length, log.length);
  for (const ev of log) {
    const b = back.find((e) => e.id === ev.id);
    for (const k of ['matchId', 'loggerId', 'seq', 'half', 'timeMs', 'type', 'outcome', 'team', 'player', 'playerId', 'x', 'y', 'offPlayer', 'offPlayerId', 'fromFree', 'delta', 'deleted']) {
      assert.deepEqual(b[k], ev[k], `${ev.id}.${k}`);
    }
  }
});

test('import: header round trip, imported match is finished', () => {
  const { meta } = sampleMatch();
  const m = headerToMeta(JSON.parse(JSON.stringify(matchHeader(meta))));
  for (const k of ['id', 'opposition', 'date', 'venue', 'competition', 'camera', 'notes', 'tracked', 'lineup', 'colours', 'createdAt']) assert.deepEqual(m[k], meta[k], k);
  assert.equal(m.status, 'finished');
  assert.equal(m.imported, true);
});

test('import: older files with no notes get empty notes', () => {
  const { meta } = sampleMatch();
  const h = JSON.parse(JSON.stringify(matchHeader(meta)));
  delete h.notes;
  assert.equal(headerToMeta(h).notes, '');
  assert.equal(matchHeader({ ...meta, notes: undefined }).notes, '');
});

test('import: real half lengths come back (sin-bin and report timing)', () => {
  const { meta } = sampleMatch();
  const played = { 1: 2160000, 2: 2100000 };
  const m = headerToMeta(JSON.parse(JSON.stringify(matchHeader({ ...meta, clock: { half: 2, bankedMs: 0, runningSince: null, played } }))));
  assert.deepEqual(m.clock.played, played);
});

test('import: unzip our own export and pair files by match', async () => {
  const { log, meta } = sampleMatch();
  const zip = zipFiles([
    { name: 'x_events.csv', text: eventsToCsv(log, undefined, meta.lineup) },
    { name: 'x_header.json', text: JSON.stringify(matchHeader(meta)) },
  ]);
  const files = await unzipFiles(zip);
  const { matches, problems } = matchesFromFiles(files);
  assert.deepEqual(problems, []);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].events.length, 5);
  assert.equal(matches[0].meta.clock.half, 2);
  assert.equal(matches[0].meta.opposition, 'Na Fianna, "B"');
});

test('import: compressed zips (re-zipped by Files/Windows) open too', async () => {
  const enc = new TextEncoder();
  const name = enc.encode('a.csv');
  const data = enc.encode('event_id,match_id\ne1,m1\n'.repeat(20));
  const comp = deflateRawSync(data);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
  const endRec = Buffer.alloc(22); endRec.writeUInt32LE(0x06054b50, 0); endRec.writeUInt16LE(1, 8); endRec.writeUInt16LE(1, 10);
  endRec.writeUInt32LE(46 + name.length, 12); endRec.writeUInt32LE(30 + name.length + comp.length, 16);
  const zip = Buffer.concat([local, name, comp, cd, name, endRec]);
  const [f] = await unzipFiles(new Uint8Array(zip));
  assert.equal(f.text, new TextDecoder().decode(data));
});

test('import: bad files are reported, not fatal', async () => {
  await assert.rejects(unzipFiles(new Uint8Array([1, 2, 3])), /Not a zip/);
  const { matches, problems } = matchesFromFiles([{ name: 'a.json', text: '{' }, { name: 'b.csv', text: 'event_id,match_id\ne1,zz\n' }]);
  assert.equal(matches.length, 0);
  assert.equal(problems.length, 2);
  assert.deepEqual(parseCsv('a,"b,""c"""\r\n1,2\r\n'), [['a', 'b,"c"'], ['1', '2']]);
});
