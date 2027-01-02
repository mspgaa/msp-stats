// Everything the manager report shows, worked out from the log.
// Pure: no drawing here, so it can be unit tested. pdf.js draws it.

import { CONFIG } from '../config.js';
import { activeEvents, filterByHalf, sortEvents } from '../log.js';
import { outcomeDef } from '../events.js';
import { halfLabel, matchMinute, matchMs } from '../clock.js';
import { matchSummary, formatScore, shotList, mirrored, oppShotScored } from '../stats/index.js';
import { lineupEntry, shortName, shortTeam } from '../squad.js';
import { flagSummary } from '../flags.js';
import { kickoutSummary } from '../stats/kickouts.js';
import { cardState, menAt } from '../stats/cards.js';
import { kickoutZone, distanceToGoal, beyondTwoPointArc } from '../pitch.js';
import { halfLengthMs } from '../clock.js';
import { ratio } from '../stats/util.js';
import { isShot, isScore, oppScoreEntry, kickoutWeWon, TURNOVER_HOW, TURNOVER_LOST_HOW } from '../events.js';
import { howCounts, turnoversLost, turnoversWon } from '../stats/turnovers.js';

// Scorers: "Murphy 1-02 (0-01f)" style, sorted by total.
export function scorers(log, lineup = [], cfg = CONFIG) {
  const by = new Map();
  for (const ev of activeEvents(log)) {
    const kind = ev.type === 'attack' ? outcomeDef('attack', ev.outcome).score : null;
    if (!kind) continue;
    const key = ev.player ?? 'unknown';
    const row = by.get(key) ?? { player: ev.player, goals: 0, points: 0, freePoints: 0, freeGoals: 0 };
    if (kind === 'goal') { row.goals += 1; if (ev.fromFree) row.freeGoals += 1; }
    else { const v = cfg.SCORE_VALUES[kind]; row.points += v; if (ev.fromFree) row.freePoints += v; }
    by.set(key, row);
  }
  return [...by.values()]
    .map((r) => {
      const p = r.player == null ? null : lineupEntry(lineup, r.player);
      const name = r.player == null ? 'No player' : p ? `${shortName(p.name)} (${r.player})` : `#${r.player}`;
      const frees = r.freeGoals || r.freePoints ? ` (${r.freeGoals}-${String(r.freePoints).padStart(2, '0')}f)` : '';
      return { ...r, name, total: r.goals * cfg.SCORE_VALUES.goal + r.points, text: `${r.goals}-${String(r.points).padStart(2, '0')}${frees}` };
    })
    .sort((a, b) => b.total - a.total || b.goals - a.goals);
}

// "2027-03-20" -> "20 Mar 2027". Anything else is shown as typed.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function reportDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m && MONTHS[m[2] - 1] ? `${Number(m[3])} ${MONTHS[m[2] - 1]} ${m[1]}` : (iso ?? '');
}

const halfShort = (h) => halfLabel(h).replace(' half', '');

// "Not confident: Shots (1st, 2nd)" for the halves in this report, or ''.
// A note on the data for the reader, not a comment on the match.
export function notConfident(unreliable, halves) {
  const inReport = Object.fromEntries(Object.entries(unreliable ?? {}).map(([id, hs]) => [id, hs.filter((h) => halves.includes(h))]));
  const s = flagSummary(inReport, halfShort);
  return s ? `Not confident: ${s}` : '';
}

