// Import saved matches back onto the device (e.g. after an iPad reset).
// Reads the "Full match data" .zip (or its unzipped _events.csv and
// _header.json files) and turns them back into match info + events.

import { CONFIG } from './config.js';
import { HALVES, newClock } from './clock.js';
import { EVENT_TYPES, TEAMS, howOptions } from './events.js';
import { crc32 } from './zip.js';

// ---------- unzip ----------
// Reads the central directory, so it also copes with zips re-made by
// Files / Windows (compressed, sizes in a trailing data descriptor).
export async function unzipFiles(bytes) {
  try { return await readZip(bytes); } catch (err) {
    // Reading past the end of a cut-off file, or squashed data that won't open.
    if (err instanceof RangeError || err instanceof TypeError) throw new Error('Broken zip file');
    throw err;
  }
}

async function readZip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let end = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('Not a zip file');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Broken zip file');
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || /(^|\/)(__MACOSX\/|\._)/.test(name)) continue; // folder, or a Mac's hidden copy
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + size);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`Unsupported zip compression (${method})`);
    if (crc32(data) !== crc) throw new Error(`${name} is damaged`);
    out.push({ name, text: dec.decode(data) });
  }
  return out;
}

async function inflateRaw(raw) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed zips');
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------- CSV ----------
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

const num = (s) => (s === '' || s == null ? null : Number(s));
const str = (s) => (s === '' || s == null ? null : s);
// An optional extra: one this version doesn't know is left out, not a reason to refuse the match.
const knownHow = (type, outcome, how) => (Object.keys(howOptions(type, outcome) ?? {}).includes(how) ? how : null);

