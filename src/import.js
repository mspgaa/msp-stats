// Import saved matches back onto the device (e.g. after an iPad reset).
// Reads the "Full match data" .zip (or its unzipped _events.csv and
// _header.json files) and turns them back into match info + events.

import { CONFIG } from './config.js';
import { newClock } from './clock.js';

// ---------- unzip ----------
// Reads the central directory, so it also copes with zips re-made by
// Files / Windows (compressed, sizes in a trailing data descriptor).
export async function unzipFiles(bytes) {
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
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // folder
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + size);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`Unsupported zip compression (${method})`);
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
      how: str(g('turnover_how')),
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
  const created = Date.parse(h.created_at ?? h.date ?? '') || 0;
  // Real half lengths (with added time) for sin-bin and report timing.
  const played = Object.fromEntries(Object.entries(h.half_lengths_played_ms ?? {}).map(([k, v]) => [Number(k), Number(v)]).filter(([, v]) => v > 0));
  const clock = { ...newClock(), half: h.last_half ?? newClock().half, played };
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
// Pairs headers with event files by match id.
// -> { matches: [{ meta, events }], problems: [string] }
export function matchesFromFiles(files) {
  const metas = new Map();
  const events = new Map();
  const problems = [];
  for (const f of files) {
    try {
      if (/\.json$/i.test(f.name)) {
        const meta = headerToMeta(JSON.parse(f.text));
        metas.set(meta.id, meta);
      } else if (/\.csv$/i.test(f.name)) {
        for (const ev of csvToEvents(f.text)) {
          if (!events.has(ev.matchId)) events.set(ev.matchId, []);
          events.get(ev.matchId).push(ev);
        }
      }
    } catch (err) {
      problems.push(`${f.name}: ${err.message}`);
    }
  }
  const matches = [];
  for (const [id, meta] of metas) {
    const evs = events.get(id) ?? [];
    const halves = evs.map((e) => e.half).filter((h) => h != null);
    if (halves.length) meta.clock = { ...meta.clock, half: Math.max(...halves) };
    matches.push({ meta, events: evs });
  }
  for (const id of events.keys()) if (!metas.has(id)) problems.push(`Events for match ${id} have no header file`);
  return { matches, problems };
}
