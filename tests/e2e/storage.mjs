// When the iPad's storage misbehaves: failed saves, failed reads, two tabs,
// bad imported files, what counts as backed up, and half-typed work.
import { readFileSync, writeFileSync } from 'node:fs';
import { BASE, MIN, OUT, open, setupMatch, click, tapPitch, liveMeta } from './lib.mjs';
import { matchesFromFiles, unzipFiles } from '../../src/import.js';
import { zipFiles } from '../../src/zip.js';

const fails = [];
const check = (w, g, x) => { const ok = JSON.stringify(g) === JSON.stringify(x); console.log(`${ok ? 'ok  ' : 'FAIL'} ${w}: ${JSON.stringify(g)}${ok ? '' : ` (want ${JSON.stringify(x)})`}`); if (!ok) fails.push(w); };
const ROOT = new URL('../../', import.meta.url);
const SAMPLE = new URL('analysis/sample-data/2027-03-06_ballyvale_match.zip', ROOT).pathname;

let { browser, ctx, page, errors } = await open({ layout: 'tabs' }); // the fallback version; Next up is in next-up.mjs and full-match.mjs
const text = (sel, p = page) => p.locator(sel).textContent();
const shown = (id, p = page) => p.locator(`#${id}`).isVisible();
const line = async (p = page) => ((await shown('unsaved', p)) ? text('#unsaved', p) : '');
const point = async (p = page) => { await tapPitch(p, 40, 120); await click(p, '.formation [data-field-player="11"]'); await click(p, '[data-attack="point"]'); await p.clock.runFor(1500); await p.waitForTimeout(80); };
const live = (p = page) => p.waitForSelector('#live:not([hidden])', { timeout: 6000 });
const home = (p = page) => p.waitForSelector('#home:not([hidden])', { timeout: 6000 });
// The next event writes fail: 'abort' = what a full disk does, 'throw' = refused at once.
const breakWrites = (how) => page.evaluate((h) => {
  const P = IDBObjectStore.prototype;
  window.realPut ??= P.put;
  P.put = !h ? window.realPut : function put(v) {
    if (this.name !== 'events') return window.realPut.call(this, v);
    if (h === 'throw') throw new DOMException('full', 'QuotaExceededError');
    const r = window.realPut.call(this, v);
    r.addEventListener('success', () => this.transaction.abort());
    return r;
  };
}, how);

// ---------- failed writes ----------
await setupMatch(page, { subs: 2 });
await click(page, '#clockToggle'); await page.clock.runFor(31000);
await point();
check('all saved: no line', await line(), '');
await breakWrites('abort');
await point();
check('aborted save is noticed', await line(), '1 event not saved yet. Export the match soon.');
await breakWrites('throw');
await point();
check('second failure adds up', await line(), '2 events not saved yet. Export the match soon.');
await click(page, '#flip'); await page.clock.runFor(9000); // banners come and go
check('line stays when banners clear', await line(), '2 events not saved yet. Export the match soon.');
const fit = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const p = document.querySelector('.panel'); return { over: r('#strip .last').bottom <= r('#unsaved').top, page: document.documentElement.scrollHeight <= innerHeight, panel: p.scrollHeight <= p.clientHeight + 1 }; });
check('line covers nothing, nothing scrolls', fit, { over: true, page: true, panel: true });
await page.screenshot({ path: OUT + '/storage-unsaved.png' });
await breakWrites(null);
await page.clock.runFor(5000); await page.waitForTimeout(150);
check('saved again within 5 s, line gone', [await line(), (await liveMeta(page)).log.length], ['', 3]);
await breakWrites('abort'); await point(); await breakWrites(null); await point();
check('the next log saves both', [await line(), (await liveMeta(page)).log.length], ['', 5]);

// ---------- connection dropped (iOS does this in the background) ----------
await page.evaluate(() => { const o = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...a) { if (!window.dropped) { window.dropped = true; this.close(); } return o.apply(this, a); }; });
await point();
check('dropped connection: reopened, nothing lost', [await line(), (await liveMeta(page)).log.length], ['', 6]);

// ---------- reload mid-match ----------
for (let i = 0; i < 3; i++) { await page.reload(); await live(); }
check('reload goes straight back in, every time', await text('#scoreUs'), '0-06 (6)');
await point();
check('and can log', (await liveMeta(page)).log.length, 7);