// The four figures on the full-time summary: one text per half + the total.
// Stats that weren't tracked are left out.
export function summaryFigures(log, tracked = {}, halves = [1, 2], them = 'Opposition', cfg = CONFIG) {
  const frac = (r) => (r.d ? `${r.n}/${r.d}` : '-');
  const totalText = (r) => `Total ${frac(r)}${r.pct == null ? '' : ` (${r.pct}%)`}`;
  const out = [];
  const add = (label, f) => out.push({ label, halves: halves.map((h) => frac(f(h))), total: totalText(f('all')) });
  add('Shots scored', (h) => shootingProfile(log, h, cfg).accuracy);
  if (tracked.kickouts_ours !== false) add('Own kickouts kept', (h) => kickoutSummary(log, 'ours', h, cfg).kept);
  if (tracked.kickouts_theirs !== false) add(`${them} kickouts we won`, (h) => kickoutSummary(log, 'theirs', h, cfg).weWon);
  if (tracked.turnovers) {
    const text = (h) => { const e = filterByHalf(activeEvents(log), h); return `${turnoversWon(e).length} v ${turnoversLost(e).length}`; };
    out.push({ label: 'Turnovers won v lost', halves: halves.map(text), total: `Total ${text('all')}` });
  }
  return out;
}

// stage: 'half' (half-time report) or 'full'.
export function buildReport(meta, log, stage, cfg = CONFIG) {
  const used = new Set(activeEvents(log).map((e) => e.half));
  const halves = [1, 2, 3, 4].filter((h) => (stage === 'half' ? h === 1 : h <= 2 || used.has(h)));
  const cols = halves.map((h) => ({ label: halfLabel(h), sum: matchSummary(log, meta.tracked, h, cfg) }));
  if (cols.length > 1) cols.push({ label: 'Total', sum: matchSummary(log, meta.tracked, 'all', cfg) });
  const total = matchSummary(log, meta.tracked, stage === 'half' ? 1 : 'all', cfg);
  const scope = stage === 'half' ? filterByHalf(log, 1) : log;

  const subs = sortEvents(activeEvents(log)).filter((e) => e.type === 'sub' && halves.includes(e.half)).map((e) => {
    const on = lineupEntry(meta.lineup, e.player);
    const off = lineupEntry(meta.lineup, e.offPlayer);
    return `${halfShort(e.half)} ${matchMinute(e.timeMs)}'  ${on ? shortName(on.name) : `#${e.player}`} on for ${off ? shortName(off.name) : `#${e.offPlayer}`}${e.outcome === 'blood' ? ' (blood)' : ''}`;
  });

  return {
    us: cfg.TEAM_NAME,
    them: meta.opposition || 'Opposition',
    themShort: shortTeam(meta.opposition || 'Opposition'),
    halves,
    notConfident: notConfident(meta.unreliable, halves),
    colours: meta.colours ?? { us: cfg.TEAM_COLOURS, them: cfg.OPP_COLOURS },
    title: `${cfg.TEAM_NAME} v ${meta.opposition || 'Opposition'}`,
    subtitle: [meta.competition, meta.venue, reportDate(meta.date)].filter(Boolean).join(' · '),
    subtitleShort: [reportDate(meta.date), meta.competition].filter(Boolean).join(' · '),
    stage: stage === 'half' ? 'Half time' : 'Full time',
    score: { us: formatScore(total.score.us), them: formatScore(total.score.them) },
    cols,
    total,
    tracked: meta.tracked,
    scorers: scorers(scope, meta.lineup, cfg),
    shots: shotList(scope),
    kickouts: {
      ours: filterByHalf(activeEvents(scope), 'all').filter((e) => e.type === 'kickout' && e.team === 'ours'),
      theirs: filterByHalf(activeEvents(scope), 'all').filter((e) => e.type === 'kickout' && e.team === 'theirs'),
    },
    subs,
  };
}

// ---------- page 1: kickouts ----------

// Who won the ball from kickouts, both teams' point of view.
export function kickoutBattle(log, half = 'all', cfg = CONFIG) {
  const ours = kickoutSummary(log, 'ours', half, cfg);
  const theirs = kickoutSummary(log, 'theirs', half, cfg);
  const total = ours.total + theirs.total;
  const usWon = ours.kept.n + theirs.weWon.n;
  return {
    total,
    us: { taken: ours.total, kept: ours.kept, oppWon: theirs.weWon, totalWon: ratio(usWon, total), out: ours.out },
    them: { taken: theirs.total, kept: theirs.kept, oppWon: ratio(ours.total - ours.kept.n, ours.total), totalWon: ratio(total - usWon, total), out: theirs.out },
  };
}

