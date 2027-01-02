// A full match (2 halves + extra time) driven through the real UI, then every
// number checked against hand counts worked out in the comments.
import { OUT, open, setupMatch, click, tapPitch, MIN, lineup, liveMeta } from './lib.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const { browser, page, errors } = await open();
const fails = [];
const check = (what, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`);
  if (!ok) fails.push(what);
};
const shot = async (dir) => page.screenshot({ path: `${OUT}/sim-${dir}.png` });

await setupMatch(page, { opp: null });
const team = await lineup(page);
const idOf = (n) => team.find((p) => p.number === n).playerId;

let elapsed = 0;
const at = async (min) => { const ms = min * MIN; if (ms > elapsed) await page.clock.fastForward(ms - elapsed); elapsed = ms; };
const closeSheetIfOpen = async () => { if (await page.locator('#sheet[open]').count()) await click(page, '#sheet [data-close]'); };

// Next up may have opened a kickout tab: a logger taps back to Attack for anything else.
const attackTab = () => click(page, '[data-mode="attack"]');
async function shotEv(player, outcome, x, y, { free = false, scorer = null, cancel = false } = {}) {
  await attackTab();
  if (player != null) await click(page, `[data-field-player="${player}"]`);
  if (x != null) await tapPitch(page, x, y);
  if (free) await page.locator('#fromFree').check();
  await click(page, `[data-attack="${outcome}"]`);
  if (player == null) {
    await page.waitForSelector('#sheet[open]');
    if (cancel) await click(page, '[data-scorer-cancel]');
    else if (scorer != null) await click(page, `[data-scorer="${scorer}"]`);
    else await click(page, '[data-scorer-skip]');
  }
}
async function toEv(kind, player) { await attackTab(); await click(page, `[data-field-player="${player}"]`); await click(page, `[data-to="${kind}"]`); }
async function opp(kind, delta = 1) {
  await click(page, '#oppScoreBtn');
  await click(page, `#sheet [data-opp="${kind}"][data-delta="${delta}"]`);
  await closeSheetIfOpen();
}
async function ko(team, we, contest, x, y) {
  await click(page, `[data-mode="${team}"]`);
  if (x != null) await tapPitch(page, x, y);
  await click(page, `[data-ko="${we ? 1 : 0}-${contest}"]`);
  await click(page, '[data-mode="attack"]');
}
async function card(teamName, colour, player) {
  await attackTab();
  await click(page, '[data-card-start]');
  if (teamName === 'theirs') await click(page, '[data-card-team="theirs"]');
  await click(page, `[data-card-colour="${colour}"]`);
  if (player != null) await click(page, `[data-card-player="${player}"]`);
  await click(page, '[data-card-log]');
}
async function sub(on, off, blood = false) {
  await attackTab();
  await click(page, '[data-sub-start]');
  await click(page, `[data-sub-on="${idOf(on)}"]`);
  if (blood) await page.locator('#bloodSub').check();
  await click(page, `[data-field-player="${off}"]`);
}
async function saveFile(kind) {
  await click(page, `[data-pick-file="${kind}"]`);
  await page.waitForSelector('[data-save-file]');
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
  const path = `${OUT}/sim-${kind}-${dl.suggestedFilename()}`;
  await dl.saveAs(path);
  return path;
}

// ---------- 1st half ----------
await click(page, '#clockToggle');
await at(1); await ko('ours', true, 'clean', 40, 35);
await at(2); await shotEv(14, 'point', 40, 120);
await at(3); await shotEv(11, 'turnover');
await at(4); await toEv('won', 6);
await at(5); await opp('point');
await at(6); await ko('theirs', true, 'break', 20, 80);
await at(7); await shotEv(null, 'wide', 60, 105, { scorer: 12 });
await at(8); await shotEv(14, 'point', 42, 118, { free: true });
await at(9); await shotEv(15, 'goal', 45, 130);
await at(10); await shotEv(12, 'two_point', 70, 100);
await at(11); await card('ours', 'black', 11);
await at(11.5); check('sin-bin pill counts down', (await page.locator('#sinbin').textContent()).replace(/\s+/g, ' ').trim(), '14 v 15#11 Hutton 9:30');
await at(12); await shotEv(9, 'point', 50, 120); await click(page, '#stripUndo');
await at(13); await opp('goal');
await at(14); await shotEv(10, 'blocked', 50, 112);
await at(15); await shotEv(14, 'short', 30, 95);
await at(16); await shotEv(null, 'point', 40, 120, { cancel: true });
await at(17); await ko('ours', false, 'out', 0, 90);
await at(18); await sub(16, 3);
await at(20); await ko('theirs', false, 'clean', 40, 100);
await at(21.5); check('sin bin over at 21:00', (await page.locator('#sinbin').textContent()).trim(), '');
await at(22); await shotEv(16, 'point', 30, 115);
await at(23); await opp('point', -1);
await at(24); await opp('point');
await at(25); await shotEv(9, 'wide', 50, 110);
await click(page, '#strip .tap'); await click(page, '#sheet [data-set-outcome="point"]'); await click(page, '#sheet [data-close]');
await at(27); await toEv('lost', 5);
await at(30); await card('theirs', 'yellow', 7);
await at(31);
// Reload mid-half: everything and the clock must come back.
// A reload mid-match goes straight back to the live screen (auto-resume).
await page.reload(); await page.waitForSelector('#live:not([hidden])');
check('auto-resume banner', (await page.locator('#liveMsg').textContent()).startsWith('Match reopened'), true);
check('clock after reload', await page.locator('#clockTime').textContent(), '4:00');
check('score after reload', await page.locator('#scoreUs').textContent(), '1-06 (9)');
await at(33); await shotEv(14, 'point', 40, 125);
await at(36);
check('added time shows', await page.locator('#clockTime').textContent(), '-1:00');
await shot('h1-live');
check('no clipped buttons on the live screen', await page.evaluate(() => [...document.querySelectorAll('#live button')].filter((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim())), []);
check('live screen does not scroll', await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth), true);
await click(page, '#nextHalf');
await page.waitForSelector('#sheet[open]');
await shot('h1-halfsheet');
const htPdf = await saveFile('half');
await click(page, '[data-confirm-half]');

