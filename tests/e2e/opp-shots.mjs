// Scenario C (2026-12-13): logging the opposition's shots with a spot, no player.
// Checks score, stats screen, edit/move, missing-spot check, CSV and the 6-page PDF.
import { OUT, open, setupMatch, click, tapPitch, MIN, liveMeta } from './lib.mjs';
import { execSync } from 'node:child_process';
const { browser, page, errors } = await open({ layout: 'tabs' }); // the fallback version; Next up is in next-up.mjs and full-match.mjs
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
await setupMatch(page, { oppShots: true });
const tabs = await page.locator('#tabs button').allInnerTexts();
check('their shot tab sits beside Attack', tabs[1].endsWith('shot'), true);
await click(page, '#clockToggle');
let el = 0; const at = async (m) => { await page.clock.fastForward(m * MIN - el); el = m * MIN; };
// Tapping their score switches to the shot tab (no + Score sheet).
await click(page, '#oppScoreBtn');
check('score card opens the shot tab', await page.locator('[data-mode="oppshot"].on').count(), 1);
check('no sheet', await page.locator('#sheet[open]').count(), 0);
// Their shots are near OUR goal: y small (metres from our goal line).
await at(1); await tapPitch(page, 42, 14); await click(page, '[data-oppshot="point"]');
await at(2); await tapPitch(page, 15, 30); await click(page, '[data-oppshot="wide"]');
await at(3); await tapPitch(page, 45, 9); await click(page, '[data-oppshot="goal"]');
await at(4); await page.locator('#fromFree').check(); await tapPitch(page, 42, 43); await click(page, '[data-oppshot="two_point"]');
await at(5); await click(page, '[data-oppshot="wide"]'); // no spot
check('no player sheet after their shot', await page.locator('#sheet[open]').count(), 0);
check('their score', await page.locator('#scoreThem').textContent(), '1-03 (6)');
check('markers on the live pitch', await page.locator('#pitch .shot-score, #pitch .shot-miss').count(), 4);
check('last event box', (await page.locator('.strip .last b').innerText()).includes('Wide'), true);
await page.screenshot({ path: OUT + '/opp-live.png' });
// Edit: turn the last wide into dropped short, then give it a spot.
await click(page, '.strip [data-recent]');
await click(page, '[data-set-opp-shot="short"]');
await click(page, '[data-move]');
await tapPitch(page, 60, 35);
const { log } = await liveMeta(page);
const last = log.filter((e) => !e.deleted).at(-1);
check('edited + moved', [last.type, last.outcome, last.x != null, last.team], ['opp_shot', 'short', true, 'theirs']);
// A spotless one for the half-time check
await at(6); await click(page, '[data-mode="oppshot"]'); await click(page, '[data-oppshot="blocked"]');
// Our attack still works and is not mixed up
await click(page, '[data-mode="attack"]');
await at(7); await click(page, '[data-field-player="14"]'); await tapPitch(page, 40, 120); await click(page, '[data-attack="point"]');
check('our score', await page.locator('#scoreUs').textContent(), '0-01 (1)');
check('our map shows only our shot', await page.locator('#pitch .shot-score, #pitch .shot-miss').count(), 1);
await at(36); await click(page, '#nextHalf');
check('half sheet asks for the missing spot', (await page.locator('#sheet .ev-row').allInnerTexts()).some((t) => t.includes('blocked') && t.includes('missing spot')), true);
await click(page, '#sheet [data-close]');
// Stats screen
await click(page, '#viewToggle'); await page.waitForTimeout(300);
const st = await page.locator('#statsTables').innerText();
check('stats: their shooting table', /shooting/i.test(st) && st.includes('3/6'), true);
await click(page, '[data-stats-map="shots-them"]'); await page.waitForTimeout(200);
check('stats map: their 5 spotted shots', await page.locator('#statsPitch .shot-score, #statsPitch .shot-miss').count(), 5);
const scroll = await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight);
check('stats view does not scroll', scroll, true);
await page.screenshot({ path: OUT + '/opp-stats.png' });
await click(page, '#viewToggle');
// Export: Back button + PDF + data
await click(page, '#openExport');
check('export has a Back button', await page.locator('#sheet .sheet-head [data-close]').innerText(), '‹ Back to match');
// Half time = one page (JJ 2026-12-18): both shot maps + their frees.
await click(page, '[data-pick-file="half"]'); await page.waitForSelector('[data-save-file]');
const [dh] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dh.saveAs(OUT + '/opp-ht.pdf');
const ht = execSync(`pdftotext -layout ${OUT}/opp-ht.pdf -`).toString().replace(/ +/g, ' ');
check('HT PDF is one page', execSync(`pdfinfo ${OUT}/opp-ht.pdf`).toString().match(/Pages:\s+(\d+)/)[1], '1');
check('HT PDF both shot maps', /MSP SHOTS/.test(ht) && /SHOTS \(AT OUR GOAL\)/.test(ht) && /KICKOUTS: WHO WON THEM/.test(ht) && /HOW MSP LOST THE BALL/.test(ht), true);
await click(page, '[data-pick-file="full"]'); await page.waitForSelector('[data-save-file]');
const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dl.saveAs(OUT + '/opp-ft.pdf');
const txt = execSync(`pdftotext -layout ${OUT}/opp-ft.pdf -`).toString().replace(/ +/g, ' ');
check('PDF has 6 pages', /Page 1 of 6/.test(txt) && /Page 6 of 6/.test(txt), true);
check('PDF their shooting page', /Page 4 of 6: .+ shooting/.test(txt) && /Shots scored/.test(txt) && /SHOT MAP \(AT OUR GOAL\)/.test(txt) && /3\/6/.test(txt), true);
check('PDF half-by-half row', / shots scored 3\/6 \(50%\)/.test(txt), true);
await click(page, '[data-pick-file="zip"]'); await page.waitForSelector('[data-save-file]');
const [dz] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dz.saveAs(OUT + '/opp.zip');
execSync(`rm -rf ${OUT}/oppzip && mkdir ${OUT}/oppzip && cd ${OUT}/oppzip && unzip -q ${OUT}/opp.zip`);
const csv = execSync(`cat ${OUT}/oppzip/*_events.csv`).toString().trim().split('\n');
const head = csv[0].split(',');
const rows = csv.slice(1).map((l) => l.split(','));
const opp = rows.filter((r) => r[head.indexOf('event_type')] === 'opp_shot' && r[head.indexOf('deleted')] === '0');
check('CSV opp_shot rows', opp.length, 6);
check('CSV version 8', rows[0][head.indexOf('data_format_version')], '8');
check('CSV free flagged', opp.filter((r) => r[head.indexOf('from_free')] === '1').length, 1);
await click(page, '#sheet .sheet-head [data-close]');
check('Back closes export', await page.locator('#sheet[open]').count(), 0);
const errs = errors.filter((e) => !e.includes('Offline copy not installed')); // service workers are blocked in tests
console.log(errs);
console.log(fails.length || errs.length ? `${fails.length} FAILED` : 'ALL OK');
await browser.close();