// ---------- events cannot be read ----------
await page.addInitScript(() => { if (sessionStorage.failEv) { const g = IDBIndex.prototype.getAll; IDBIndex.prototype.getAll = function (...a) { if (sessionStorage.failEv) throw new Error('Connection lost'); return g.apply(this, a); }; } });
await page.evaluate(() => { sessionStorage.failEv = '1'; });
await page.reload(); await home();
check('unreadable match is not opened empty', [await text('#resumeBar b'), await text('#resumeYes'), await shown('live')], ['Could not read the match', 'Try again', false]);
await page.screenshot({ path: OUT + '/storage-unread.png' });
await click(page, '#resumeYes'); await page.waitForTimeout(200);
check('Try again while still broken: still blocked', [await text('#resumeBar b'), await shown('live')], ['Could not read the match', false]);
await page.evaluate(() => { delete sessionStorage.failEv; });
await click(page, '#resumeYes'); await live();
check('Try again once it works: all there', await text('#scoreUs'), '0-07 (7)');

// ---------- two tabs ----------
const p2 = await ctx.newPage();
await p2.goto(BASE); await p2.waitForTimeout(300); await p2.clock.runFor(2000); await home(p2);
check('second tab says so', [await text('#resumeBar b', p2), await shown('live', p2)], ['This match is open in another tab', false]);
const second = setupMatch(p2, { subs: 0 }).catch(() => {});
for (let i = 0; i < 40 && !(await shown('banner', p2)); i++) { await p2.waitForTimeout(250); if (await shown('setup', p2)) await p2.clock.runFor(200); }
check('second tab cannot start one either', [await text('#banner', p2), await shown('live', p2)], ['A match is open in another tab. Close that tab first.', false]);
check('first tab still live', (await liveMeta(page)).meta.status, 'live');
await click(page, '#openExport'); await click(page, '[data-to-menu]'); await home();
await click(p2, '#setupMenu'); await home(p2);
await click(p2, '#resumeYes'); await live(p2);
check('left in the first tab: second tab opens it', await text('#scoreUs', p2), '0-07 (7)');
await click(page, '#resumeYes'); await page.waitForTimeout(200); await page.clock.runFor(2000); await page.waitForTimeout(200);
check('first tab is now the blocked one', await text('#resumeBar b'), 'This match is open in another tab');
await click(page, '#resumeYes'); await live(); await home(p2);
check('Use this tab moves it over', [await shown('live'), await text('#resumeBar b', p2)], [true, 'This match is open in another tab']);
await p2.close();

// ---------- backed up or not ----------
await page.evaluate(() => { Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 }); });
const exportZip = async () => {
  await click(page, '#openExport'); await click(page, '[data-pick-file="zip"]'); await page.waitForSelector('[data-save-file]');
  const [d] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
  await page.waitForTimeout(100); await click(page, '#sheet [data-close]');
  const path = `${OUT}/storage-${Date.now()}.zip`; await d.saveAs(path); return path;
};
const backed = async () => { const { meta } = await liveMeta(page); return !!meta.exportedAt && meta.exportedAt >= (meta.changedAt ?? 0); };
check('before any export', await backed(), false);
const early = await exportZip();
check('after an export', await backed(), true);
await page.clock.runFor(1000);
await click(page, '#clockToggle'); await click(page, '#clockToggle'); await page.waitForTimeout(80);
check('pausing the clock changes nothing', await backed(), true);
await point();
check('one more event: out of date', await backed(), false);
await exportZip();
// Notes are kept while typing, not only when the box is left.
await click(page, '#openExport'); await click(page, '.notes-fold summary');
await page.locator('#matchNotes').pressSequentially('strong wind');
await page.clock.runFor(600); await page.waitForTimeout(80);
check('notes saved half a second after typing', (await liveMeta(page)).meta.notes, 'strong wind');
check('notes count as a change', await backed(), false);
await click(page, '#sheet [data-close]'); await click(page, '#openExport');
check('Export says so', (await text('#sheet')).includes('it has changed since'), true);
await click(page, '.notes-fold summary'); await page.locator('#matchNotes').press('End'); await page.locator('#matchNotes').pressSequentially(', wet');
await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await page.waitForTimeout(80);
check('notes saved when the page goes away', (await liveMeta(page)).meta.notes, 'strong wind, wet');
await click(page, '#sheet [data-close]');
await click(page, '#clockToggle'); await click(page, '#nextHalf'); await click(page, '[data-confirm-half]'); await click(page, '[data-confirm-half]');
await click(page, '#nextHalf'); await click(page, '[data-end-match]');
check('End match warns', await text('[data-end-match]'), '35:00 left. Changed since the export. Tap again to end');
await click(page, '[data-end-match]'); await home();
await click(page, '#homeMatches .match-row'); await page.waitForSelector('[data-hold-delete]');
check('delete note is honest', (await text('#sheet')).includes('It changed after it was last saved to a file'), true);
await click(page, '#sheet [data-close]'); await page.clock.runFor(1000);

