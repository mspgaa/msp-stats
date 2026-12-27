// Which events may count towards a season percentage. A half flagged "not
// confident" for a stat is left out of that stat's percentages (never out of
// the score), and a match that didn't track the stat is not counted as zero.

import { activeEvents } from '../log.js';
import { isShot } from '../events.js';
import { isFlagged } from '../flags.js';

const isKo = (team) => (ev) => ev.type === 'kickout' && ev.team === team;
const isAttack = (ev) => ev.type === 'attack';
// flags: any of these on a half rules the half out. An attack is either a shot
// or a lost ball, so dropping only the shots would make the rest look worse.
const STATS = {
  attacks: { feeds: isAttack, flags: ['attacks', 'shots'] },
  shots: { feeds: isShot, flags: ['attacks', 'shots'] },
  kickouts_ours: { feeds: isKo('ours'), flags: ['kickouts_ours'] },
  kickouts_theirs: { feeds: isKo('theirs'), flags: ['kickouts_theirs'] },
  turnovers: { feeds: (ev) => ev.type === 'turnover' || (isAttack(ev) && ev.outcome === 'turnover'), flags: ['turnovers', 'attacks'] },
};

export const wasTracked = (meta, stat) => (stat === 'turnovers' ? !!meta.tracked?.turnovers : meta.tracked?.[stat] !== false);

// matches: [{ meta, log }] -> {
//   log: the events that count, from every match together,
//   matches: the same per match (only matches that tracked it),
//   from / of: how many matches tracked it / how many there are,
//   left: { matches, halves } left out as "not confident" }
export function trusted(matches, stat) {
  const { feeds, flags } = STATS[stat];
  const left = { matches: 0, halves: 0 };
  const used = matches.filter((m) => wasTracked(m.meta, stat)).map(({ meta, log }) => {
    const evs = activeEvents(log).filter(feeds);
    const ok = evs.filter((ev) => !flags.some((f) => isFlagged(meta.unreliable, f, ev.half)));
    const dropped = new Set(evs.filter((ev) => !ok.includes(ev)).map((ev) => ev.half)).size;
    if (dropped && !ok.length) left.matches += 1; else left.halves += dropped;
    return { meta, log: ok };
  });
  return { log: used.flatMap((m) => m.log), matches: used, from: used.length, of: matches.length, left };
}

// "1 match left out", "1 half left out", or '' when nothing was.
export function leftOutText({ matches = 0, halves = 0 } = {}) {
  const bits = [];
  if (matches) bits.push(`${matches} match${matches === 1 ? '' : 'es'}`);
  if (halves) bits.push(`${halves} ${halves === 1 ? 'half' : 'halves'}`);
  return bits.length ? `${bits.join(' and ')} left out` : '';
}
