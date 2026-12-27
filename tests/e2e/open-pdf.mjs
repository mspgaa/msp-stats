// Open a PDF report inside the app: offline, mid-match, then Back and Save.
import { OUT, open, setupMatch, click, tapPitch, liveMeta, MIN } from './lib.mjs';
import { readFileSync } from 'node:fs';
let bad = 0;
const check = (name, ok) => { console.log(ok ? 'ok  ' : 'FAIL', name); if (!ok) bad++; };
const { browser, ctx, page, errors } = await open({ sw: 'allow' });
await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
await page.reload(); await page.waitForSelector('#home:not([hidden])');
await ctx.setOffline(true); // no signal from here on

const pagesShown = async (n) => { await page.waitForFunction((k) => document.querySelectorAll('#pdfView canvas').length === k, n, { timeout: 20000 }); return true; };
const inked = () => page.evaluate(() => [...document.querySelectorAll('#pdfView canvas')].every((c) => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let dark = 0; for (let i = 0; i < d.length; i += 40) if (d[i] < 120) dark++;
  return dark > 200;
}));

await setupMatch(page);
await click(page, '#clockToggle'); await page.clock.fastForward(MIN);
await click(page, '[data-field-player="14"]'); await tapPitch(page, 40, 125); await click(page, '[data-attack="point"]');
const before = await liveMeta(page);
await click(page, '#openExport');
await click(page, '[data-pick-file="half"]');
await page.waitForSelector('[data-open-file]');
await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finish())));
await page.screenshot({ path: OUT + '/open-1-buttons.png' });
await click(page, '[data-open-file]');
check('half-time report opens with 1 page, offline', await pagesShown(1));
check('page is drawn, not blank', await inked());
await page.screenshot({ path: OUT + '/open-2-half.png' });
const box = await page.locator('[data-close-pdf]').boundingBox();
check('Back is on screen and big enough to tap', box.y >= 0 && box.height >= 36);
await page.clock.fastForward(MIN);
await click(page, '[data-close-pdf]');
check('Back returns to the Export sheet', await page.locator('#sheet[open] [data-save-file]').isVisible() && !(await page.locator('#pdfView').isVisible()));
await page.waitForFunction(() => !document.querySelector('#pdfView canvas'), null, { timeout: 5000 });
check('page pictures freed', true);
await click(page, '[data-open-file]');
check('opens a second time', await pagesShown(1));
await page.keyboard.press('Escape');
const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dl.saveAs(OUT + '/open-half.pdf');
const pdf = readFileSync(OUT + '/open-half.pdf');
check('Save still gives a whole PDF after opening', pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 5000);

await click(page, '[data-pick-file="full"]');
await page.waitForSelector('.save-name:has-text("FT_report") ~ .row [data-open-file]');
await click(page, '[data-open-file]');
await page.waitForFunction(() => document.querySelectorAll('#pdfView canvas').length >= 4, null, { timeout: 20000 });
check('full-time report shows its pages', await inked());
await page.evaluate(() => { const p = document.querySelector('.pdf-pages'); p.scrollTop = p.scrollHeight; });
check('pages scroll', await page.evaluate(() => document.querySelector('.pdf-pages').scrollTop > 500));
check('Back stays on screen when scrolled', (await page.locator('[data-close-pdf]').boundingBox()).y >= 0);
await page.screenshot({ path: OUT + '/open-3-full.png' });
await click(page, '[data-close-pdf]');
// Phone version: tall pages, shown phone-sized (whole width on screen, not blown up)
await click(page, '[data-pick-file="phone"]');
await page.waitForSelector('.save-name:has-text("FT_phone") ~ .row [data-open-file]');
await page.screenshot({ path: OUT + '/open-4-export.png' });
await click(page, '[data-open-file]');
await page.waitForFunction(() => document.querySelectorAll('#pdfView canvas.tall').length >= 4, null, { timeout: 20000 });
check('phone version shows its pages', await inked());
check('phone pages are tall, phone-sized and inside the screen', await page.evaluate(() => [...document.querySelectorAll('#pdfView canvas')].every((c) => {
  const r = c.getBoundingClientRect(); return Math.abs(r.height / r.width - 2) < 0.02 && r.width <= 440 && r.left >= 0 && r.right <= innerWidth;
})));
await page.screenshot({ path: OUT + '/open-5-phone.png' });
await click(page, '[data-close-pdf]');
await click(page, '[data-pick-file="zip"]');
await page.waitForSelector('.save-name:has-text(".zip")');
check('no Open button for the match data zip', (await page.locator('[data-open-file]').count()) === 0);

const after = await liveMeta(page);
check('match log and clock untouched', JSON.stringify(after.log) === JSON.stringify(before.log) && JSON.stringify(after.meta.clock) === JSON.stringify(before.meta.clock) && after.meta.status === 'live');

// The same from a finished match in the list
await click(page, '[data-to-menu]');
await page.waitForSelector('#home:not([hidden])');
await page.waitForSelector('#sheet', { state: 'hidden' });
await page.evaluate(async () => { const { loadMatches, saveMatch } = await import('/src/db.js'); for (const m of await loadMatches()) await saveMatch({ ...m, status: 'finished' }); });
await page.reload(); await page.waitForSelector('#home:not([hidden])');
await click(page, '[data-past]');
await click(page, '[data-pick-file="half"]');
await click(page, '[data-open-file]');
check('opens from a past match too', await pagesShown(1));
await click(page, '[data-close-pdf]');
await page.screenshot({ path: OUT + '/open-6-past.png' });
check('past match offers the phone version too', await page.locator('#sheet [data-pick-file="phone"]').count() === 1);
check('Back returns to the past match', await page.locator('#sheet[open] [data-save-file]').isVisible());
const real = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e));
check(`no errors ${real.join(' | ')}`, !real.length);
await browser.close();
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0);