// ---------- 2nd half (ends flipped) ----------
elapsed = 0;
check('2nd half clock', await page.locator('#clockTime').textContent(), '35:00');
check('direction flipped', await page.locator('#dirLabel').textContent(), '← MSP attack');
await click(page, '#clockToggle');
await at(1);
{ // a shot near THEIR goal must now be on the LEFT of the screen
  const box = await page.locator('#pitch svg').boundingBox();
  const sx = await page.evaluate(() => { const m = document.querySelector('#pitch svg g').getScreenCTM(); return m.a * 40 + m.c * 128 + m.e; });
  check('2nd-half attack goes left on screen', sx < box.x + box.width / 2, true);
}
await shotEv(14, 'goal', 40, 128);
await at(3); await card('theirs', 'red', null);
await at(5); await sub(17, 6, true);
await at(8); await sub(6, 17);
await at(10); await shotEv(11, 'point', 35, 118);
await at(12); await shotEv(10, 'point', 50, 121);
await click(page, '#openEvents');
await click(page, '#sheet .ev-row >> nth=0'); // newest first
await click(page, '#sheet [data-delete]'); // back to the list
await click(page, '#sheet [data-close]');
await at(15); await ko('theirs', true, 'break', 50, 75);
await at(20); await ko('ours', true, 'break', 45, 75);
await at(25); await opp('two_point');
await at(30); await shotEv(15, 'two_point', 10, 105);
await at(35);
await shot('h2-live');
await click(page, '#nextHalf');
await click(page, '[data-confirm-half]');

// ---------- extra time ----------
elapsed = 0;
check('ET clock', await page.locator('#clockTime').textContent(), '10:00');
await click(page, '#clockToggle');
await at(2); await shotEv(14, 'point', 40, 122);
await at(10.5);
await click(page, '#nextHalf'); await click(page, '[data-confirm-half]');
elapsed = 0;
await click(page, '#clockToggle');
await at(5); await opp('point');
await at(10);
check('ET 2nd: no "go to" button beyond the last half', await page.locator('#nextHalf').count() && (await (async () => { await click(page, '#nextHalf'); const n = await page.locator('[data-confirm-half]').count(); await click(page, '#sheet [data-close]'); return n; })()), 0);
await click(page, '#viewToggle');
await page.waitForTimeout(400);
await shot('stats-view');
const statsText = await page.locator('#statsView').innerText();
writeFileSync(OUT + '/sim-statsview.txt', statsText);
const scroll = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight, document.querySelector('#statsView').scrollHeight, document.querySelector('#statsView').clientHeight]);
check('stats view does not scroll', scroll[0] <= scroll[1] && scroll[2] <= scroll[3] + 1, true);
await click(page, '#viewToggle');
await click(page, '#openExport');
const zipPath = await saveFile('zip');
const ftPdf = await saveFile('full');
await click(page, '#sheet [data-close]');
await click(page, '#nextHalf'); await click(page, '[data-end-match]');
await page.waitForSelector('#home:not([hidden])');

// ---------- hand counts ----------
check('scoreboard us', await page.locator('.mr-score').first().innerText(), '2-11 (17)\n1-04 (7)');
const { meta, log } = await liveMeta(page);
writeFileSync(OUT + '/sim-match.json', JSON.stringify({ meta, log }, null, 1));
check('played half lengths (min)', Object.values(meta.clock.played).map((v) => Math.round(v / MIN * 10) / 10), [36, 35, 10.5, 10]);
check('status', meta.status, 'finished');

execSync(`cd ${OUT} && rm -rf simzip && mkdir simzip && cd simzip && unzip -q ${zipPath}`);
const csvFile = execSync(`ls ${OUT}/simzip/*.csv`).toString().trim();
writeFileSync(OUT + '/sim-ft.txt', execSync(`pdftotext -layout ${ftPdf} -`).toString());
writeFileSync(OUT + '/sim-ht.txt', execSync(`pdftotext -layout ${htPdf} -`).toString());
{
  const rows = readFileSync(csvFile, 'utf8').trim().split('\n').map((l) => l.split(','));
  const h = rows[0]; const col = (r, k) => r[h.indexOf(k)];
  const ev = rows.slice(1);
  check('opp scores stored as theirs', [...new Set(ev.filter((r) => col(r, 'event_type') === 'opp_score').map((r) => col(r, 'team')))], ['theirs']);
  check('every kickout has a spot (nudge never eats a tap)', ev.filter((r) => col(r, 'event_type') === 'kickout' && col(r, 'x') === '').length, 0);
  check('deleted rows kept', ev.filter((r) => col(r, 'deleted') === '1').length, 4); // one is their point, taken off
}
await page.screenshot({ path: OUT + '/sim-home.png' });
await click(page, '[data-past]'); await page.waitForTimeout(300); await page.screenshot({ path: OUT + '/sim-past.png' });
await click(page, '#sheet [data-close]');
await click(page, '#goSeason'); await page.waitForTimeout(300); await page.screenshot({ path: OUT + '/sim-season.png' });
console.log('csv', csvFile, 'errors', errors.filter((e) => !e.includes('Offline copy')));
console.log(fails.length ? `${fails.length} FAILED: ${fails.join('; ')}` : 'ALL OK');
await browser.close();
