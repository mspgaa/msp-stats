// Squad long list and the match-day team picked from it.
// Pure functions only: the screen and storage live elsewhere.

import { CONFIG } from './config.js';
import { activeEvents, sortEvents } from './log.js';

// Player buttons are laid out like the team sheet, top to bottom.
export const FORMATION_ROWS = [[1], [2, 3, 4], [5, 6, 7], [8, 9], [10, 11, 12], [13, 14, 15]];

const POSITIONS = /^(gk|gkp|fb|hb|mf|mid|hf|ff|df|def|fw|fwd|for|cb|wb|cf|chb|chf|cfb|cff|sub)$/i;

// Position tags (JJ, 2026-12-23): a player can have more than one, e.g. MID FOR.
// They live in the player's position text, so old lists ("CHB", "FF") already work.
export const POSITION_TAGS = Object.freeze(['GK', 'DEF', 'MID', 'FOR']);
const TAG_OF = Object.freeze({
  gk: 'GK', gkp: 'GK',
  fb: 'DEF', hb: 'DEF', df: 'DEF', def: 'DEF', cb: 'DEF', wb: 'DEF', chb: 'DEF', cfb: 'DEF',
  mf: 'MID', mid: 'MID',
  hf: 'FOR', ff: 'FOR', fw: 'FOR', fwd: 'FOR', for: 'FOR', cf: 'FOR', chf: 'FOR', cff: 'FOR',
});

// "MID FOR" -> ['MID', 'FOR'], "CHB" -> ['DEF'], "SUB" or empty -> []
export function positionTags(position) {
  const words = String(position ?? '').toLowerCase().split(/[^a-z]+/);
  const tags = new Set(words.map((w) => TAG_OF[w]).filter(Boolean));
  return POSITION_TAGS.filter((t) => tags.has(t));
}

// Add or remove one tag; returns the new position text.
export function togglePositionTag(position, tag) {
  const tags = new Set(positionTags(position));
  if (tags.has(tag)) tags.delete(tag); else tags.add(tag);
  return POSITION_TAGS.filter((t) => tags.has(t)).join(' ');
}

const isPositionText = (text) => text.split(/[\s/+&]+/).every((w) => POSITIONS.test(w));

// Text of a file saved from Excel or Numbers. UTF-8 if it really is, else the
// older Windows encoding, so "Seán" never turns into "Se?n".
export function decodeListFile(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

// Cells of one line. "Quoted" cells may hold commas.
function splitLine(line) {
  const out = [''];
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { out[out.length - 1] += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else out[out.length - 1] += c;
    } else if (c === '"' && !out.at(-1).trim()) { quoted = true; out[out.length - 1] = ''; }
    else if (/[,\t;]/.test(c)) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((p) => p.trim()).filter(Boolean);
}
// "Murphy, Sean" in one cell is surname first.
const nameOrder = (name) => { const [last, first, more] = name.split(',').map((x) => x.trim()); return first && last && more == null ? `${first} ${last}` : name; };

export const validNumber = (n) => Number.isInteger(n) && n >= 1 && n <= 99;

// Turn pasted or imported text into players. One player per line, e.g.
//   "14, Sean Murphy, FF"   or   "Sean Murphy\t14"   or just   "Sean Murphy"
// A header line (one containing the word "name") is skipped.
export function parseSquadText(text) {
  const players = [];
  for (const raw of String(text).replace(/^\ufeff/, '').split(/\r\n|\r|\n/)) {
    const parts = splitLine(raw);
    if (!parts.length || parts.some((p) => /^((player|full|first|last) ?)?name$/i.test(p))) continue;
    const digits = parts.filter((p) => /^\d+$/.test(p));
    const number = digits.map(Number).find(validNumber) ?? null;
    const posParts = parts.filter((p) => !digits.includes(p) && isPositionText(p));
    const name = parts.filter((p) => !digits.includes(p) && !posParts.includes(p)).map(nameOrder).join(' ').replace(/\s+/g, ' ');
    if (!name) continue;
    players.push({ name, number, position: posParts.join(' ').toUpperCase() });
  }
  return players;
}

// Add new players to the squad. A player with the same name (ignoring case)
// is updated rather than duplicated. newId() gives ids for new players.
export function mergeSquad(squad, incoming, newId) {
  const out = squad.map((p) => ({ ...p }));
  for (const inc of incoming) {
    const hit = out.find((p) => p.name.toLowerCase() === inc.name.toLowerCase());
    if (hit) {
      if (inc.number != null) hit.number = inc.number;
      // "SUB" on a match sheet must not wipe the tags a player already has.
      if (inc.position && (positionTags(inc.position).length || !positionTags(hit.position).length)) hit.position = inc.position;
    } else {
      out.push({ id: newId(), name: inc.name, number: inc.number ?? null, position: inc.position ?? '' });
    }
  }
  return sortSquad(out);
}

export function sortSquad(squad) {
  return [...squad].sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.name.localeCompare(b.name));
}

