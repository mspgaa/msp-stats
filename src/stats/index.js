// One call that builds every live stat from the log.
// Modules that weren't tracked this match come back as null,
// so "not tracked" is never shown as zero.

import { CONFIG } from '../config.js';
import { filterByHalf, activeEvents } from '../log.js';
import { ourScore, oppScore } from './score.js';
import { attackSummary } from './attacks.js';
import { shotSummary } from './shots.js';
import { kickoutSummary } from './kickouts.js';
import { cardCounts } from './cards.js';
import { turnoverSummary } from './turnovers.js';
import { oppShotSummary } from './opp-shots.js';
import { chainSummary } from './chains.js';

export function matchSummary(log, tracked = {}, half = 'all', cfg = CONFIG) {
  const events = filterByHalf(activeEvents(log), half);
  return {
    score: { us: ourScore(events, cfg), them: oppScore(events, cfg) },
    attacks: attackSummary(events),
    shots: shotSummary(events),
    kickoutsOurs: tracked.kickouts_ours === false ? null : kickoutSummary(events, 'ours', 'all', cfg),
    kickoutsTheirs: tracked.kickouts_theirs === false ? null : kickoutSummary(events, 'theirs', 'all', cfg),
    cards: cardCounts(events),
    turnovers: tracked.turnovers ? turnoverSummary(events) : null,
    // Older matches never had it: null, never zero.
    oppShots: tracked.opp_shots ? oppShotSummary(events) : null,
    // Starts reset every half, so one half's events are enough.
    chains: tracked.attack_chains ? chainSummary(events) : null,
  };
}

export { ourScore, oppScore, formatScore, lastScore } from './score.js';
export { attackSummary } from './attacks.js';
export { shotList, shotSummary } from './shots.js';
export { kickoutSummary } from './kickouts.js';
export { cardState, menAt, cardCounts } from './cards.js';
export { turnoverSummary } from './turnovers.js';
export { oppShotList, oppShotSummary, mirrored, oppShotScored } from './opp-shots.js';
export { CHAIN_STARTS, attackStarts, attackChainStarts, chainSummary, chainEnd } from './chains.js';