// ---------- setup draft ----------
await click(page, '#goNew'); await page.waitForSelector('#setup:not([hidden])');
await click(page, '#fOpp'); await click(page, '#fOpp + .combo-list [data-pick]'); await page.clock.runFor(500);
await page.locator('#fNotes').fill('windy');
await click(page, '.tp-slot .pchip'); await click(page, '.tp-bank h4');
const form = () => page.evaluate(() => [document.querySelector('#fOpp').value, document.querySelector('#fNotes').value, document.querySelectorAll('.tp-slot.full').length]);
const before = await form();
await page.reload(); await home(); await click(page, '#goNew'); await page.waitForSelector('#setup:not([hidden])');
check('half-filled New match survives a reload', await form(), before);
await setupMatchFromHere();
async function setupMatchFromHere() { await click(page, '#setupSubmit'); await click(page, '#setupSubmit'); await live(); await click(page, '#openExport'); await click(page, '[data-to-menu]'); await home(); }
await click(page, '#goNew');
check('and is cleared by Start', (await form()).slice(0, 2), ['', '']);
await click(page, '#setupMenu'); await home();

// ---------- import: more in the file than on the iPad ----------
const fs = await unzipFiles(readFileSync(SAMPLE));
const csv = fs.find((f) => f.name.endsWith('csv')); const js = fs.find((f) => f.name.endsWith('json'));
const total = matchesFromFiles(fs).matches[0].events.length;
const mk = (name, c, h = js.text) => { const p = `${OUT}/storage-${name}.zip`; writeFileSync(p, zipFiles([{ name: 'a_events.csv', text: c }, { name: 'a_header.json', text: h }])); return p; };
const imp = async (p) => { await page.setInputFiles('#importFiles', p); await page.waitForTimeout(400); };
const count = () => page.evaluate(async () => (await (await import('/src/db.js')).loadEvents('sample-01')).length);
await imp(mk('short', csv.text.split('\n').slice(0, 11).join('\n')));
check('short copy in', await count(), 10);
await imp(SAMPLE);
check('offered, not done', [await text('#sheet h2'), await count()], ['The file has more events', 10]);
await page.screenshot({ path: OUT + '/storage-replace.png' });
await click(page, '[data-replace]'); await page.waitForTimeout(150);
check('replaced on the tap', await count(), total);
await click(page, '#sheet [data-close]'); await page.clock.runFor(500);
await imp(SAMPLE);
check('same again: already here', [(await text('#savedCount')).startsWith('Imported 0 matches. 1 already here.'), await page.locator('#sheet').isVisible()], [true, false]);
await imp(early);
check('an older export of a fuller match is not offered', await page.locator('#sheet').isVisible(), false);
await imp(mk('bad', csv.text.replaceAll('sample-01', 'bad-1').replace('attack,wide', 'attack,saved'), js.text.replaceAll('sample-01', 'bad-1')));
check('bad file named, with the reason', await text('#banner'), 'Not imported: v Ballyvale (2027-03-06): attack outcome "saved" is not known');

