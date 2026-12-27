// Home, Season's four pages, sorting Players, fixing a past match, the team
// list and setup checks, on the 12 sample matches. Expected numbers were
// counted from the CSV files separately. Usage: node tests/e2e/menus.mjs
import { readdirSync } from 'node:fs';
import { open, click, OUT } from './lib.mjs';

const { browser, page, errors } = await open({ start: Date.parse('2027-08-10T19:00:00Z') });
let failed = 0;
const is = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const text = async (sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const on = (id) => page.waitForSelector(`#${id}:not([hidden])`);
const settle = async () => { await page.clock.fastForward(1000); await page.waitForTimeout(250); await page.clock.fastForward(500); await page.waitForTimeout(200); };
const fits = async (name) => {
  await settle();
  for (const h of [688, 796]) {
    await page.setViewportSize({ width: 1180, height: h });
    await page.waitForTimeout(80);
    is(`${name} fits ${h}`, await page.evaluate(() => [document.documentElement.scrollHeight <= innerHeight, document.documentElement.scrollWidth <= innerWidth]), [true, true]);
    await page.screenshot({ path: `${OUT}/menus-${name}-${h}.png` });
  }
  await page.setViewportSize({ width: 1180, height: 688 });
};
const db = (fn, arg) => page.evaluate(`(async (arg) => { const db = await import('/src/db.js'); return (${fn})(db, arg); })(${JSON.stringify(arg)})`);
const meta = (id) => db('async (db, id) => (await db.loadMatches()).find((m) => m.id === id)', id);
const cells = (sel) => page.$$eval(sel, (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
const rowOf = async (label) => (await page.locator('#seasonBody .season-main tr', { hasText: label }).first().innerText()).replace(/\s+/g, ' ').trim();

// ---- first use ----
is('first step', (await text('#homeLast')).includes('First put your own players in Team list'), true);
is('no trend yet', await page.locator('#homeTrend table').count(), 0);
await fits('home-empty');

// ---- team list ----
await click(page, '#goSquad'); await page.waitForSelector('#sheet[open]');
is('called Team list', await text('#sheet h2'), 'Team list (23)');
await page.locator('#sqPaste').fill('30, Half Typed');
await click(page, '[data-sq-del]');
is('remove asks first', [await text('#sheet h2'), await text('[data-sq-del]')], ['Team list (23)', 'Tap again']);
is('typed text kept', await page.locator('#sqPaste').inputValue(), '30, Half Typed');
await click(page, '[data-sq-del]');
is('second tap removes', await text('#sheet h2'), 'Team list (22)');
const nameBox = page.locator('.sq-row [data-field="name"]').first();
const was = await nameBox.inputValue();
await nameBox.fill('  '); await nameBox.blur();
is('blank name refused', [await nameBox.inputValue(), (await text('#sqMsg')).includes("can't be blank")], [was, true]);
const numBox = page.locator('.sq-row [data-field="number"]').first();
await numBox.fill('140'); await numBox.blur();
is('number out of range refused', [await numBox.inputValue(), await text('#sqMsg')], ['2', 'Numbers go from 1 to 99.']);
await page.setInputFiles('#sqFile', { name: 'team.csv', mimeType: 'text/csv', buffer: Buffer.from('Number,Name\n31,Se\u00e1n Test\n32,"Kelly, Tom"\n', 'latin1') });
await page.waitForSelector('[data-sq-add-yes]');
is('asks before adding', [await text('.sq-ask b'), await text('#sheet h2')], ['Add 2 players?', 'Team list (22)']);
await click(page, '[data-sq-add-yes]');
is('added, accents kept', [await text('#sheet h2'), (await page.$$eval('.sq-row [data-field="name"]', (e) => e.map((x) => x.value))).slice(-2)], ['Team list (24)', ['Seán Test', 'Tom Kelly']]);
await fits('team-list');
await click(page, '#sheet .sheet-head [data-close]'); await settle();

// ---- Home and Season ----
const dir = 'analysis/sample-data/';
await page.setInputFiles('#importFiles', readdirSync(dir).filter((f) => f.endsWith('.zip')).map((f) => dir + f));
await page.waitForFunction(() => document.querySelector('#savedCount').textContent.startsWith('Imported 12'));
is('home trend', await cells('#homeTrend td'), ['71% 45/63', '82% 14/17', '20% 20/100', '90% 26/29', '57% 13/23', '45% 5/11', '45% 19/42',
  '50% 97/194', '73% 30/41', '22% 67/302', '85% 81/95', '57% 46/81', '36% 10/28', '48% 65/136']);
is('one year: no picker', await page.locator('[data-year]').count(), 0);
is('all backed up', [await page.locator('#notBacked').isVisible(), await page.locator('.nb').count()], [false, 0]);
is('Show all is big enough', (await page.locator('#goMatches').boundingBox()).height >= 44, true);
await fits('home');

await click(page, '#goSeason'); await on('season');
is('season, last 3, earlier', [await rowOf('Attacks scored'), await rowOf('Their kickouts won'), await rowOf('Scored a game')],
  ['Attacks scored 46% 186/402 59% 59/100 42% 127/302', 'Their kickouts won 26% 64/244 27% 19/70 26% 45/174', 'Scored a game 20.0 26.0 18.0']);
is('left out note', (await text('#seasonBody .amber')).includes('their kickouts, 1 half left out'), true);
await fits('season');
await click(page, '[data-season-view="shooting"]'); await page.waitForSelector('#seasonPitch svg');
is('shot map', [await page.locator('#seasonPitch .shot-score').count(), await page.locator('#seasonPitch .shot-miss').count()], [186, 129]);
is('shot zones', (await cells('#seasonBody .zones td')).filter((_, i) => [3, 7, 11].includes(i)), ['64% 168/262', '34% 18/53', '59% 186/315']);
await fits('season-shooting');
await click(page, '[data-season-shots="free"]'); await page.waitForTimeout(150);
is('frees only', (await cells('#seasonBody .zones td'))[11], '76% 44/58');
await click(page, '[data-season-view="kickouts"]'); await page.waitForSelector('.by-match');
is('kickouts page has every number', (await page.locator('#seasonBody').innerText()).includes('undefined'), false);
// The CSV's own zone column says 13/116 and 23/76 for theirs: one kickout sits on
// the 45 once its spot is rounded for the file, and the app reads the rounded spot.
is('kickouts by length', (await cells('#seasonBody .zones td')).filter((_, i) => i % 4 === 3), ['86% 107/124', '57% 59/104', '38% 15/39', '68% 181/267', '11% 13/115', '30% 23/77', '54% 28/52', '26% 64/244']);
is('match by match', (await cells('.by-match td')).at(9), '72% 13/18');
await fits('season-kickouts');
await click(page, '[data-season-view="turnovers"]'); await page.waitForTimeout(150);
is('turnovers', (await text('#seasonBody .line')).startsWith('From 6 of 12 matches (the others did not track turnovers). Won 72, lost 92'), true);
is('how lost', (await cells('#seasonBody .two > div:first-child td')).slice(0, 4), ['29 39%', '24 32%', '17 23%', '5 7%']);
is('players', await text('#seasonBody tr[data-profile]'), 'Eoin Ryan 11 9');
await fits('season-turnovers');
await click(page, '[data-season-view="overview"]');

// ---- Players ----
await click(page, '#goPlayers'); await on('players');
const names = async (n) => (await cells('#playersBody tr[data-profile] th')).slice(0, n);
await click(page, '[data-sort="score"]'); await page.waitForTimeout(150);
is('sorted by score', await names(2), ['Sean Brennan', 'Conor Quinn']);
await click(page, '[data-min-shots="10"]'); await page.waitForTimeout(150);
await click(page, '[data-sort="shots"]'); await page.waitForTimeout(150);
is('best shooter of 10 or more', [await names(1), await page.locator('#playersBody tr[data-profile]').count()], [['Shane Daly'], 9]);
await page.waitForTimeout(50);
await click(page, '[data-sort="shots"]'); await page.waitForTimeout(150);
is('tapped again: the other way', await names(1), ['Ronan Lynch']);
await fits('players-sorted');
await click(page, '[data-min-shots="0"]'); await click(page, '[data-player-group="all"]');

// ---- fix a finished match ----
const id = 'sample-12';
await click(page, '#goHome'); await on('home');
await click(page, '#homeMatches [data-past]'); await page.waitForSelector('[data-fix-events]');
await fits('past');
const score = () => text('.past-line td');
is('score before', await score(), '1-20 (23)');
await click(page, '[data-fix-events]');
await page.locator('.ev-row', { hasText: 'Point' }).first().click();
await click(page, '[data-set-outcome="wide"]');
is('still finished', [(await meta(id)).status, (await meta(id)).changedAt > (await meta(id)).exportedAt], ['finished', true]);
await click(page, '[data-move]');
await page.waitForSelector('#spotPitch svg');
await fits('past-spot');
const box = await page.locator('#spotPitch svg').boundingBox();
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5);
await page.waitForSelector('#sheet [data-delete]');
await click(page, '#sheet .row.end [data-close]'); // back to the list
is('back on the events list', (await text('#sheet h2')).startsWith('v Lisheen: events'), true);
await click(page, '#sheet [data-close]');
is('one point fewer, map spot moved, live screen never opened', [await score(), await page.locator('#live').isVisible(), await db('async (db, id) => (await db.loadEvents(id)).filter((e) => e.editedAt && Math.abs(e.y - 114) < 3 && Math.abs(e.x - 42.5) < 2).length', id)], ['1-19 (22)', false, 1]);
is('needs a new backup', (await text('#sheet h3')).toLowerCase().includes('not backed up'), true);
// Escape in the middle of fixing leaves nothing live behind.
await click(page, '[data-fix-events]'); await page.keyboard.press('Escape'); await settle();
is('nothing in progress', [await page.locator('#resumeBar').isVisible(), (await db('async (db) => (await db.loadMatches()).filter((m) => m.status === "live").length'))], [false, 0]);
is('home says so', [await text('#notBacked'), await text('#homeMatches .nb')], ['1 match not backed up', 'not backed up']);

// ---- match details ----
await click(page, '#homeMatches [data-past]'); await click(page, '[data-edit-details]');
await page.locator('#detOpp').fill(' '); await click(page, '[data-save-details]');
is('blank opposition refused', await text('#detMsg'), "Opposition can't be blank.");
await page.locator('#detOpp').fill('New Name'); await page.locator('#detDate').fill('2026-08-07'); await click(page, '[data-det-comp="Challenge"]');
await click(page, '[data-save-details]');
is('details saved', await meta(id).then((m) => [m.opposition, m.date, m.competition, m.status]), ['New Name', '2026-08-07', 'Challenge', 'finished']);
await click(page, '#sheet [data-close]'); await settle();
is('two years: picker, newest first', await page.locator('#homeLast [data-year]').allInnerTexts(), ['2027', '2026']);
is('season so far is this year', (await text('#homeLast .so-far')).startsWith('11 played'), true);
await fits('home-two-years');
await click(page, '#homeLast [data-year="2026"]'); await page.waitForTimeout(200);
await click(page, '#goSeason'); await on('season');
is('year follows to Season', await text('#seasonBody .season-main tr th:nth-child(2)'), 'All 1');
await fits('season-two-years');
await click(page, '#season [data-year="2027"]');

// ---- reopen ----
await click(page, '#goMatches').catch(() => {});
await click(page, '#goHome'); await on('home');
await page.locator('#homeMatches [data-past]', { hasText: 'Carrigmore' }).first().click();
await click(page, '[data-reopen]');
is('one tap does not reopen', (await meta('sample-11')).status, 'finished');
await click(page, '[data-reopen]'); await on('live');
is('reopened with the clock stopped', await meta('sample-11').then((m) => [m.status, m.clock.runningSince, m.clock.half, m.clock.bankedMs > 0]), ['live', null, 2, true]);
is('clock shows stopped', await text('#clockToggle'), 'Start');
await click(page, '#openExport'); await click(page, '[data-to-menu]'); await on('home'); await settle();
await page.locator('#homeMatches [data-past]').first().click();
is('no second reopen while one is live', await page.locator('[data-reopen]').isDisabled(), true);
await click(page, '#sheet [data-close]'); await settle();

// ---- setup ----
await click(page, '#goNew'); await on('setup');
await db(`async (db) => { const f = ['Sean', 'Seamus', 'Conor', 'Liam', 'Tom', 'Eoin', 'Jack', 'Mark']; const l = ['Murphy', 'Ryan', 'Byrne', 'Kelly', 'Walsh', 'Daly'];
  await db.saveSquad(Array.from({ length: 48 }, (_, i) => ({ id: 'q' + i, name: f[i % 8] + ' ' + l[Math.floor(i / 8)], number: i + 1, position: '' }))); }`);
await page.reload(); await page.waitForSelector('#home:not([hidden]), #live:not([hidden])');
if (await page.locator('#live').isVisible()) { await click(page, '#openExport'); await click(page, '[data-to-menu]'); await on('home'); }
await click(page, '#goNew'); await on('setup');
is('same surname and initial told apart', (await cells('.tp-bank .pchip')).slice(0, 2), ['Murphy Sean', 'Murphy Seam.']);
const list = page.locator('.tp-bank .tp-list');
const lb = await list.boundingBox();
const swipe = async (toY) => {
  const chip = await page.locator('.tp-bank .pchip').nth(16).boundingBox();
  await page.mouse.move(chip.x + 10, chip.y + 10); await page.mouse.down();
  await page.mouse.move(chip.x + 10, (chip.y + toY) / 2); await page.mouse.move(chip.x + 10, toY); await page.mouse.up();
};
await swipe(lb.y + 8);
is('a swipe on the team list scrolls it, nobody moves', [await list.evaluate((e) => e.scrollTop > 20), await page.locator('.tp-slot .pchip').count()], [true, 0]);
await list.evaluate((e) => { e.scrollTop = 0; });
const slot = await page.locator('[data-slot="13"]').boundingBox();
const first = await page.locator('.tp-bank .pchip').first().boundingBox();
await page.mouse.move(first.x + 10, first.y + 10); await page.mouse.down();
for (const y of [first.y - 10, first.y - 60, slot.y + 20]) await page.mouse.move(slot.x + 30, y);
await page.mouse.up();
is('dragging up onto the pitch still places', await text('[data-slot="13"] .pchip'), 'Murphy Sean');
for (let n = 1; n <= 12; n += 1) { await click(page, '.tp-bank .pchip'); await click(page, `[data-slot="${n}"]`); }
for (let i = 0; i < 8; i += 1) { await click(page, '.tp-bank .pchip'); await click(page, '.tp-subs h4'); }
is('team list still in view, chips 40px', await list.evaluate((e) => [e.clientHeight >= 80, e.querySelector('.pchip').offsetHeight >= 40]), [true, true]);
const num = page.locator('.tp-sub .num');
await num.nth(1).fill('16'); await num.nth(1).blur();
await click(page, '.tp-bank .pchip'); await click(page, '.tp-bank .pchip'); // picks and unpicks: the team redraws
is('typed number kept, clash shown', [await num.nth(1).inputValue(), await page.locator('.num.clash').count(), await text('#teamCount')], ['16', 2, 'Two players have number 16. Change one.']);
await fits('setup-clash');
await num.nth(1).fill('14'); await num.nth(1).blur();
is('a sub may wear 14', await page.locator('.num.clash').count(), 0);
await click(page, '#fOpp'); await click(page, '#fOpp + .combo-list [data-pick]'); await page.waitForSelector('#fOpp + .combo-list', { state: 'hidden' });
await click(page, '#setupSubmit');
is('part-filled team asks once', [await page.locator('#live').isVisible(), await text('#banner')], [false, 'Only 13 of 15 placed. Tap Start match again to go on.']);
is('message is clear of the title', await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#setupTitle')); return r.getBoundingClientRect().right < document.querySelector('#banner').getBoundingClientRect().left; }), true);
await click(page, '#setupSubmit'); await on('live');
is('live buttons use the same names', [await text('[data-field-player="13"] .nm'), await text('[data-field-player="1"] .nm')], ['Murphy Sean', 'Murphy Seam.']);

is('no errors', errors.filter((e) => !e.includes('Offline copy not installed')), []);
console.log(failed ? 'FAILED' : 'ALL OK');
await browser.close();
process.exitCode = failed ? 1 : 0;