// Own kickouts kept by distance (short / mid / long).
export function keptByDepth(log, team, half = 'all', cfg = CONFIG) {
  const out = { short: { n: 0, d: 0 }, mid: { n: 0, d: 0 }, long: { n: 0, d: 0 } };
  for (const ev of filterByHalf(activeEvents(log), half)) {
    if (ev.type !== 'kickout' || ev.team !== team) continue;
    const z = kickoutZone(ev.x, ev.y, team, cfg);
    if (!z) continue;
    out[z.depth].d += 1;
    if (outcomeDef('kickout', ev.outcome).won) out[z.depth].n += 1;
  }
  return out;
}

// ---------- page 2: shooting (MSP) ----------
export function shootingProfile(log, half = 'all', cfg = CONFIG) {
  return profileOf(filterByHalf(activeEvents(log), half).filter(isShot), cfg);
}

// Their shots (opp_shot events), turned round so distances are measured to
// the goal they shot at, exactly like ours. Same fields as shootingProfile.
export function oppShootingProfile(log, half = 'all', cfg = CONFIG) {
  const shots = filterByHalf(activeEvents(log), half).filter((e) => e.type === 'opp_shot').map((e) => mirrored(e, cfg));
  return { ...profileOf(shots, cfg), shotList: shots.map((e) => ({ ...e, scored: oppShotScored(e) })) };
}

function profileOf(shots, cfg) {
  const kindOf = (ev) => outcomeDef(ev.type, ev.outcome)?.score;
  const scored = (ev) => !!kindOf(ev);
  const pts = (ev) => { const k = kindOf(ev); return k ? cfg.SCORE_VALUES[k] : 0; };
  const placed = shots.filter((s) => s.x != null);
  // A 2-pointer was from beyond the arc whatever the tapped spot says (or if
  // there is no spot). One pair of sets for every figure, so they always agree.
  const isOutside = (s) => s.outcome === 'two_point' || (s.x != null && beyondTwoPointArc(s.x, s.y, cfg));
  const outside = shots.filter(isOutside);
  const inside = placed.filter((s) => !isOutside(s));
  const band = (label, b) => {
    return { label, ...ratio(b.filter(scored).length, b.length), points: b.reduce((t, s) => t + pts(s), 0) };
  };
  const points = shots.reduce((t, s) => t + pts(s), 0);
  const count = (o) => shots.filter((s) => s.outcome === o).length;
  return {
    shots: shots.length,
    scores: shots.filter(scored).length,
    points,
    accuracy: ratio(shots.filter(scored).length, shots.length),
    ptsPerShot: shots.length ? points / shots.length : null,
    twoPointers: { n: count('two_point'), d: outside.length },
    inside: ratio(inside.filter(scored).length, inside.length),
    outside: ratio(outside.filter(scored).length, outside.length),
    wide: count('wide'),
    short: count('short'),
    wideShort: count('wide') + count('short'),
    blocked: count('blocked'),
    fromPlay: ratio(shots.filter((s) => !s.fromFree && scored(s)).length, shots.filter((s) => !s.fromFree).length),
    fromFree: ratio(shots.filter((s) => s.fromFree && scored(s)).length, shots.filter((s) => s.fromFree).length),
    bands: [
      band('Inside 20 m', inside.filter((s) => distanceToGoal(s.x, s.y, cfg) < 20)),
      band(`20 to ${cfg.TWO_POINT_ARC_M} m`, inside.filter((s) => distanceToGoal(s.x, s.y, cfg) >= 20)),
      band(`Beyond ${cfg.TWO_POINT_ARC_M} m`, outside),
    ],
  };
}

