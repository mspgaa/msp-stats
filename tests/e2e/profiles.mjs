// Home, Season, Players and a profile, on the 12 sample matches
// (analysis/sample-data). Expected numbers were counted from the CSV files
// separately. Usage: node tests/e2e/profiles.mjs [folder for screenshots]
import { readdirSync } from 'node:fs';
import { open, click } from './lib.mjs';

const shots = process.argv[2];
const { browser, page, errors } = await open();
let failed = 0;
const is = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const text = async (sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const on = (id) => page.waitForSelector(`#${id}:not([hidden])`);
const shot = async (name, fits = true) => {
  await page.clock.fastForward(1000);
  await page.waitForTimeout(350); // the page eases in
  const [h, w] = await page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]);
  is(`${name} fits`, [fits ? h <= 688 : true, w], [true, 1180]);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
};
const kpis = () => page.$$eval('#playerBody .kpi', (els) => Object.fromEntries(els.map((e) => [e.children[0].textContent, [e.children[1].textContent, e.children[2].textContent.trim()]])));
const row = (sel, name) => page.locator(`${sel} tr[data-profile]`, { hasText: name });

is('empty home', (await text('#homeMatches')).includes('No matches saved'), true);
await shot('home-empty');
const dir = 'analysis/sample-data/';
await page.setInputFiles('#importFiles', readdirSync(dir).map((f) => dir + f));
await page.waitForFunction(() => document.querySelector('#savedCount').textContent.startsWith('Imported 12'));
is('last match', await text('.last-match strong'), '1-20 (23) to 2-10 (16)');
is('record', (await text('#homeLast .so-far')), '12 played W 6 · D 0 · L 6');
is('five matches on Home', await page.locator('#homeMatches .match-row').count(), 5);
await shot('home');
await click(page, '#goMatches'); await on('matches');
is('all matches', await page.locator('#matchList .match-row').count(), 12);
await click(page, '#matchList .match-row'); await page.waitForSelector('#sheet[open]');
await click(page, '#sheet [data-close]'); await page.waitForTimeout(100);
is('closing a match stays on the list', await page.locator('#matches').isVisible(), true);
await click(page, '#matches [data-home]'); await on('home');

await click(page, '#goSeason'); await on('season');
is('top scorer', await text('#seasonBody tr[data-profile]'), 'Sean Brennan 2-33 39');
await shot('season');
await click(page, '#seasonBody tr[data-profile]'); await on('player');
const k = await kpis();
is('a game', k['A game'], ['3.3', 'last 3: 5.0']);
is('games', k.Games, ['12', '12 started']);
is('scored', k.Scored, ['2-33', '32 play, 7 frees']);
is('shots', k['Shots scored'], ['67%', '30/45, last 3 12/15']);
is('turnovers', [k['Turnovers won'][0], k['Turnovers won'][1], k['Turnovers lost'][0]], ['1', '0.2 a game*', '15']);
is('shot map: scores and misses', [await page.locator('#playerPitch .shot-score').count(), await page.locator('#playerPitch .shot-miss').count()], [30, 15]);
await click(page, '[data-player-map="play"]'); await page.waitForTimeout(100);
const play = await page.locator('#playerPitch :is(.shot-score, .shot-miss)').count();
await click(page, '[data-player-map="free"]'); await page.waitForTimeout(100);
is('play + frees = all shots', play + await page.locator('#playerPitch :is(.shot-score, .shot-miss)').count(), 45);
await click(page, '[data-player-map="all"]');

// Tags: not on this iPad's list yet, so add first, then MID + FOR.
await click(page, '[data-list-player]'); await page.waitForSelector('#playerTags [data-tag]');
await click(page, '#playerTags [data-tag="MID"]'); await click(page, '#playerTags [data-tag="FOR"]');
await shot('profile-forward');
await click(page, '#backToPlayers'); await on('season');
await click(page, '#goPlayers'); await on('players');
is('tag shown', await row('#playersBody', 'Sean Brennan').locator('.ptag').allInnerTexts(), ['MID', 'FOR']);
is('one row in All, untagged last', [await row('#playersBody', 'Sean Brennan').count(), await page.locator('#playersBody h3').allInnerTexts()], [1, ['Midfield', 'No tag yet']]);
await shot('players', false);
for (const g of ['MID', 'FOR']) { await click(page, `[data-player-group="${g}"]`); await page.waitForTimeout(100); is(`listed under ${g}`, await row('#playersBody', 'Sean Brennan').count(), 1); }
await click(page, '[data-player-group="DEF"]'); await page.waitForTimeout(100);
is('not under DEF', await page.locator('#playersBody tr[data-profile]').count(), 0);
await click(page, '[data-player-group="all"]'); await page.waitForTimeout(100);

// The keeper: kickouts instead of a shot map.
await row('#playersBody', 'Sean Murphy').click(); await on('player');
is('keeper kickouts', (await kpis())['Kickouts kept'], ['68%', '181/267, last 3 44/63']);
is('by length', await page.locator('.profile .stats-table').first().locator('td').allInnerTexts(), ['107/124', '86%', '59/104', '57%', '15/39', '38%']);
await shot('profile-keeper');
await click(page, '#backToPlayers'); await on('players');

// Competition carries over between Players and Season.
await click(page, '#players [data-seg-val="Championship"]'); await page.waitForTimeout(150);
await row('#playersBody', 'Sean Brennan').click(); await on('player');
is('championship only', (await kpis()).Games[0], '3');
await click(page, '#goSeason'); await on('season');
is('season follows', await text('#seasonBody .season-main tr th:nth-child(2)'), 'All 3');
await click(page, '#season [data-seg-val=""]');

// Tags in the team list sheet, kept after a reload.
await click(page, '#goHome'); await on('home');
await click(page, '#goSquad'); await page.waitForSelector('#sheet[open]');
await click(page, '.sq-row [data-tag="GK"]');
await page.waitForTimeout(100);
if (shots) await page.screenshot({ path: `${shots}/team-list.png` });
await click(page, '#sheet [data-close]:last-child');
await page.reload(); await on('home');
await click(page, '#goPlayers'); await on('players');
is('tags kept after reload', await page.locator('#playersBody h3').allInnerTexts(), ['Goalkeepers', 'Midfield', 'No tag yet']);

is('no errors', errors.filter((e) => !e.includes('Offline copy not installed')), []); // service workers are blocked in tests
console.log(failed ? 'FAILED' : 'ALL OK');
await browser.close();
process.exitCode = failed ? 1 : 0;
