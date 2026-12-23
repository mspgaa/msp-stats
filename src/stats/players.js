// Player profiles across saved matches (JJ, 2026-12-23). Everything is
// rebuilt from the event logs, so a fixed event fixes the profile too.

import { CONFIG } from '../config.js';
import { activeEvents, sortEvents } from '../log.js';
import { isScore, isShot, outcomeDef } from '../events.js';
import { kickoutZone, ZONE_DEPTHS } from '../pitch.js';
import { positionTags, sortSquad, startingSlots } from '../squad.js';
import { ratio } from './util.js';

const nameKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// The same player can have two ids: a new iPad (or a re-added Home Screen app)
// makes its own team list, then old matches are imported. Match by id first,
// then by name, so one person never shows up twice.
// matches: [{ meta, log }] -> { matches (ids lined up), players: [{ id, name, number, tags, listed }] }
export function linkPlayers(matches, squad) {
  const players = new Map(sortSquad(squad).map((p) => [p.id, { id: p.id, name: p.name, number: p.number ?? null, tags: positionTags(p.position), listed: true }]));
  const byName = new Map([...players.values()].map((p) => [nameKey(p.name), p.id]));
  const linked = matches.map(({ meta, log }) => {
    const ids = new Map();
    for (const l of meta.lineup ?? []) {
      let id = players.has(l.playerId) ? l.playerId : byName.get(nameKey(l.name));
      if (!id) {
        id = l.playerId;
        players.set(id, { id, name: l.name, number: null, tags: positionTags(l.position), listed: false });
        byName.set(nameKey(l.name), id);
      }
      ids.set(l.playerId, id);
    }
    const to = (id) => ids.get(id) ?? id;
    return {
      meta: { ...meta, lineup: (meta.lineup ?? []).map((l) => ({ ...l, playerId: to(l.playerId) })) },
      log: log.map((ev) => (ev.playerId || ev.offPlayerId ? { ...ev, playerId: to(ev.playerId), offPlayerId: to(ev.offPlayerId) } : ev)),
    };
  });
  return { matches: linked, players: [...players.values()] };
}

// Our kickouts with the goalkeeper of the moment: whoever is in position 1
// after the subs made so far.
function keeperKickouts(lineup, events) {
  let keeper = startingSlots(lineup)[0]?.playerId ?? null;
  const inLineup = new Set(lineup.map((p) => p.playerId));
  const out = [];
  for (const ev of sortEvents(events)) {
    if (ev.type === 'sub' && keeper && ev.offPlayerId === keeper && inLineup.has(ev.playerId)) keeper = ev.playerId;
    if (ev.type === 'kickout' && ev.team === 'ours' && keeper) out.push({ ev, keeper });
  }
  return out;
}

const emptyScore = () => ({ goals: 0, points: 0, total: 0 });
function addScore(s, ev, cfg) {
  const kind = outcomeDef('attack', ev.outcome).score;
  if (kind === 'goal') s.goals += 1; else s.points += cfg.SCORE_VALUES[kind];
  s.total += cfg.SCORE_VALUES[kind];
}

// One player in one match, or null if they didn't play.
function playerMatch(id, { meta, log }, cfg) {
  const lineup = meta.lineup ?? [];
  const events = activeEvents(log);
  const mine = events.filter((ev) => ev.playerId === id && ev.team !== 'theirs');
  const started = lineup.some((p) => p.playerId === id && p.role === 'start');
  const kicks = keeperKickouts(lineup, events).filter((k) => k.keeper === id).map((k) => k.ev);
  if (!started && !mine.length) return null; // coming on is an event too
  const shots = mine.filter(isShot);
  const score = emptyScore();
  shots.filter(isScore).forEach((ev) => addScore(score, ev, cfg));
  // An attack that ends in a turnover is a turnover lost, always logged.
  // The Turnovers toggle adds turnovers won and the ones lost before an attack.
  const inAttack = mine.filter((ev) => ev.type === 'attack' && ev.outcome === 'turnover');
  return {
    id: meta.id, date: meta.date, opposition: meta.opposition, competition: meta.competition, started, score, shots,
    scored: shots.filter(isScore).length,
    turnoversTracked: !!meta.tracked?.turnovers,
    won: mine.filter((ev) => ev.type === 'turnover' && ev.outcome === 'won'),
    lost: [...inAttack, ...mine.filter((ev) => ev.type === 'turnover' && ev.outcome === 'lost')],
    cards: mine.filter((ev) => ev.type === 'card').map((ev) => ev.outcome),
    kickouts: kicks,
  };
}

function countHow(events) {
  const out = {};
  for (const ev of events) if (ev.how) out[ev.how] = (out[ev.how] ?? 0) + 1;
  return out;
}

const kept = (kos) => ratio(kos.filter((ev) => outcomeDef('kickout', ev.outcome).won).length, kos.length);

// matches must come from linkPlayers. Newest match first in `matches`.
export function playerProfile(player, matches, cfg = CONFIG) {
  const rows = matches.map((m) => playerMatch(player.id, m, cfg)).filter(Boolean)
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const all = (k) => rows.flatMap((r) => r[k]);
  const shots = all('shots');
  const score = emptyScore();
  const play = emptyScore();
  const free = emptyScore();
  for (const ev of shots.filter(isScore)) { addScore(score, ev, cfg); addScore(ev.fromFree ? free : play, ev, cfg); }
  const accuracy = (list) => ratio(list.filter(isScore).length, list.length);
  const kos = all('kickouts');
  const won = all('won');
  const lost = all('lost');
  const cards = all('cards');
  const tracked = rows.filter((r) => r.turnoversTracked).length;
  return {
    ...player,
    games: rows.length,
    started: rows.filter((r) => r.started).length,
    score, play, free,
    shooting: accuracy(shots),
    shots: shots.map((ev) => ({ ...ev, scored: isScore(ev) })),
    turnovers: {
      tracked, won: won.length, lost: lost.length,
      wonPerGame: tracked ? Math.round((won.length / tracked) * 10) / 10 : null,
      wonHow: countHow(won), lostHow: countHow(lost),
    },
    cards: { yellow: cards.filter((c) => c === 'yellow').length, black: cards.filter((c) => c === 'black').length, red: cards.filter((c) => c === 'red').length },
    kickouts: {
      all: kept(kos),
      byDepth: Object.fromEntries(ZONE_DEPTHS.map((d) => [d, kept(kos.filter((ev) => kickoutZone(ev.x, ev.y, 'ours', cfg)?.depth === d))])),
    },
    matches: rows.map((r) => ({ ...r, shots: ratio(r.scored, r.shots.length), won: r.won.length, lost: r.lost.length, kickouts: kept(r.kickouts) })),
  };
}
