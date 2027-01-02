// Make fake "Full match data" .zips with the app's own export code, so the
// laptop analysis scripts can be tried before real matches exist.
// Usage: node scripts/make-sample-matches.js [outDir] [matches]
//
// Each match is simulated possession by possession, so the files look like
// a real logger's: a kickout after every score or wide, turnovers hand the
// ball over, subs come on in the 2nd half, the odd card, and (in some
// matches) turnovers tracked and a "not confident" flag set.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG } from '../src/config.js';
import { createEvent } from '../src/events.js';
import { eventsToCsv, matchHeader } from '../src/csv.js';
import { distanceToGoal } from '../src/pitch.js';
import { zipFiles } from '../src/zip.js';

const outDir = process.argv[2] ?? 'analysis/sample-data';
const nMatches = Number(process.argv[3] ?? 12);
mkdirSync(outDir, { recursive: true });

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (pairs) => { let r = rand() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs.at(-1)[0]; };

const { lengthM: L, widthM: W } = CONFIG.PITCH;
const SURNAMES = ['Murphy', 'Kelly', 'O Brien', 'Walsh', 'Ryan', 'Byrne', 'Doyle', 'McCarthy', 'Lynch', 'Daly', 'Nolan', 'Fitzgerald',
  'Brennan', 'Quinn', 'Hayes', 'Burke', 'Kennedy', 'Moran', 'Casey', 'Moloney', 'Clancy', 'Hogan'];
const FIRST = ['Sean', 'Conor', 'Cian', 'Darragh', 'Eoin', 'Liam', 'Jack', 'Oisin', 'Ronan', 'Shane', 'Mark', 'Dylan'];
const squad = SURNAMES.map((s, i) => ({ playerId: `p${i + 1}`, name: `${FIRST[i % FIRST.length]} ${s}` }));
const opps = ['Ballyvale', 'Kilcrea', 'Rathmore', 'Glenard', 'Carrigmore', 'Lisheen'];

// How often each shirt number ends an attack (forwards most).
const ATTACK_WEIGHT = { 8: 2, 9: 2, 10: 3, 11: 4, 12: 3, 13: 4, 14: 5, 15: 4, 5: 1, 6: 1, 7: 1 };
const FINISH = { 14: 1.15, 9: 0.8 }; // a sharp-shooter and a poor finisher, so the player page shows something

