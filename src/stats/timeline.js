// Timeline strip: scores, kickouts and turnovers by match minute.
// Pure: log in, a list of marks out. The UI draws them.

import { CONFIG } from '../config.js';
import { activeEvents, sortEvents } from '../log.js';
import { matchMs, halfLengthMs } from '../clock.js';
import { kickoutWeWon, outcomeDef, oppScoreEntry } from '../events.js';

// row: 'scores' | 'kickouts' | 'turnovers'. good: true = went our way.
// value: points for a score (goal 3, 2-pointer 2, point 1).
export function timelineMarks(log, played = {}, cfg = CONFIG) {
  const marks = [];
  for (const ev of sortEvents(activeEvents(log))) {
    const min = matchMs(ev.half, ev.timeMs, played, cfg) / 60000;
    const base = { id: ev.id, half: ev.half, min };
    if (ev.type === 'attack') {
      const score = outcomeDef('attack', ev.outcome).score;
      if (score) marks.push({ ...base, row: 'scores', good: true, value: cfg.SCORE_VALUES[score] });
      else if (ev.outcome === 'turnover') marks.push({ ...base, row: 'turnovers', good: false });
    } else if ((oppScoreEntry(ev)?.n ?? 0) > 0) {
      marks.push({ ...base, row: 'scores', good: false, value: cfg.SCORE_VALUES[oppScoreEntry(ev).kind] });
    } else if (ev.type === 'kickout') {
      marks.push({ ...base, row: 'kickouts', good: kickoutWeWon(ev) });
    } else if (ev.type === 'turnover') {
      marks.push({ ...base, row: 'turnovers', good: ev.outcome === 'won' });
    }
  }
  return marks.sort((a, b) => a.min - b.min); // drawn by the minute, not the tap order
}

// Where each half starts and ends on the strip, in minutes. Always shows
// both normal halves; extra time only once it's been reached.
export function timelineHalves(log, currentHalf = 1, played = {}, cfg = CONFIG) {
  const last = Math.max(2, currentHalf, ...activeEvents(log).map((e) => e.half));
  const halves = [];
  for (let h = 1; h <= last; h++) {
    const start = matchMs(h, 0, played, cfg) / 60000;
    halves.push({ half: h, start, end: start + (played?.[h] ?? halfLengthMs(h, cfg)) / 60000 });
  }
  return halves;
}