export function squadToCsv(squad) {
  const cell = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
  return ['number,name,position', ...sortSquad(squad).map((p) => [p.number, p.name, p.position].map(cell).join(','))].join('\n') + '\n';
}

// Irish (and other) surname particles: "Conor O Connor" -> "O Connor",
// "Padraig Mac Giolla Phadraig" -> "Mac Giolla Phadraig", "Tadhg de Búrca" -> "de Búrca".
const PARTICLES = new Set(['o', 'ó', 'ua', 'mac', 'mc', 'mag', 'ní', 'ni', 'nic', 'uí', 'ui', 'mhic', 'giolla', 'de', 'di', 'du', 'le', 'la', 'van', 'von']);
function splitName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  let i = parts.length - 1;
  while (i > 1 && PARTICLES.has(parts[i - 1].toLowerCase())) i -= 1;
  return { first: parts.length > 1 ? parts[0] : '', surname: parts.slice(Math.max(i, 0)).join(' ') };
}

// "Sean Murphy" -> "Murphy". Used in the PDF lists.
export function shortName(name) {
  return splitName(name).surname;
}

// Team name for tight spots (tabs, buttons, report tables): long names become
// initials, e.g. Gerald Griffins -> GG, Newcastle West -> NW.
export function shortTeam(name, max = CONFIG.SHORT_NAME_MAX) {
  if (name.length <= max) return name;
  const words = name.split(/[\s/-]+/).map((w) => w.replace(/[^\p{L}]/gu, '')).filter(Boolean);
  return words.length > 1 ? words.slice(0, 3).map((w) => w[0].toUpperCase()).join('') : name.slice(0, max);
}

// "Eoin Bosco Ryan" -> "Ryan E." (for the player buttons)
export function surnameInitial(name) {
  const { first, surname } = splitName(name);
  return first ? `${surname} ${first[0].toUpperCase()}.` : surname;
}

// Button names for a whole team: "Murphy S." unless two would read the same,
// then as much of the first name as it takes: "Murphy Sean", "Murphy Seam.".
// Returns a Map of full name -> button name.
export function buttonNames(names) {
  const out = new Map(names.map((n) => [n, surnameInitial(n)]));
  const groups = new Map();
  for (const [n, short] of out) groups.set(short, [...(groups.get(short) ?? []), n]);
  for (const same of groups.values()) {
    if (same.length < 2) continue;
    const given = new Map(same.map((n) => [n, n.trim().replace(/\s+/g, ' ').slice(0, -shortName(n).length).trim()]));
    for (const n of same) {
      const mine = given.get(n);
      const others = same.filter((x) => x !== n).map((x) => given.get(x).toLowerCase());
      let k = 1;
      while (k < mine.length && (mine[k - 1] === ' ' || others.some((o) => o.startsWith(mine.slice(0, k).toLowerCase())))) k += 1;
      if (mine) out.set(n, `${shortName(n)} ${mine.slice(0, k)}${k < mine.length ? '.' : ''}`);
    }
  }
  return out;
}

// picks: { playerId: { role: 'start'|'sub'|'out', number } }
// Returns the match-day lineup: starters first, then subs, each by number.
export function buildLineup(squad, picks) {
  return squad
    .filter((p) => picks[p.id] && picks[p.id].role !== 'out')
    .map((p) => ({ playerId: p.id, name: p.name, position: p.position, number: picks[p.id].number ?? p.number ?? null, role: picks[p.id].role }))
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'start' ? -1 : 1) || (a.number ?? 999) - (b.number ?? 999));
}

// Problems that stop a match starting (each number must point to one player).
export function lineupProblems(lineup) {
  const problems = [];
  const missing = lineup.filter((p) => p.number == null || Number.isNaN(p.number));
  const odd = lineup.filter((p) => !missing.includes(p) && !validNumber(p.number));
  if (odd.length) problems.push(`Numbers go from 1 to 99: ${odd.map((p) => p.name).join(', ')}`);
  if (missing.length) problems.push(`No number for ${missing.map((p) => p.name).join(', ')}`);
  const seen = new Map();
  for (const p of lineup) {
    if (p.number == null) continue;
    if (seen.has(p.number)) problems.push(`#${p.number} is given to ${seen.get(p.number)} and ${p.name}`);
    else seen.set(p.number, p.name);
  }
  return problems;
}