// ---------- page 3: momentum ----------
// Running score in points for both teams on one continuous match clock.
// Each half starts where the previous one ended (including added time).
export function momentum(log, cfg = CONFIG, played = {}) {
  const events = sortEvents(activeEvents(log));
  const halves = [...new Set(events.map((e) => e.half))].sort();
  const lastHalf = Math.max(1, ...halves);
  const offset = {};
  let t = 0;
  for (let h = 1; h <= lastHalf; h++) {
    offset[h] = t;
    const latest = Math.max(0, ...events.filter((e) => e.half === h).map((e) => e.timeMs));
    // Never shorter than its last event, so the line stays inside the chart.
    t += Math.max(played?.[h] ?? halfLengthMs(h, cfg), latest);
  }
  const at = (e) => offset[e.half] + e.timeMs;
  const us = [{ t: 0, pts: 0 }];
  const them = [{ t: 0, pts: 0 }];
  const big = [];
  // Goals and points apart, so the running score reads like a real one.
  const run = { us: { goals: 0, points: 0 }, them: { goals: 0, points: 0 } };
  const pts = (s) => Math.max(0, s.goals) * cfg.SCORE_VALUES.goal + Math.max(0, s.points);
  const score = (s) => `${Math.max(0, s.goals)}-${String(Math.max(0, s.points)).padStart(2, '0')}`;
  for (const e of events) {
    let kind = null;
    const opp = oppScoreEntry(e);
    if (e.type === 'attack') kind = outcomeDef('attack', e.outcome).score;
    if (opp) kind = opp.kind;
    if (!kind) continue;
    const n = opp ? opp.n : 1;
    const team = opp ? 'them' : 'us';
    if (kind === 'goal') run[team].goals += n; else run[team].points += n * cfg.SCORE_VALUES[kind];
    (opp ? them : us).push({ t: at(e), pts: pts(run[team]) });
    if (kind !== 'point' && n > 0) {
      big.push({ team: e.type === 'attack' ? 'us' : 'them', half: e.half, timeMs: e.timeMs, kind, player: e.type === 'attack' ? e.player : null, running: `${score(run.us)} v ${score(run.them)}` });
    }
  }
  const halfMarks = Object.entries(offset).filter(([h]) => Number(h) > 1).map(([h, v]) => ({ half: Number(h), t: v }));
  return { us, them, end: t, halfMarks, big, final: { us: pts(run.us), them: pts(run.them) } };
}

// ---------- page 4: turnovers and cards ----------
const nameFor = (lineup, n) => {
  if (n == null) return 'No player';
  const p = lineupEntry(lineup, n);
  return p ? `${shortName(p.name)} (${n})` : `#${n}`;
};

// Turnovers: won, lost in an attack, lost elsewhere, balance; per half and
// per player (most lost first). Lost-in-attack is always logged; won and
// lost-elsewhere only when the turnovers module was tracked.
export function turnoverReport(log, halves, lineup = [], tracked = true) {
  const evs = activeEvents(log);
  const count = (h) => {
    const e = filterByHalf(evs, h);
    const inAttack = e.filter((x) => x.type === 'attack' && x.outcome === 'turnover').length;
    const other = e.filter((x) => x.type === 'turnover' && x.outcome === 'lost').length;
    const won = e.filter((x) => x.type === 'turnover' && x.outcome === 'won').length;
    return { won, inAttack, other, lost: inAttack + other, balance: won - inAttack - other };
  };
  const byPlayer = new Map();
  for (const ev of evs) {
    let k = null;
    if (ev.type === 'attack' && ev.outcome === 'turnover') k = 'lost';
    else if (ev.type === 'turnover') k = ev.outcome;
    if (!k) continue;
    const key = ev.player ?? (ev.noPlayer ? 'noplayer' : 'none');
    const r = byPlayer.get(key) ?? { player: ev.player, name: ev.player != null ? nameFor(lineup, ev.player) : ev.noPlayer ? 'No single player' : 'Unsure', lost: 0, won: 0 };
    r[k] += 1;
    byPlayer.set(key, r);
  }
  const players = [...byPlayer.values()]
    .map((r) => ({ ...r, net: r.won - r.lost }))
    .sort((a, b) => (a.player == null) - (b.player == null) || b.lost - a.lost || a.net - b.net || (a.player ?? 0) - (b.player ?? 0));
  const named = players.filter((r) => r.player != null && r.lost > 0);
  const top = named.filter((r) => r.lost === named[0].lost); // more than one on a tie
  return { tracked, total: count('all'), halves: halves.map((h) => ({ half: h, ...count(h) })), players, mostLost: named[0] ?? null, mostLostText: mostLostText(top) };
}

