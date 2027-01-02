// Helpers to drive the real app like a logger on an iPad (1180x688, Safari with tabs).
import { createRequire } from 'node:module';
export const { chromium } = createRequire(import.meta.url)('playwright');
export const MIN = 60000;
export const BASE = process.env.BASE_URL || 'http://localhost:8000/';
export const OUT = process.env.OUT_DIR || '/tmp'; // screenshots and files

// layout: the match screen version; left out = the app's own default.
export async function open({ start = Date.parse('2026-12-10T19:30:00Z'), sw = 'block', layout = null } = {}) {
  const browser = await chromium.launch();
  // JJ's iPad in Safari with the tab bar showing: 1180 x 688, plus the 20pt
  // home-bar safe area at the bottom (env() can't be emulated, so set --safe-b).
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 688 }, hasTouch: true, serviceWorkers: sw, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--safe-b', '20px')));
  if (layout) await page.addInitScript((k) => { if (!localStorage.getItem('msp.layout')) localStorage.setItem('msp.layout', k); }, layout);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start);
  // Short waits (see click) come off the next long jump, so match times stay exact.
  const jump = page.clock.fastForward.bind(page.clock);
  let owed = 0;
  page.wait = async (ms) => { owed += ms; await jump(ms); };
  page.clock.fastForward = async (ms) => { const back = ms > 20000 ? Math.min(owed, ms) : 0; owed -= back; await jump(ms - back); };
  await page.goto(BASE);
  await page.waitForSelector('#home:not([hidden])');
  return { browser, ctx, page, errors };
}

// These ignore a second tap within DOUBLE_TAP_MS (0.7 s) of the last one, and
// test clocks stand still, so let a moment pass first, as a person would.
const WAITS = /data-scorer|#stripRedo|#stripUndo|data-confirm-half|data-end-match|data-close|data-half-back/;
export const click = async (page, sel) => {
  if (WAITS.test(sel)) await page.wait?.(800);
  await page.locator(sel).first().click();
};
// Next half / End match ask for a second tap while there's time left.
export async function tapTwice(page, sel) { await click(page, sel); await click(page, sel); }

// Tap a pitch spot given normalised metres (x across, y from OUR goal).
export async function tapPitch(page, x, y) {
  const pt = await page.evaluate(([x, y]) => {
    const svg = document.querySelector('#pitch svg');
    const g = svg.querySelector('g');
    const m = g.getScreenCTM(); // includes the dir transform
    return { sx: m.a * x + m.c * y + m.e, sy: m.b * x + m.d * y + m.f };
  }, [x, y]);
  await page.mouse.click(pt.sx, pt.sy);
}

export async function setupMatch(page, { opp = null, starters = 15, subs = 8, turnovers = true, koOurs = true, koTheirs = true, oppShots = false, chains = false, notes = '' } = {}) {
  await click(page, '#goNew');
  await page.waitForSelector('#setup:not([hidden])');
  // Opposition from the pick-list
  await click(page, '#fOpp');
  const pick = opp ? `#fOpp + .combo-list [data-pick="${opp}"]` : '#fOpp + .combo-list [data-pick]';
  await click(page, pick);
  await page.waitForSelector('#fOpp + .combo-list', { state: 'hidden' }); // the pick animates, then the list closes
  for (const [id, on] of [['turnovers', turnovers], ['kickouts_ours', koOurs], ['kickouts_theirs', koTheirs], ['opp_shots', oppShots], ['attack_chains', chains]]) {
    const box = page.locator(`[data-module="${id}"]`);
    if ((await box.isChecked()) !== on) await box.click({ force: true });
  }
  // Clear any remembered team, then place from the bank by tap-tap.
  for (let i = 0; i < 40; i++) {
    const placed = page.locator('.tp-slot .pchip, .tp-subs .pchip');
    if (!(await placed.count())) break;
    await placed.first().click();
    await click(page, '.tp-bank h4');
  }
  for (let n = 1; n <= starters; n++) {
    await click(page, '.tp-bank .pchip');
    await click(page, `[data-slot="${n}"]`);
  }
  for (let i = 0; i < subs; i++) {
    await click(page, '.tp-bank .pchip');
    await click(page, '.tp-subs h4');
  }
  if (notes) await page.locator('#fNotes').fill(notes);
  await page.screenshot({ path: OUT + '/setup-full.png' });
  await click(page, '#setupSubmit');
  await page.waitForSelector('#live:not([hidden])');
}

export async function lineup(page) {
  return page.evaluate(async () => {
    const { loadMatches } = await import('/src/db.js');
    const m = (await loadMatches()).find((x) => x.status === 'live');
    return m.lineup;
  });
}

export async function liveMeta(page) {
  return page.evaluate(async () => {
    const { loadMatches, loadEvents } = await import('/src/db.js');
    const all = await loadMatches();
    const m = all.sort((a, b) => b.createdAt - a.createdAt)[0];
    return { meta: m, log: await loadEvents(m.id) };
  });
}
