// Every screen must fit without scrolling. Usage: node tests/e2e/fit.mjs [WxHxSAFE]
// Default 1180x688x20 = JJ's iPad in Safari with the tab bar. Also try 1180x747x0, 1180x796x20 (Home Screen app).
import { BASE, OUT } from './lib.mjs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [W, H, SAFE] = (process.argv[2] || '1180x688x20').split('x').map(Number);
const MIN = 60000;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: W, height: H }, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
const start = Date.parse('2026-12-10T19:30:00Z');
await page.clock.install({ time: start }); await page.clock.pauseAt(start);
await page.addInitScript((s) => { document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--safe-b', `${s}px`)); }, SAFE);
await page.goto(BASE); await page.waitForSelector('#home:not([hidden])');
const click = (s) => page.locator(s).first().click();
let failed = 0;
const report = async (name) => {
  await page.waitForTimeout(250);
  const r = await page.evaluate(() => {
    const out = [];
    const vh = innerHeight;
    if (document.documentElement.scrollHeight > vh + 1) out.push(`page scrolls ${document.documentElement.scrollHeight}>${vh}`);
    for (const el of document.querySelectorAll('.panel, #statsView, #statsView > *, .setup .card, .setup-right, .setup-left, #sheet, .pane, .tp-bank, .strip')) {
      if (el.closest('[hidden]') || !el.offsetParent && el.id !== 'sheet') continue;
      const cs = getComputedStyle(el);
      if (el.id === 'sheet' && !el.open) continue;
      if (el.scrollHeight > el.clientHeight + 1 && cs.overflowY !== 'visible') out.push(`${el.className || el.id} scrolls ${el.scrollHeight}>${el.clientHeight}`);
      const rb = el.getBoundingClientRect().bottom;
      if (rb > vh + 1) out.push(`${el.className || el.id} bottom ${Math.round(rb)}>${vh}`);
    }
    // anything clickable below the fold
    for (const bt of document.querySelectorAll('button, input, select')) {
      if (!bt.offsetParent) continue;
      const r = bt.getBoundingClientRect();
      if (bt.closest('details:not([open])')) continue;
      if (r.height && r.bottom > vh + 1 && !bt.closest('#sheet:not([open])')) { out.push(`below fold: ${(bt.id || bt.textContent || bt.name).trim().slice(0, 30)} @${Math.round(r.bottom)}`); }
    }
    return [...new Set(out)].slice(0, 12);
  });
  if (r.length) failed += 1;
  console.log(`${r.length ? 'FAIL' : 'ok  '} ${name}${r.length ? '\n     ' + r.join('\n     ') : ''}`);
  
};
await report('home');
await click('#goSeason'); await report('season');
await click('#goNew'); await page.waitForSelector('#setup:not([hidden])');
await report('setup-empty');
await click('#fOpp'); await click('#fOpp + .combo-list [data-pick]');
for (let n = 1; n <= 15; n++) { await click('.tp-bank .pchip'); await click(`[data-slot="${n}"]`); }
for (let i = 0; i < 8; i++) { await click('.tp-bank .pchip'); await click('.tp-subs h4'); }
for (const id of ['turnovers']) { const box = page.locator(`[data-module="${id}"]`); if (!(await box.isChecked())) await box.click({ force: true }); }
await report('setup-full');
await click('#setupSubmit'); await page.waitForSelector('#live:not([hidden])');
await report('live-prestart');
await click('#clockToggle'); await page.clock.fastForward(MIN);
// tap pitch to set a spot (shows "Spot set ✓ clear")
const box = await page.locator('#pitch svg').boundingBox();
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.3);
await report('live-spot');
await click('[data-field-player="14"]'); await click('[data-attack="point"]');
await report('live-event');
await click('[data-sub-start]'); await report('live-sub'); await click('[data-sub-cancel]');
await click('[data-mode="ours"]'); await report('live-ko'); await click('[data-mode="attack"]');
await click('[data-card-start]'); await report('card-sheet'); await click('#sheet [data-close]');
await click('#oppScoreBtn'); await page.waitForSelector('[data-mode="oppshot"].on'); await report('live-oppshot');
await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5); await click('[data-oppshot="wide"]'); await report('live-oppshot-logged'); await click('[data-mode="attack"]');
await click('#clockAdjust'); await report('clock-sheet'); await click('#sheet [data-close]');
await click('#openEvents'); await report('events-sheet'); await click('#sheet [data-close]');
await click('#openHelp'); await report('help-sheet'); await page.screenshot({ path: OUT + '/help.png' }); await click('#sheet [data-close]');
await click('#openExport'); await report('export-sheet'); await click('#sheet [data-close]');
await click('#nextHalf'); await report('half-sheet'); await click('#sheet [data-close]');
await click('#viewToggle'); await page.waitForTimeout(300); await report('stats');
// The "One board" version: board, spot and free set, player question, sub (each kind of button in board.mjs).
await click('#viewToggle');
await click('#openHelp'); await click('#sheet [data-open-layout]'); await click('#sheet [data-layout="board"]'); await report('layout-sheet'); await click('#sheet [data-close]');
await page.clock.fastForward(1000); await report('board');
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.3); await click('#fromFree'); await report('board-spot');
await click('[data-attack="point"]'); await report('board-question');
await page.clock.fastForward(1000); await click('.b-ask [data-scorer-skip]'); await page.clock.fastForward(1000);
await click('[data-attack="turnover"]'); await page.clock.fastForward(1000); await click('.b-ask [data-scorer="14"]'); await report('board-how');
await click('[data-sub-start]'); await report('board-sub-on'); await click('[data-sub-on]'); await report('board-sub-off');
await page.clock.fastForward(1000); await click('[data-sub-cancel]');
// "At the finger": the panel, the block and the player question.
await click('#openHelp'); await click('#sheet [data-open-layout]'); await click('#sheet [data-layout="finger"]'); await click('#sheet [data-close]');
await page.clock.fastForward(MIN); await report('finger');
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.3); await report('finger-block');
await click('[data-finger-kind="attack"]'); await click('#fingerBlock [data-attack="point"]'); await page.clock.fastForward(MIN); await report('finger-player');
await click('#sheet [data-scorer="14"]'); await page.clock.fastForward(MIN); await click('[data-sub-start]'); await report('finger-sub'); await click('[data-sub-cancel]');
console.log(errors);
console.log(failed ? 'FAILED' : 'ALL OK');
await b.close();