// "Byrne (6), 2"; ties name up to three players, then just count them.
function mostLostText(top) {
  if (!top.length) return '';
  const n = top[0].lost;
  if (top.length === 1) return `${top[0].name}, ${n}`;
  return `${top.length <= 3 ? top.map((r) => r.name).join(', ') : `${top.length} players`}, ${n} each`;
}

// How the ball was lost (optional tap after a turnover): per half + total,
// and how it was won (total). tapped = any type tapped at all (else no panel).
export function turnoverHow(log, halves) {
  const lost = (h) => howCounts(turnoversLost(filterByHalf(activeEvents(log), h)), TURNOVER_LOST_HOW);
  const total = lost('all');
  const won = howCounts(turnoversWon(log), TURNOVER_HOW);
  const sum = (c) => Object.entries(c).reduce((n, [k, v]) => n + (k === 'unset' ? 0 : v), 0);
  return { halves: halves.map((h) => ({ half: h, ...lost(h) })), total, won, tapped: sum(total) + sum(won) > 0 };
}

// Where a team's kickouts most often land (JJ 2026-12-22): depth + side.
// Side is as OUR players see it facing the goal we attack (their kickouts: our
// attacking end, so left/right = our forwards' left/right: 'our right' = 10/13 side). A plain fact, no
// flag: null when fewer than minN kicked out with a spot, or the top zone ties.
export function kickoutFavourite(log, team, cfg = CONFIG, minN = 4) {
  const { widthM } = cfg.PITCH;
  const counts = new Map();
  let d = 0;
  for (const ev of activeEvents(log)) {
    if (ev.type !== 'kickout' || ev.team !== team) continue;
    const z = kickoutZone(ev.x, ev.y, team, cfg);
    if (!z) continue;
    const side = ['left', 'centre', 'right'][Math.min(2, Math.floor((ev.x / widthM) * 3))];
    const key = `${z.depth} ${side}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    d += 1;
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (d < minN || !top.length || top[0][1] < 2 || (top[1] && top[1][1] === top[0][1])) return { zone: null, n: top[0]?.[1] ?? 0, d };
  const [depth, side] = top[0][0].split(' ');
  return { zone: { depth, side }, n: top[0][1], d };
}

// Half-time page (JJ 2026-12-18): one page, "where are we doing badly?".
// Kickouts per team from OUR point of view: who won each one, clean or break.
export function kickoutWho(log, team) {
  const kos = activeEvents(log).filter((e) => e.type === 'kickout' && e.team === team);
  const c = (won, contest) => kos.filter((e) => kickoutWeWon(e) === won && outcomeDef('kickout', e.outcome).contest === contest).length;
  const usWon = kos.filter(kickoutWeWon).length;
  // A kickout out of play is the other team's ball, so it sits on their side
  // and clean + break + out adds up to the kickouts each team won.
  return {
    taken: kos.length,
    usWon: ratio(usWon, kos.length), usClean: c(true, 'clean'), usBreak: c(true, 'break'), usOut: c(true, 'out'),
    themWon: ratio(kos.length - usWon, kos.length), themClean: c(false, 'clean'), themBreak: c(false, 'break'), themOut: c(false, 'out'),
  };
}

// End of the match so far, in match ms (for sin-bin and strength timing).
export function matchEndMs(log, clock, cfg = CONFIG) {
  const played = clock?.played ?? {};
  const evs = activeEvents(log);
  const half = Math.max(clock?.half ?? 1, ...evs.map((e) => e.half));
  const latest = Math.max(0, ...evs.filter((e) => e.half === half).map((e) => e.timeMs));
  const cur = played[half] ?? (half === (clock?.half ?? 1) ? Math.max(clock?.bankedMs ?? 0, latest) : latest);
  return matchMs(half, cur, played, cfg);
}

// Every card in match order, with the sin-bin window for black cards.
export function cardList(log, lineup = [], played = {}, cfg = CONFIG) {
  return sortEvents(activeEvents(log)).filter((e) => e.type === 'card').map((ev) => {
    const at = matchMs(ev.half, ev.timeMs, played, cfg);
    const binned = cfg.SIN_BIN_CARDS.includes(ev.outcome);
    return {
      id: ev.id, team: ev.team, colour: ev.outcome, half: ev.half, timeMs: ev.timeMs,
      who: ev.team === 'ours' ? nameFor(lineup, ev.player) : (ev.player != null ? `#${ev.player}` : ''),
      binUntilMs: binned ? at + cfg.SIN_BIN_MIN * 60000 : null,
    };
  });
}