// ---------- checks ----------
// One bad value stored on the device can break every page that adds it up, so
// a match with anything we can't use is turned away here, with the reason.
const ID = /^[\w#.-]{1,64}$/;
const isId = (v) => typeof v === 'string' && ID.test(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const numOrNone = (v) => v == null || Number.isFinite(v);

// What is wrong with an event, or null.
export function eventProblem(ev) {
  if (!isId(ev.id) || !isId(ev.matchId) || !isId(ev.loggerId)) return 'an event id is not valid';
  if (!has(EVENT_TYPES, ev.type)) return `event type "${ev.type}" is not known`;
  if (!has(EVENT_TYPES[ev.type].outcomes, ev.outcome)) return `${ev.type} outcome "${ev.outcome}" is not known`;
  if (!TEAMS.includes(ev.team)) return `team "${ev.team}" is not known`;
  if (!HALVES.some((h) => h.half === ev.half)) return 'an event has no valid half';
  if (!Number.isFinite(ev.timeMs) || ev.timeMs < 0) return 'an event has no valid time';
  if (!Number.isFinite(ev.seq)) return 'an event has no valid order number';
  if (!numOrNone(ev.x) || !numOrNone(ev.y)) return 'an event has a pitch spot that is not a number';
  if (!numOrNone(ev.player) || !numOrNone(ev.offPlayer)) return 'an event has a shirt number that is not a number';
  if ((ev.playerId != null && !isId(ev.playerId)) || (ev.offPlayerId != null && !isId(ev.offPlayerId))) return 'an event has a player id that is not valid';
  if (ev.type === 'opp_score' && !(Number.isFinite(ev.delta) && ev.delta)) return 'an opposition score has no amount';
  return null;
}

const HEX = /^#[0-9a-f]{6}$/i;
const twoColours = (c) => Array.isArray(c) && c.length === 2 && c.every((x) => typeof x === 'string' && HEX.test(x));
export const goodColours = (c) => isObject(c) && twoColours(c.us) && twoColours(c.them);
const goodPlayer = (p) => isObject(p) && isId(p.playerId) && typeof p.name === 'string' && numOrNone(p.number)
  && (p.position == null || typeof p.position === 'string') && ['start', 'sub'].includes(p.role);
const goodFlags = (f) => isObject(f) && Object.values(f).every((halves) => Array.isArray(halves) && halves.every(Number.isFinite));

function headerProblem(h) {
  if (!isId(h.match_id)) return 'the match id is not valid';
  for (const k of ['opposition', 'date', 'venue', 'competition', 'camera_position', 'notes']) if (h[k] != null && typeof h[k] !== 'string') return `${k} is not text`;
  if (h.lineup != null && !(Array.isArray(h.lineup) && h.lineup.every(goodPlayer))) return 'the team list is not valid';
  if (h.colours != null && !goodColours(h.colours)) return 'the team colours are not valid';
  if (h.tracked != null && !isObject(h.tracked)) return 'the list of tracked stats is not valid';
  if (h.unreliable != null && !goodFlags(h.unreliable)) return 'the "not confident" flags are not valid';
  return null;
}

// Match info already on the device (maybe from an import before these checks):
// swap anything the menu can't draw for a safe value.
export function safeMeta(m) {
  const text = (v) => (typeof v === 'string' ? v : '');
  return {
    ...m,
    opposition: text(m.opposition), date: text(m.date), venue: text(m.venue), competition: text(m.competition), notes: text(m.notes),
    lineup: Array.isArray(m.lineup) ? m.lineup.filter(goodPlayer) : [],
    colours: goodColours(m.colours) ? m.colours : undefined,
    tracked: isObject(m.tracked) ? m.tracked : {},
    unreliable: goodFlags(m.unreliable) ? m.unreliable : {},
    clock: isObject(m.clock) ? m.clock : newClock(),
  };
}

// One CSV (from eventsToCsv) -> events, as stored on the device.
// Times come back to the nearest second (that's what the file holds).
export function csvToEvents(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head?.includes('event_id')) throw new Error('Not a match events file');
  const col = Object.fromEntries(head.map((h, i) => [h, i]));
  return rows.map((r) => {
    const g = (k) => (col[k] == null ? '' : r[col[k]] ?? '');
    const timeMs = (num(g('match_time_s')) ?? 0) * 1000;
    return {
      id: g('event_id'),
      matchId: g('match_id'),
      loggerId: str(g('logger_id')) ?? 'A',
      seq: num(g('seq')),
      half: num(g('half')),
      timeMs,
      createdAt: null,
      type: g('event_type'),
      outcome: g('outcome'),
      team: str(g('team')) ?? 'ours',
      player: num(g('player')),
      playerId: str(g('player_id')),
      x: num(g('x')),
      y: num(g('y')),
      offPlayer: num(g('player_off')),
      offPlayerId: str(g('player_off_id')),
      fromFree: g('from_free') === '1',
      how: knownHow(g('event_type'), g('outcome'), g('turnover_how')),
      noPlayer: g('no_player') === '1',
      delta: num(g('delta')),
      deleted: g('deleted') === '1',
      ...(g('edited') === '1' ? { editedAt: 1 } : {}),
    };
  });
}

// Header JSON (from matchHeader) -> match info. Imported matches are
// finished: they show up in the saved list, never as a live match.
export function headerToMeta(h, cfg = CONFIG) {
  if (!h?.match_id) throw new Error('Not a match header file');
  const bad = headerProblem(h);
  if (bad) throw new Error(bad);
  const created = Date.parse(h.created_at ?? h.date ?? '') || 0;
  // Real half lengths (with added time) for sin-bin and report timing.
  const played = Object.fromEntries(Object.entries(h.half_lengths_played_ms ?? {}).map(([k, v]) => [Number(k), Number(v)]).filter(([, v]) => v > 0 && Number.isFinite(v)));
  const clock = { ...newClock(), half: newClock().half, played };
  return {
    id: h.match_id,
    opposition: h.opposition ?? '',
    date: h.date ?? '',
    venue: h.venue ?? '',
    competition: h.competition ?? 'League',
    camera: h.camera_position ?? '',
    notes: h.notes ?? '',
    ...(Number(h.half_length_min) > 0 ? { halfMin: Number(h.half_length_min) } : {}),
    tracked: h.tracked ?? {},
    unreliable: h.unreliable ?? {},
    lineup: h.lineup ?? [],
    colours: h.colours ?? { us: [...cfg.TEAM_COLOURS], them: [...cfg.OPP_COLOURS] },
    createdAt: created,
    status: 'finished',
    dir: 'right',
    clock,
    exportedAt: Date.parse(h.exported_at ?? '') || null,
    imported: true,
  };
}

// files: [{ name, text }] from any mix of zips' contents and loose files.
// Pairs headers with event files by match id. A match is taken whole or not at all.
// -> { matches: [{ meta, events }], problems: [string] }
export function matchesFromFiles(files) {
  const metas = new Map();
  const events = new Map(); // match id -> Map(event id -> event), so the same file twice counts once
  const named = new Map(); // match id -> "v Ballyvale (2027-03-06)"
  const emptyCsv = new Set(); // events files with no rows: a match with nothing logged
  const problems = [];
  const base = (name) => name.replace(/_(events\.csv|header\.json)$/i, '');
  for (const f of files) {
    let name = f.name;
    try {
      if (/\.json$/i.test(f.name)) {
        const h = JSON.parse(f.text);
        if (typeof h?.opposition === 'string') name = `v ${h.opposition}${typeof h.date === 'string' && h.date ? ` (${h.date})` : ''}`;
        if (h?.match_id) named.set(String(h.match_id), { name, bad: true });
        const meta = headerToMeta(h);
        named.set(meta.id, { name, bad: false });
        metas.set(meta.id, { meta, file: base(f.name) });
      } else if (/\.csv$/i.test(f.name)) {
        const evs = csvToEvents(f.text);
        if (!evs.length) emptyCsv.add(base(f.name));
        for (const ev of evs) {
          if (!events.has(ev.matchId)) events.set(ev.matchId, new Map());
          events.get(ev.matchId).set(ev.id, ev);
        }
      }
    } catch (err) {
      problems.push(`${name}: ${err instanceof SyntaxError ? 'the file is damaged' : err.message}`);
    }
  }
  const matches = [];
  for (const [id, { meta, file }] of metas) {
    const { name } = named.get(id);
    const evs = [...(events.get(id)?.values() ?? [])];
    // Without its events a match would sit in the list as a 0-0 draw.
    if (!evs.length && !emptyCsv.has(file)) { problems.push(`${name}: its events file is missing`); continue; }
    const bad = evs.map(eventProblem).find(Boolean);
    if (bad) { problems.push(`${name}: ${bad}`); continue; }
    if (evs.length) meta.clock = { ...meta.clock, half: Math.max(...evs.map((e) => e.half)) };
    matches.push({ meta, events: evs });
  }
  for (const id of events.keys()) if (!metas.has(id) && !named.get(id)?.bad) problems.push(`Events for match ${id.slice(0, 64)} have no header file`);
  return { matches, problems };
}