export function lineupEntry(lineup, number) {
  return (lineup ?? []).find((p) => p.number === number) ?? null;
}

// The 15 starting positions. A starter wearing 1-15 takes that position;
// anyone else fills the first free position.
export function startingSlots(lineup) {
  const slots = Array(15).fill(null);
  const starters = (lineup ?? []).filter((p) => p.role === 'start').sort((a, b) => (a.number ?? 999) - (b.number ?? 999));
  const rest = [];
  for (const p of starters) {
    if (p.number >= 1 && p.number <= 15 && !slots[p.number - 1]) slots[p.number - 1] = p;
    else rest.push(p);
  }
  for (const p of rest) {
    const i = slots.indexOf(null);
    if (i >= 0) slots[i] = p;
  }
  return slots;
}

// Who is on the pitch now: start from the starting 15 and replay every sub
// in the log. The sub takes the position of the player who went off.
// Undoing or deleting a sub event puts the player straight back.
// misfits: subs that can't have happened (the player coming off wasn't on, or
// the one coming on already was), usually after an earlier sub was changed.
export function fieldState(lineup, log) {
  const slots = startingSlots(lineup);
  const byId = new Map((lineup ?? []).map((p) => [p.playerId, p]));
  const misfits = [];
  for (const ev of sortEvents(activeEvents(log)).filter((e) => e.type === 'sub')) {
    const i = slots.findIndex((p) => p && p.playerId === ev.offPlayerId);
    const on = byId.get(ev.playerId);
    if (i >= 0 && on && !slots.includes(on)) slots[i] = on;
    else misfits.push(ev.id);
  }
  const onField = new Set(slots.filter(Boolean).map((p) => p.playerId));
  const bench = (lineup ?? []).filter((p) => !onField.has(p.playerId));
  return { slots, bench, misfits };
}

// ---------- match-day team picker (drag onto positions) ----------
// picks: { playerId: { role: 'start'|'sub', number } }. Not in picks = in the squad bank.
// Starters' number IS their position (1-15). Subs get a free number from 16 up,
// but can be given any number (1-15 too, when no one starts in it).

export function nextSubNumber(picks, first = 16) {
  const used = new Set(Object.values(picks).filter((p) => p && p.role !== 'out').map((p) => p.number));
  let n = first;
  while (used.has(n)) n += 1;
  return n;
}

// Tidy picks from an older match: a starter needs a free slot 1-15, else they become a sub;
// subs without a number get one, and a number that was typed is never changed
// (a clash is shown instead, see pickClashes). 'out' entries are dropped.
export function normalizePicks(picks, slots = 15) {
  const out = {};
  const taken = new Set();
  const entries = Object.entries(picks).filter(([, p]) => p && p.role !== 'out');
  for (const [id, p] of entries) {
    if (p.role === 'start' && Number.isInteger(p.number) && p.number >= 1 && p.number <= slots && !taken.has(p.number)) {
      out[id] = { role: 'start', number: p.number };
      taken.add(p.number);
    }
  }
  const subs = entries.filter(([id]) => !out[id]);
  for (const [id, p] of subs) if (p.role === 'sub' && p.number != null) out[id] = { role: 'sub', number: p.number };
  for (const [id] of subs) if (!out[id]) out[id] = { role: 'sub', number: nextSubNumber(out, slots + 1) };
  return out;
}

// Numbers worn by more than one picked player.
export function pickClashes(picks) {
  const seen = new Map();
  for (const p of Object.values(picks)) if (p && p.role !== 'out' && p.number != null) seen.set(p.number, (seen.get(p.number) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([number]) => number).sort((a, b) => a - b);
}

// Move a player. target: { slot: n } | { sub: true } | { bank: true }.
// Dropping on a taken position swaps: the player already there goes where the dragged one came from.
export function placePlayer(picks, id, target, slots = 15) {
  const next = { ...picks };
  const from = next[id] ?? null;
  if (target.bank) { delete next[id]; return next; }
  if (target.sub) {
    if (from?.role === 'sub') return next;
    delete next[id];
    next[id] = { role: 'sub', number: nextSubNumber(next, slots + 1) };
    return next;
  }
  const n = target.slot;
  const occupant = Object.keys(next).find((k) => k !== id && next[k].role === 'start' && next[k].number === n);
  if (occupant) {
    if (from?.role === 'start') next[occupant] = { role: 'start', number: from.number };
    else if (from?.role === 'sub') next[occupant] = { role: 'sub', number: from.number };
    else delete next[occupant];
  }
  next[id] = { role: 'start', number: n };
  return next;
}
