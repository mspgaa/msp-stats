// Optional "how" after every turnover (JJ 2026-12-18): player first, then
// How? buttons in the strip. Lost (in attack or no attack): free given away,
// sideline, own error, tackle / block. Won: tackle / block, their error,
// free / sideline. Checks the strip, the player-sheet order, the edit sheet,
// the stats screen, no scrolling and the PDF page.
import { OUT, open, setupMatch, click, MIN } from './lib.mjs';
import { execSync } from 'node:child_process';
const { browser, page, errors } = await open();
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
const hows = () => page.locator('[data-to-how]').allInnerTexts();
const last = () => page.locator('.strip .last .tx').innerText();

await setupMatch(page); // turnovers on, chains off
await click(page, '#clockToggle');
let el = 0; const at = async (m) => { await page.clock.fastForward(m * MIN - el); el = m * MIN; };

// 1. Attack ended in a turnover, player picked first -> lost buttons straight away.
await at(1); await click(page, '[data-field-player="10"]'); await click(page, '[data-attack="turnover"]');
check('attack turnover: 4 lost buttons', await hows(), ['Free given away', 'Sideline', 'Own error', 'Contact / tackle']);
await page.screenshot({ path: OUT + '/to-how-lost.png' });
await click(page, '[data-to-how="sideline"]');
check('buttons gone after a tap', await page.locator('[data-to-how]').count(), 0);
check('last event says sideline', (await last()).includes(', sideline'), true);

// 2. T/O lost with no player: player sheet first, how only after the pick.
await at(2); await click(page, '[data-to="lost"]');
check('player sheet open first', await page.locator('#sheet[open] [data-scorer]').count() > 0, true);
check('no how buttons while picking', await page.locator('[data-to-how]').count(), 0);
await click(page, '#sheet [data-scorer="4"]');
check('T/O lost: how after the player', (await hows()).length, 4);
await click(page, '[data-to-how="free"]');
check('last event says free given away', (await last()).includes(', free given away'), true);

// 3. T/O won (chains off): 3 won buttons, Unsure in the sheet still asks how.
await at(3); await click(page, '[data-to="won"]'); await click(page, '#sheet [data-scorer-skip]');
check('T/O won: 3 won buttons', await hows(), ['Free / sideline', 'Their error', 'Tackle / block']);
await click(page, '[data-to-how="forced"]');

// 4. Skipped: times out, logging never waits.
await at(4); await click(page, '[data-field-player="12"]'); await click(page, '[data-to="lost"]');
await page.clock.fastForward(10500); el += 10500;
check('how buttons time out', await page.locator('[data-to-how]').count(), 0);

// 4b. No single player (JJ 2026-12-23): plain button, then the How? strip as after a player.
await at(4.5); await click(page, '[data-to="won"]');
check('sheet buttons', await page.locator('#sheet .row.end button').allInnerTexts(), ['Cancel turnover', 'No single player', 'Unsure']);
await page.waitForTimeout(600); await page.screenshot({ path: OUT + '/to-noplayer-sheet.png' });
await click(page, '#sheet [data-scorer-none]');
check('how strip after No single player', (await hows()).length, 3);
await page.screenshot({ path: OUT + '/to-noplayer-how.png' });
await click(page, '[data-to-how="error"]');
check('last event: No player, their error', (await last()).split('\n'), ['Turnover won', "4' No player, their error"]);

// 5. Another attack turnover, typed then changed in the edit sheet.
await at(5); await click(page, '[data-field-player="14"]'); await click(page, '[data-attack="turnover"]');
await click(page, '[data-to-how="error"]');

// Edit sheet: tap the last-event box, change to tackle / block.
await click(page, '.strip .last');
check('edit sheet: how was it lost', await page.locator('#sheet [data-set-how]').count(), 4);
check('edit sheet fits, Done in reach', await page.evaluate(() => { const s = document.querySelector('#sheet'); return s.scrollHeight <= s.clientHeight + 1; }), true);
await page.screenshot({ path: OUT + '/to-edit.png' });
await click(page, '#sheet [data-set-how="forced"]');
check('edit keeps the change', (await page.locator('#sheet [data-set-how].on').innerText()), 'Contact / tackle');
await click(page, '#sheet [data-close]');

await click(page, '#viewToggle'); await page.waitForTimeout(300);
const st = await page.locator('#statsTables').innerText();
const line = (label) => st.split('\n').find((l) => l.startsWith(label))?.replace(/\s+/g, ' ');
check('stats: lost free / sideline / error / tackle', line('Lost: free / sideline / error / contact')?.endsWith('1 / 1 / 0 / 1'), true);
check('stats view does not scroll', await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
await page.screenshot({ path: OUT + '/to-how-stats.png' });
// Map switcher (JJ 2026-12-18): our shots by default, then each tracked map.
check('map buttons', await page.locator('[data-stats-map]').allInnerTexts(), ['MSP shots', 'MSP KOs', 'ABK KOs']);
await click(page, '[data-stats-map="ko-them"]');
check('kickout map shows', [await page.locator('#statsKoPitch').isVisible(), await page.locator('#statsPitch').isVisible()], [true, false]);
check('stats view still fits', await page.evaluate(() => { const v = document.querySelector('#statsView'); return v.scrollHeight <= v.clientHeight + 1; }), true);
await click(page, '[data-stats-map="shots-us"]');
await click(page, '#viewToggle');

await click(page, '#openExport');
await click(page, '[data-pick-file="half"]'); await page.waitForSelector('[data-save-file]');
const [dh] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dh.saveAs(OUT + '/to-how-ht.pdf');
const ht = execSync(`pdftotext -layout ${OUT}/to-how-ht.pdf -`).toString().replace(/ +/g, ' ');
check('HT PDF: frees given away tile + how lost bars', /FREES GIVEN AWAY ON THE BALL/.test(ht) && /Sideline 1/.test(ht) && /Contact \/ tackle 1/.test(ht) && /Not recorded 1/.test(ht), true);
await click(page, '[data-pick-file="full"]'); await page.waitForSelector('[data-save-file]');
const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dl.saveAs(OUT + '/to-how-ft.pdf');
const txt = execSync(`pdftotext -layout ${OUT}/to-how-ft.pdf -`).toString().replace(/ +/g, ' ');
check('PDF: how lost panel', /HOW MSP LOST THE BALL/.test(txt) && /Sideline 1 0 1/.test(txt) && /Contact \/ tackle 1 0 1/.test(txt) && /Not recorded 1 0 1/.test(txt), true);
check('PDF: how won line', /Won: tackle \/ block 1, their error 1, free \/ sideline 0/.test(txt), true);
const errs = errors.filter((e) => !e.includes('Offline copy not installed'));
console.log(errs);
console.log(fails.length || errs.length ? `${fails.length} FAILED` : 'ALL OK');
await browser.close();
