// Match in progress: menu route, backing out of a new match, auto-resume on reload.
import { open, setupMatch, click, tapPitch, MIN } from './lib.mjs';
const { browser, page, errors } = await open();
const fails = [];
const check = (w, g, x) => { const ok = JSON.stringify(g) === JSON.stringify(x); console.log(`${ok ? 'ok  ' : 'FAIL'} ${w}: ${JSON.stringify(g)}${ok ? '' : ` (want ${JSON.stringify(x)})`}`); if (!ok) fails.push(w); };
const statuses = () => page.evaluate(async () => {
  const { loadMatches } = await import('/src/db.js');
  return (await loadMatches()).map((m) => m.status).sort();
});

await setupMatch(page);
await click(page, '#clockToggle');
await page.clock.fastForward(2 * MIN);
await click(page, `[data-field-player="14"]`); await tapPitch(page, 40, 120); await click(page, `[data-attack="point"]`);
await page.waitForTimeout(200);
// Export sheet -> Main menu: match stays open, resume bar shows.
await click(page, '#openExport'); await click(page, '[data-to-menu]');
await page.waitForSelector('#home:not([hidden])');
check('resume bar after Main menu', await page.locator('#resumeBar').isVisible(), true);
// New match, then back out: the open match must still be live.
await click(page, '#goNew'); await page.waitForSelector('#setup:not([hidden])');
check('opening setup keeps match live', await statuses(), ['live']);
await click(page, '#setupMenu'); await page.waitForSelector('#home:not([hidden])');
check('resume bar after backing out', await page.locator('#resumeBar').isVisible(), true);
await click(page, '#resumeYes'); await page.waitForSelector('#live:not([hidden])');
check('score kept', await page.locator('#scoreUs').textContent(), '0-01 (1)');
// Reload mid-match goes straight back to logging.
await page.reload(); await page.waitForSelector('#live:not([hidden])');
check('auto-resume on reload', await page.locator('#scoreUs').textContent(), '0-01 (1)');
// Starting a second match closes the first.
await click(page, '#openExport'); await click(page, '[data-to-menu]');
await page.waitForSelector('#home:not([hidden])');
await setupMatch(page);
check('new match closes old one', await statuses(), ['closed', 'live']);
// A match left open for 5 hours does not auto-resume.
await page.clock.fastForward(5 * 60 * MIN);
await page.reload(); await page.waitForSelector('#home:not([hidden])');
check('stale match: menu with resume bar', await page.locator('#resumeBar').isVisible(), true);
console.log(errors.filter((e) => !e.includes('Offline'))); console.log(fails.length ? 'FAILED' : 'ALL OK');
await browser.close();
