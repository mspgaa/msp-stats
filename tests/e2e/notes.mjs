// Match notes (JJ, 2026-12-15): typed at setup, added to on the Export sheet
// and on a past match, and saved in the match info JSON.
import { OUT, open, setupMatch, click, MIN, liveMeta } from './lib.mjs';
const { browser, page, errors } = await open();
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
await setupMatch(page, { notes: 'Wet. #6 out injured.' });
check('setup notes saved', (await liveMeta(page)).meta.notes, 'Wet. #6 out injured.');
await click(page, '#openExport');
check('export sheet shows notes', await page.locator('#matchNotes').inputValue(), 'Wet. #6 out injured.');
check('notes folded, summary shows the start', (await page.locator('.notes-fold summary').innerText()).startsWith('Match notes: Wet.'), true);
await click(page, '.notes-fold summary');
await page.locator('#matchNotes').fill('Wet. #6 out injured. Ref strict on steps.');
await page.screenshot({ path: OUT + '/notes-export.png' });
await click(page, '#sheet .sheet-head [data-close]');
check('export notes saved', (await liveMeta(page)).meta.notes, 'Wet. #6 out injured. Ref strict on steps.');
check('header JSON has notes', await page.evaluate(async () => (await import('/src/csv.js')).matchHeader({ notes: 'x' }).notes), 'x');
// No internet: warning by Save file (HEAD check fails).
await click(page, '#openExport');
check('online: no warning', await page.locator('.net-warn').count(), 0);
await page.context().setOffline(true);
await page.evaluate(() => dispatchEvent(new Event('offline')));
await page.waitForSelector('.net-warn', { timeout: 8000 }).catch(() => {});
check('offline: warning shows before a file is picked', await page.locator('.net-warn').count(), 1);
await click(page, '[data-pick-file="half"]'); await page.waitForSelector('[data-save-file]');
check('offline: still there with a file picked', await page.locator('.net-warn').count(), 1);
check('offline: export sheet does not scroll', await page.evaluate(() => { const s = document.querySelector('#sheet'); return s.scrollHeight <= s.clientHeight; }), true);
await page.screenshot({ path: OUT + '/notes-offline.png' });
await page.context().setOffline(false);
await page.evaluate(() => dispatchEvent(new Event('online')));
await page.waitForSelector('.net-warn', { state: 'detached', timeout: 8000 }).catch(() => {});
check('back online: warning gone', await page.locator('.net-warn').count(), 0);
check('no page errors', errors.filter((e) => !e.includes('Offline copy not installed')), []);
await browser.close();
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
