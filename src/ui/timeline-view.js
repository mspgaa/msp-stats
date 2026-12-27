// Draws the timeline strip as SVG from timelineMarks / timelineHalves.

const ROWS = [['scores', 'Scores'], ['kickouts', 'Kickouts'], ['turnovers', 'Turnovers']];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function timelineSvg(marks, halves, { rows = ['scores', 'kickouts', 'turnovers'], names = { us: 'Us', them: 'Opp' } } = {}) {
  const shown = ROWS.filter(([k]) => rows.includes(k));
  const W = 600; const L = 72; const rowH = 22; const top = 14;
  const H = top + shown.length * rowH + 4;
  const end = halves.at(-1)?.end ?? 70;
  const x = (min) => L + (Math.min(min, end) / end) * (W - L - 6);
  const parts = [];
  for (const h of halves) {
    parts.push(`<rect x="${x(h.start)}" y="${top}" width="${x(h.end) - x(h.start) - 2}" height="${shown.length * rowH}" rx="6" class="tl-half"/>`);
    parts.push(`<text x="${x(h.start) + 4}" y="10" class="tl-label">${h.half <= 2 ? `${h.half === 1 ? '1st' : '2nd'}` : `ET ${h.half - 2}`}</text>`);
  }
  shown.forEach(([k, label], i) => {
    const cy = top + i * rowH + rowH / 2;
    parts.push(`<text x="0" y="${cy + 4}" class="tl-row">${label}</text>`);
    for (const m of marks.filter((mk) => mk.row === k)) {
      // Scores: ours above the line, theirs below; bigger for bigger scores.
      const dy = k === 'scores' ? (m.good ? -5 : 5) : 0;
      const r = k === 'scores' ? 2.5 + (m.value ?? 1) : 3.5;
      parts.push(`<circle cx="${x(m.min).toFixed(1)}" cy="${cy + dy}" r="${r}" class="${m.good ? 'tl-good' : 'tl-bad'}"/>`);
    }
  });
  return `<svg class="timeline" viewBox="0 0 ${W} ${H}" role="img" aria-label="Timeline: green went ${esc(names.us)}'s way, red went ${esc(names.them)}'s way">${parts.join('')}</svg>`;
}
