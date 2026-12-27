import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFileSync, readdirSync } from 'node:fs';
import { matchConfig } from '../src/config.js';
import { eventsToCsv, matchHeader } from '../src/csv.js';
import { crc32, zipFiles } from '../src/zip.js';
import { csvToEvents, headerToMeta, matchesFromFiles, parseCsv, safeMeta, unzipFiles } from '../src/import.js';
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
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc32(data), 16);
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

// ---------- bad files are turned away with the reason ----------
const filesFor = ({ header = (h) => h, csv = (t) => t } = {}) => {
  const { log, meta } = sampleMatch();
  return [
    { name: 'x_events.csv', text: csv(eventsToCsv(log, undefined, meta.lineup)) },
    { name: 'x_header.json', text: JSON.stringify(header(JSON.parse(JSON.stringify(matchHeader(meta))))) },
  ];
};

test('import: anything the app cannot use rejects that match and names it', () => {
  const cases = [
    [{ csv: (t) => t.replace('attack,point', 'attack,saved') }, /attack outcome "saved" is not known/],
    [{ csv: (t) => t.replace('attack,point', 'attack,constructor') }, /outcome "constructor" is not known/],
    [{ csv: (t) => t.replace('attack,point', 'penalty,point') }, /event type "penalty"/],
    [{ csv: (t) => t.replace('kickout,won_clean,ours', 'kickout,won_clean,us') }, /team "us"/],
    [{ csv: (t) => t.replace('120.3', 'wide') }, /pitch spot/],
    [{ csv: (t) => t.replaceAll('p14', 'p14<b>') }, /player id/],
    [{ header: (h) => ({ ...h, lineup: { a: 1 } }) }, /team list/],
    [{ header: (h) => ({ ...h, lineup: [{ ...h.lineup[0], playerId: '"><img>' }] }) }, /team list/],
    [{ header: (h) => ({ ...h, colours: { us: 5, them: 5 } }) }, /colours/],
    [{ header: (h) => ({ ...h, colours: { us: ['red', '#ffffff'], them: ['#000000', '#ffffff'] } }) }, /colours/],
    [{ header: (h) => ({ ...h, match_id: 'm1"' }) }, /match id/],
  ];
  for (const [change, why] of cases) {
    const { matches, problems } = matchesFromFiles(filesFor(change));
    assert.equal(matches.length, 0, String(why));
    assert.match(problems[0], why);
    assert.match(problems[0], /^v Na Fianna, "B" \(2026-11-02\)/);
  }
});

test('import: one bad match does not stop a good one', () => {
  const bad = filesFor({ header: (h) => ({ ...h, match_id: 'm2', colours: 1 }), csv: (t) => t.replaceAll(',m1,', ',m2,') });
  const { matches, problems } = matchesFromFiles([...bad, ...filesFor()]);
  assert.deepEqual(matches.map((m) => m.meta.id), ['m1']);
  assert.equal(problems.length, 1);
});

test('import: a header with no events file is not added as a 0-0', () => {
  const [csv, header] = filesFor();
  const alone = matchesFromFiles([header]);
  assert.equal(alone.matches.length, 0);
  assert.match(alone.problems[0], /events file is missing/);
  // A match with nothing logged still has an (empty) events file.
  const empty = matchesFromFiles([header, { ...csv, text: `${csv.text.split('\n')[0]}\n` }]);
  assert.equal(empty.matches.length, 1);
  // The same file picked twice is counted once.
  assert.equal(matchesFromFiles([header, csv, csv]).matches[0].events.length, 5);
});

test('import: a damaged zip is refused', async () => {
  const zip = Buffer.from(zipFiles(filesFor()));
  zip.write('attack,goalx', zip.indexOf('attack,point'));
  await assert.rejects(unzipFiles(zip), /x_events.csv is damaged/);
  const whole = zipFiles(filesFor());
  await assert.rejects(unzipFiles(whole.subarray(0, whole.length >> 1)), /Not a zip/);
});

test('import: exports from older versions (v2 to v8) still come in', () => {
  const newer = { 8: ['no_player'], 6: ['turnover_how'], 4: ['app_version'], 3: ['men_us', 'men_them', 'unreliable'] };
  for (let v = 8; v >= 2; v--) {
    const gone = Object.entries(newer).filter(([since]) => since > v).flatMap(([, cols]) => cols);
    const old = (text) => {
      const [head, ...rows] = parseCsv(text);
      const keep = head.map((h) => !gone.includes(h));
      return [head, ...rows].map((r) => r.filter((_, i) => keep[i]).join(',')).join('\n');
    };
    const header = (h) => { const o = { ...h, data_format_version: v }; if (v < 7) for (const k of ['notes', 'camera_position', 'colours', 'unreliable', 'half_length_min', 'half_lengths_played_ms']) delete o[k]; return o; };
    const { matches, problems } = matchesFromFiles(filesFor({ csv: old, header }));
    assert.deepEqual(problems, [], `v${v}`);
    assert.equal(matches[0].events.length, 5);
  }
});

test('import: every sample match comes in and exports the same events again', async () => {
  const dir = new URL('../analysis/sample-data/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.zip'))) {
    const files = await unzipFiles(readFileSync(new URL(f, dir)));
    const { matches, problems } = matchesFromFiles(files);
    assert.deepEqual(problems, [], f);
    const [{ meta, events }] = matches;
    const csv = files.find((x) => x.name.endsWith('.csv')).text;
    // Not the app version (stamped at export), minute or kickout zone: those two were worked out before the time and spot were rounded.
    const raw = (text) => parseCsv(text).map((r) => r.filter((_, i) => ![1, 8, 21, 22].includes(i)));
    assert.deepEqual(raw(eventsToCsv(events, matchConfig(meta), meta.lineup, meta.clock.played, meta.unreliable)), raw(csv), f);
  }
});

test('export: match_minute is the same after a round trip', () => {
  const { log, mk } = makeLog();
  mk('attack', 'point', { player: 1 }).timeMs = 59700; // 59.7 s is minute 0, not 1
  const text = eventsToCsv(log);
  assert.equal(csvToEvents(text)[0].timeMs, 59000);
  assert.equal(eventsToCsv(csvToEvents(text)), text);
});

test('safeMeta: bad info already on the device cannot stop the menu', () => {
  const m = safeMeta({ id: 'x', opposition: { a: 1 }, date: 5, lineup: { a: 1 }, colours: { us: 5 }, tracked: null });
  assert.deepEqual([m.opposition, m.date, m.lineup, m.colours, m.tracked], ['', '', [], undefined, {}]);
  const { meta } = sampleMatch();
  for (const k of Object.keys(meta)) assert.deepEqual(safeMeta(meta)[k], meta[k], k);
});
