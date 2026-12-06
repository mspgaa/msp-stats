// Make fake "Full match data" .zips with the app's own export code, so the
// laptop analysis script can be tried before real matches exist.
// Usage: node scripts/make-sample-matches.js [outDir] [matches]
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
const squad = Array.from({ length: 22 }, (_, i) => ({ playerId: `p${i + 1}`, name: `Player ${String.fromCharCode(65 + i)}` }));
const opps = ['Ballyvale', 'Kilcrea', 'Rathmore', 'Glenard', 'Carrigmore', 'Lisheen'];

for (let m = 0; m < nMatches; m++) {
  const matchId = `sample-${String(m + 1).padStart(2, '0')}`;
  const date = new Date(Date.UTC(2027, 2, 6 + m * 14));
  const lineup = squad.slice(0, 20).map((p, i) => ({ ...p, number: i + 1, role: i < 15 ? 'start' : 'sub' }));
  const form = 0.85 + m * 0.025; // team slowly improves over the season
  const log = [];
  let seq = 0;
  const add = (half, t, fields) => { seq += 1; log.push(createEvent(fields, { id: `${matchId}-e${seq}`, matchId, seq, half, timeMs: Math.round(t * 1000), now: 0 })); };

  for (const half of [1, 2]) {
    const items = [];
    for (let i = 0; i < 20 + Math.floor(rand() * 8); i++) items.push('attack');
    for (let i = 0; i < 9 + Math.floor(rand() * 6); i++) items.push('ko_ours');
    for (let i = 0; i < 9 + Math.floor(rand() * 6); i++) items.push('ko_theirs');
    for (let i = 0; i < 6 + Math.floor(rand() * 6); i++) items.push('opp');
    const times = items.map(() => rand() * 36 * 60).sort((a, b) => a - b);
    items.sort(() => rand() - 0.5).forEach((kind, i) => {
      const t = times[i];
      const late = t > 25 * 60 && half === 2;
      if (kind === 'attack') {
        const player = weighted([[11, 4], [12, 3], [13, 4], [14, 5], [15, 4], [10, 3], [9, 2], [8, 2], [5, 1], [7, 1], [16, 1], [17, 1]]);
        const p = lineup[player - 1];
        if (rand() < 0.25 / form + (late ? 0.08 : 0)) { add(half, t, { type: 'attack', outcome: 'turnover', player, playerId: p.playerId }); return; }
        const fromFree = rand() < 0.22;
        const y = L - (8 + rand() * 40); const x = W / 2 + (rand() - 0.5) * (fromFree ? 40 : 60);
        const d = distanceToGoal(x, y); const angle = Math.abs(Math.atan2(x - W / 2, L - y));
        let pScore = (fromFree ? 0.95 : 0.85) - d * 0.012 - angle * 0.25;
        pScore *= form * (player === 14 ? 1.15 : player === 9 ? 0.8 : 1);
        const scored = rand() < pScore;
        const outcome = scored ? (d >= CONFIG.TWO_POINT_ARC_M ? 'two_point' : (!fromFree && d < 16 && rand() < 0.35 ? 'goal' : 'point'))
          : weighted([['wide', 6], ['short', 2], ['blocked', 2]]);
        add(half, t, { type: 'attack', outcome, player, playerId: p.playerId, x, y, fromFree });
      } else if (kind === 'ko_ours' || kind === 'ko_theirs') {
        const team = kind === 'ko_ours' ? 'ours' : 'theirs';
        const dist = 20 + rand() * 55; const across = rand() * W;
        const y = team === 'ours' ? dist : L - dist; const x = team === 'ours' ? across : W - across;
        const wide = across < W / 3 || across > (2 * W) / 3;
        const pKickerWins = (dist < 45 ? 0.85 : dist < 70 ? 0.6 : 0.45) + (wide ? 0.05 : -0.05) + (team === 'ours' ? 0.04 * (form - 1) * 10 : 0);
        const clean = rand() < (dist < 45 ? 0.8 : 0.5);
        const outcome = rand() < 0.04 ? 'lost_out' : `${rand() < pKickerWins ? 'won' : 'lost'}_${clean ? 'clean' : 'break'}`;
        add(half, t, { type: 'kickout', outcome, team, x, y });
      } else {
        add(half, t, { type: 'opp_score', outcome: weighted([['point', 8], ['goal', 1], ['two_point', 1]]), team: 'theirs', delta: 1 });
      }
    });
  }
  // A deleted event, to check the script skips it.
  log[3].deleted = true;
  const meta = { id: matchId, opposition: pick(opps), date: date.toISOString().slice(0, 10), venue: 'Home', competition: m % 4 === 3 ? 'Cup' : 'League',
    tracked: { kickouts_ours: true, kickouts_theirs: true, turnovers: false }, lineup, createdAt: date.getTime() };
  const zip = zipFiles([
    { name: `${matchId}_events.csv`, text: eventsToCsv(log, CONFIG, lineup) },
    { name: `${matchId}_header.json`, text: JSON.stringify(matchHeader(meta), null, 2) },
  ], date);
  writeFileSync(join(outDir, `${matchId}_match.zip`), zip);
}
console.log(`Wrote ${nMatches} sample matches to ${outDir}`);