for (let m = 0; m < nMatches; m++) {
  const date = new Date(Date.UTC(2027, 2, 6 + m * 14));
  const opposition = opps[m % opps.length];
  const matchId = `sample-${String(m + 1).padStart(2, '0')}`;
  const lineup = squad.slice(0, 20).map((p, i) => ({ ...p, number: i + 1, position: null, role: i < 15 ? 'start' : 'sub' }));
  const form = 0.85 + m * 0.025; // team slowly improves over the season
  const oppStrength = 0.9 + rand() * 0.3;
  const trackTurnovers = m % 2 === 1;
  const trackOppShots = m > 0; // the first match uses the +/- buttons only, like an older file
  const howOf = (pairs) => (m > 0 && rand() < 0.8 ? weighted(pairs) : null); // optional tap, sometimes skipped
  const LOST = [['error', 4], ['forced', 4], ['free', 2], ['sideline', 1]];
  const WON = [['forced', 4], ['error', 4], ['free', 2]];
  // One of their shots, stored near y = 0 (our goal).
  const oppShot = (outcome) => {
    const fromFree = rand() < 0.3;
    const dist = outcome === 'two_point' ? 40 + rand() * 6 : outcome === 'goal' ? 5 + rand() * 10 : 12 + rand() * 27;
    const ang = (rand() - 0.5) * 1.6;
    return { type: 'opp_shot', outcome, x: W / 2 + dist * Math.sin(ang), y: dist * Math.cos(ang), fromFree: outcome !== 'goal' && fromFree };
  };
  const log = [];
  let seq = 0;
  const add = (half, t, fields) => {
    seq += 1;
    log.push(createEvent(fields, { id: `${matchId}-e${seq}`, matchId, seq, half, timeMs: Math.round(t * 1000), now: 0 }));
  };
  const onPitch = new Set(lineup.filter((p) => p.role === 'start').map((p) => p.number));
  const pidOf = (n) => lineup.find((p) => p.number === n)?.playerId ?? null;
  const ourPlayer = (weights) => {
    const pairs = [...onPitch].map((n) => [n, weights[n] ?? (n === 1 ? 0 : 0.5)]);
    return weighted(pairs);
  };

  const played = {};
  for (const half of [1, 2]) {
    const halfLen = (35 * 60) + 60 + Math.floor(rand() * 180); // 1-4 min added time
    played[half] = halfLen * 1000;
    let t = 5 + rand() * 20;
    let ball = rand() < 0.5 ? 'ours' : 'theirs'; // throw-in
    let pendingKo = null;
    const subsDue = half === 2 ? [10, 18, 24, 30].slice(0, 3 + Math.floor(rand() * 2)).map((min) => min * 60 + rand() * 120) : [];
    while (t < halfLen - 10) {
      // Subs (2nd half), tap-tap: a starter off, the next bench player on.
      while (subsDue.length && subsDue[0] <= t) {
        subsDue.shift();
        const bench = lineup.filter((p) => p.role === 'sub' && !onPitch.has(p.number) && !log.some((e) => e.type === 'sub' && e.player === p.number));
        if (!bench.length) break;
        const on = bench[0].number;
        const off = pick([...onPitch].filter((n) => n !== 1 && n > 4));
        onPitch.delete(off); onPitch.add(on);
        add(half, t, { type: 'sub', outcome: 'standard', player: on, playerId: pidOf(on), offPlayer: off, offPlayerId: pidOf(off) });
      }
      // The odd card.
      if (rand() < 0.025) {
        const team = rand() < 0.5 ? 'ours' : 'theirs';
        const outcome = rand() < 0.8 ? 'yellow' : 'black';
        const n = team === 'ours' ? ourPlayer({}) : 2 + Math.floor(rand() * 13);
        add(half, t, { type: 'card', outcome, team, player: n, playerId: team === 'ours' ? pidOf(n) : null });
      }
      if (pendingKo) {
        const team = pendingKo; pendingKo = null;
        const dist = 18 + rand() * 60; const across = rand() * W;
        const y = team === 'ours' ? dist : L - dist; const x = team === 'ours' ? across : W - across;
        const wide = across < W / 3 || across > (2 * W) / 3;
        let pKick = (dist < 45 ? 0.88 : dist < 70 ? 0.58 : 0.45) + (wide ? 0.05 : -0.05);
        pKick += team === 'ours' ? 0.4 * (form - 1) : 0.1 * (oppStrength - 1);
        const clean = rand() < (dist < 45 ? 0.8 : 0.45);
        const outcome = rand() < 0.04 ? 'lost_out' : `${rand() < pKick ? 'won' : 'lost'}_${clean ? 'clean' : 'break'}`;
        add(half, t, { type: 'kickout', outcome, team, x, y });
        const kickerKept = outcome.startsWith('won');
        ball = kickerKept ? team : (team === 'ours' ? 'theirs' : 'ours');
        t += 10 + rand() * 20;
        continue;
      }
      const late = half === 2 && t > 25 * 60;
      if (ball === 'ours') {
        t += 15 + rand() * 50;
        if (rand() < 0.18) { // lost it before crossing the 45: not an attack
          if (trackTurnovers) { const n = ourPlayer({ 2: 1, 3: 1, 4: 1, 5: 2, 6: 2, 7: 2, 8: 2, 9: 2 }); add(half, t, { type: 'turnover', outcome: 'lost', player: n, playerId: pidOf(n), how: howOf(LOST) }); }
          ball = 'theirs'; continue;
        }
        const player = ourPlayer(ATTACK_WEIGHT);
        if (rand() < 0.2 / form + (late ? 0.06 : 0)) {
          add(half, t, { type: 'attack', outcome: 'turnover', player, playerId: pidOf(player), how: howOf(LOST) });
          ball = 'theirs'; continue;
        }
        const fromFree = rand() < 0.22;
        const twoPtTry = !fromFree && rand() < 0.12;
        const dist = twoPtTry ? 40 + rand() * 8 : 8 + rand() * 34;
        const ang = (rand() - 0.5) * (fromFree ? 1.2 : 1.8);
        const x = Math.min(W - 1, Math.max(1, W / 2 + dist * Math.sin(ang))); const y = L - dist * Math.cos(ang);
        const d = distanceToGoal(x, y);
        let pScore = (fromFree ? 1.0 : 0.92) - d * 0.009 - Math.abs(ang) * 0.25;
        pScore *= form * (FINISH[player] ?? 1);
        const scored = rand() < pScore;
        const outcome = scored ? (d >= CONFIG.TWO_POINT_ARC_M ? 'two_point' : (!fromFree && d < 16 && rand() < 0.35 ? 'goal' : 'point'))
          : weighted([['wide', 6], ['short', 2], ['blocked', 2]]);
        add(half, t, { type: 'attack', outcome, player, playerId: pidOf(player), x, y, fromFree });
        if (scored || outcome === 'wide') pendingKo = 'theirs';
        else ball = rand() < 0.4 ? 'ours' : 'theirs'; // short / blocked: a scramble
      } else {
        t += 20 + rand() * 50;
        const r = rand();
        const pScore = 0.3 * oppStrength + (late ? 0.03 : 0);
        if (r < pScore) {
          const outcome = weighted([['point', 8], ['goal', 1], ['two_point', 1]]);
          add(half, t, trackOppShots ? oppShot(outcome) : { type: 'opp_score', outcome, team: 'theirs', delta: 1 });
          pendingKo = 'ours';
        } else if (r < pScore + 0.2) {
          if (trackOppShots) add(half, t, oppShot('wide'));
          pendingKo = 'ours'; // their wide
        } else {
          if (trackTurnovers && rand() < 0.7) { const n = ourPlayer({ 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 7: 2, 8: 1, 9: 1 }); add(half, t, { type: 'turnover', outcome: 'won', player: n, playerId: pidOf(n), how: howOf(WON) }); }
          ball = 'ours';
        }
      }
    }
  }
  // A mistake fixed during the match (deleted, kept in the file) and a
  // corrected opposition score (− button), as a real logger would leave.
  log[5].deleted = true;
  const firstOpp = log.find((e) => e.type === 'opp_score' && e.outcome === 'point');
  if (firstOpp) add(firstOpp.half, firstOpp.timeMs / 1000 + 4, { type: 'opp_score', outcome: 'point', team: 'theirs', delta: -1 });
  if (firstOpp) add(firstOpp.half, firstOpp.timeMs / 1000 + 6, { type: 'opp_score', outcome: 'point', team: 'theirs', delta: 1 });

  // Tapped in time order, like a real match (the app keeps events in tap order).
  log.sort((a, b) => a.half - b.half || a.timeMs - b.timeMs || a.seq - b.seq).forEach((ev, i) => { ev.seq = i + 1; });

  const unreliable = m === 4 ? { kickouts_theirs: [2] } : {};
  const meta = {
    id: matchId, opposition, date: date.toISOString().slice(0, 10), venue: m % 2 ? 'Away' : 'Mick Neville Park',
    competition: m % 4 === 3 ? 'Championship' : 'League', camera: 'stand_side',
    tracked: { attacks: true, shots: true, kickouts_ours: true, kickouts_theirs: true, opp_shots: trackOppShots, player_on_attacks: true, turnovers: trackTurnovers },
    unreliable, lineup, createdAt: date.getTime(), clock: { played },
  };
  const slug = `${meta.date}_${opposition.toLowerCase()}`;
  const zip = zipFiles([
    { name: `${slug}_events.csv`, text: eventsToCsv(log, CONFIG, lineup, played, unreliable) },
    { name: `${slug}_header.json`, text: JSON.stringify(matchHeader(meta), null, 2) },
  ], date);
  writeFileSync(join(outDir, `${slug}_match.zip`), zip);
}
console.log(`Wrote ${nMatches} sample matches to ${outDir}`);