// ---------- a bad match already on the iPad ----------
await page.evaluate(async () => {
  const db = await import('/src/db.js');
  const all = await db.loadMatches();
  for (const x of all) if (x.status === 'live') await db.saveMatch({ ...x, status: 'closed' }); // or the reload goes back into it
  const m = all.find((x) => x.id === 'sample-01');
  await db.saveMatch({ ...m, id: 'brick', opposition: 'Brick"><img src=x onerror="window.hit=1">', date: 20270101, colours: { us: 5, them: 5 }, lineup: { a: 1 }, createdAt: Date.parse('2027-04-01') });
  await db.saveEvent({ id: 'brick-1', matchId: 'brick', type: 'attack', outcome: 'saved', half: 1, timeMs: 0, seq: 1 });
  await db.saveMatch({ ...m, id: 'evil', opposition: 'E"><img src=x onerror="window.hit=1">', lineup: [{ playerId: 'q"><img src=x onerror="window.hit=1">', name: 'Q', number: 1, role: 'start' }] });
  await db.saveSquad([...(await db.loadSquad()), { id: 's"><img src=x onerror="window.hit=1">', name: 'Zed <img src=x onerror="window.hit=1">', number: 40, position: '' }]);
});
errors.length = 0;
await page.reload(); await home();
check('boot still reaches Home', await shown('home'), true);
const bad = '[data-past="brick"]';
check('its row says so', (await text(`#homeMatches ${bad}`)).includes("can't be read"), true);
await click(page, '#goSeason'); await page.waitForSelector('#season:not([hidden])');
check('season leaves it out and says so', [(await text('#seasonBody')).includes("1 match can't be read and is not counted."), await page.locator('#seasonBody table').count() > 0], [true, true]);
await click(page, '#goPlayers'); await page.waitForSelector('#players:not([hidden])');
await click(page, '#goHome'); await home();
await click(page, '#goSquad'); await page.waitForTimeout(100); await click(page, '#sheet [data-close]'); await page.clock.runFor(500);
await click(page, '#goNew'); await page.waitForTimeout(100); await click(page, '#setupMenu'); await home();
await click(page, bad); await page.waitForSelector('[data-hold-delete]');
await page.screenshot({ path: OUT + '/storage-bad-match.png' });
const box = await page.locator('[data-hold-delete]').boundingBox();
await page.mouse.move(box.x + 20, box.y + 10); await page.mouse.down(); await page.clock.runFor(1500); await page.mouse.up(); await page.waitForTimeout(200); await page.clock.runFor(500);
check('and it can be deleted', await page.locator(bad).count(), 0);
check('no markup ran', await page.evaluate(() => window.hit ?? 0), 0);

// ---------- status line in the sidebar ----------
const foot = await page.locator('.side-foot').boundingBox();
check('version line shows, on screen', [(await text('.side-foot')).startsWith('v1'), foot.y + foot.height <= 688], [true, true]);
await page.screenshot({ path: OUT + '/storage-home.png' });
check('no page errors', errors.filter((e) => !/Offline copy|Failed to load resource/.test(e)), []);
await browser.close();

// ---------- storage dead from the start ----------
for (const [name, kill] of [
  ['refuses', () => { const real = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { if (window.fixed) return real.apply(this, a); const r = {}; setTimeout(() => { r.error = new DOMException('no', 'SecurityError'); r.onerror?.(); }, 5); return r; }; }],
  ['never answers', () => { const real = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { return window.fixed ? real.apply(this, a) : {}; }; }],
]) {
  ({ browser, ctx, page, errors } = await open());
  await page.addInitScript(kill);
  await page.reload();
  for (let i = 0; i < 25 && !(await shown('home')); i++) { await page.clock.runFor(1000); await page.waitForTimeout(30); }
  check(`storage ${name}: Home still opens, and says so`, [await shown('home'), await line()], [true, 'On-device storage is not available. New data will be lost on reload.']);
  await click(page, '#goSeason'); await page.clock.runFor(1500); await click(page, '#goHome'); await page.waitForTimeout(100);
  check('line is not wiped by going Home', (await line()).startsWith('On-device storage'), true);
  await setupMatch(page, { subs: 0 });
  await click(page, '#clockToggle'); await page.clock.runFor(31000); await point(); await page.clock.runFor(20000); await page.waitForTimeout(100);
  check('can still log, and says it is not saved', await line(), '1 event not saved yet. Export the match soon.');
  await page.evaluate(() => { window.fixed = true; });
  for (let i = 0; i < 6; i++) { await page.clock.runFor(5000); await page.waitForTimeout(100); }
  check('storage comes back: event written', (await liveMeta(page)).log.length, 1);
  await click(page, '#openExport'); await click(page, '[data-to-menu]'); await page.clock.runFor(1000); await home();
  for (let i = 0; i < 3; i++) { await page.clock.runFor(5000); await page.waitForTimeout(100); }
  check('and all is well again', await line(), '');
  await browser.close();
}
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
