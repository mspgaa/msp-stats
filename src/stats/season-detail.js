// The three season questions: how do we shoot, who wins the kickouts, where
// does the ball turn over. Same match functions as the PDF reports, given
// every match's events together. matches must come from linkPlayers.

import { CONFIG } from '../config.js';
import { beyondTwoPointArc, ZONE_DEPTHS, ZONE_WIDTHS } from '../pitch.js';
import { kickoutWeWon, isScore } from '../events.js';
import { shootingProfile, kickoutWho } from '../report/report-data.js';
import { kickoutSummary } from './kickouts.js';
import { shotList } from './shots.js';
import { turnoverSummary, turnoversLost, turnoversWon } from './turnovers.js';
import { trusted } from './trusted.js';
import { ratio } from './util.js';

// Centre = within 25 degrees of straight out from goal (as in analysis/stats.py).
const CENTRAL_DEG = 25;
export function shotSide(x, y, cfg = CONFIG) {
  const dx = x - cfg.PITCH.widthM / 2;
  const angle = Math.atan2(Math.abs(dx), Math.max(cfg.PITCH.lengthM - y, 1e-9)) * (180 / Math.PI);
  return angle <= CENTRAL_DEG ? 'centre' : dx < 0 ? 'left' : 'right';
}

const bySource = { all: () => true, play: (ev) => !ev.fromFree, free: (ev) => ev.fromFree };
const scored = (list) => ratio(list.filter(isScore).length, list.length);

// source: 'all' | 'play' | 'free'
export function seasonShooting(matches, source = 'all', cfg = CONFIG) {
  const t = trusted(matches, 'shots');
  const shots = shotList(t.log).filter(bySource[source]);
  const p = shootingProfile(shots, 'all', cfg);
  const placed = shots.filter((s) => s.x != null);
  const sides = (list) => Object.fromEntries(ZONE_WIDTHS.map((w) => [w, scored(list.filter((s) => shotSide(s.x, s.y, cfg) === w))]));
  // Same rule as the reports: a 2-pointer was from beyond the arc whatever the spot says.
  const far = (s) => s.outcome === 'two_point' || beyondTwoPointArc(s.x, s.y, cfg);
  return {
    shots,
    all: p.accuracy,
    inside: { ...sides(placed.filter((s) => !far(s))), all: p.inside },
    beyond: { ...sides(placed.filter(far)), all: p.outside },
    total: { ...sides(placed), all: scored(placed) },
    bands: p.bands,
    wide: p.wide, short: p.short, blocked: p.blocked,
    noSpot: shots.length - placed.length,
    left: t.left,
  };
}

// Sides are always OUR left and right facing the goal we attack, the way the
// full-time report says it, so their kickouts are turned round.
const FLIP = { left: 'right', centre: 'centre', right: 'left' };
export function seasonKickouts(matches, team, cfg = CONFIG) {
  const t = trusted(matches, team === 'ours' ? 'kickouts_ours' : 'kickouts_theirs');
  const sum = kickoutSummary(t.log, team, 'all', cfg);
  const cell = (d, w) => sum.zones[`${d}-${team === 'ours' ? w : FLIP[w]}`];
  const add = (cells) => ratio(cells.reduce((n, c) => n + c.weWon, 0), cells.reduce((n, c) => n + c.total, 0));
  const row = (depths) => ({ ...Object.fromEntries(ZONE_WIDTHS.map((w) => [w, add(depths.map((d) => cell(d, w)))])), all: add(depths.flatMap((d) => ZONE_WIDTHS.map((w) => cell(d, w)))) });
  const placed = row(ZONE_DEPTHS);
  return {
    ...kickoutWho(t.log, team),
    byLength: Object.fromEntries(ZONE_DEPTHS.map((d) => [d, row([d])])),
    allLengths: placed,
    noSpot: sum.total - placed.all.d,
    from: t.from, of: t.of, left: t.left,
  };
}

// One entry per match, newest first: ours kept, theirs we won. Null = not
// tracked that day (or "not confident" the whole match), never 0.
export function kickoutsByMatch(matches) {
  return matches.map((m) => {
    const one = (team) => {
      const log = trusted([m], team === 'ours' ? 'kickouts_ours' : 'kickouts_theirs').log;
      return log.length ? ratio(log.filter(kickoutWeWon).length, log.length) : null;
    };
    return { id: m.meta.id, date: m.meta.date, opposition: m.meta.opposition, ours: one('ours'), theirs: one('theirs') };
  });
}

// Only matches where turnovers were tracked. names: playerId -> name.
export function seasonTurnovers(matches, names = new Map()) {
  const t = trusted(matches, 'turnovers');
  const sum = turnoverSummary(t.log);
  const players = new Map();
  const count = (evs, k) => {
    for (const ev of evs) {
      const key = ev.playerId ?? (ev.player != null ? `#${ev.player}` : ev.noPlayer ? 'none' : 'unsure');
      const r = players.get(key) ?? { id: ev.playerId, name: names.get(ev.playerId) ?? (ev.player != null ? `#${ev.player}` : ev.noPlayer ? 'No single player' : 'Unsure'), known: ev.player != null, won: 0, lost: 0 };
      r[k] += 1;
      players.set(key, r);
    }
  };
  count(turnoversLost(t.log), 'lost');
  count(turnoversWon(t.log), 'won');
  const games = t.matches.filter((m) => m.log.length).length;
  return {
    ...sum, games, from: t.from, of: t.of, left: t.left,
    lostInAttack: t.log.filter((ev) => ev.type === 'attack').length,
    players: [...players.values()].sort((a, b) => b.known - a.known || b.lost - a.lost || a.won - b.won),
  };
}