// Spec: "stats can be split by men on the pitch". Time and scores at each
// strength (15 v 15, 14 v 15 ...). Time is match time from cards and the
// end of each sin bin; a score counts at the strength when it was logged.
export function strengthSplit(log, played = {}, endMs = null, cfg = CONFIG) {
  const evs = sortEvents(activeEvents(log));
  const end = endMs ?? matchEndMs(log, { played }, cfg);
  // Moments when the numbers can change.
  const cuts = new Set([0, end]);
  for (const ev of evs.filter((e) => e.type === 'card')) {
    const at = matchMs(ev.half, ev.timeMs, played, cfg);
    if (at < end) cuts.add(at);
    const out = at + cfg.SIN_BIN_MIN * 60000;
    if (cfg.SIN_BIN_CARDS.includes(ev.outcome) && out < end) cuts.add(out);
  }
  const times = [...cuts].sort((a, b) => a - b);
  // matchMs(1, ms) = ms, so half 1 + match ms gives the state at any time.
  const stateAt = (ms) => { const s = cardState(log, 1, ms, played, cfg); return `${s.ours.men} v ${s.theirs.men}`; };
  const rows = new Map();
  const row = (key) => {
    if (!rows.has(key)) rows.set(key, { key, ms: 0, us: 0, them: 0 });
    return rows.get(key);
  };
  for (let i = 0; i < times.length - 1; i++) {
    const a = times[i]; const b = times[i + 1];
    if (b > a) row(stateAt(a)).ms += b - a;
  }
  for (const ev of evs) {
    let pts = 0;
    if (ev.type === 'attack') { const k = outcomeDef('attack', ev.outcome).score; if (k) pts = cfg.SCORE_VALUES[k]; }
    const opp = oppScoreEntry(ev);
    if (opp) pts = cfg.SCORE_VALUES[opp.kind] * opp.n;
    if (!pts) continue;
    const m = menAt(log, ev, played, cfg);
    const r = row(`${m.us} v ${m.them}`);
    if (ev.type === 'attack') r.us += pts; else r.them += pts;
  }
  const men = (k) => k.split(' v ').map(Number);
  const rank = (k) => { const [u, t] = men(k); return [u === t ? 0 : 1, -(u + t), -u]; };
  return [...rows.values()].sort((p, q) => { const a = rank(p.key); const b = rank(q.key); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; });
}
