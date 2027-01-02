// "Next up" match screen: the tab follows the play, undo goes back, and it can
// be switched on and off in the middle of a match.
import { OUT, open, setupMatch, click, tapPitch, MIN, liveMeta } from './lib.mjs';
const { browser, page, errors } = await open();
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
const tab = () => page.locator('#tabs .on').getAttribute('data-mode');
const tick = () => page.clock.fastForward(20000);
check('the default', await page.locator('#navLayout').innerText(), 'Next up');
await click(page, '[data-open-layout]'); check('two versions to pick from', await page.locator('#sheet [data-layout]').count(), 2);
await page.screenshot({ path: OUT + '/next-pick.png' });
await click(page, '#sheet [data-close]'); await page.clock.runFor(500);
await setupMatch(page, { oppShots: true });
await click(page, '#clockToggle'); await tick();

await tapPitch(page, 40, 120); await click(page, '[data-field-player]'); await click(page, '[data-attack="point"]');
check('our point: their kickout', await tab(), 'theirs');
const opp = await page.locator('#strip .lab.them').textContent(); // first team on the pick-list
check('hint names it', (await page.locator('#panelBody .hint').innerText()).replace(/\s+/g, ' '), `${opp} kickout: tap where it landed`);
await page.screenshot({ path: OUT + '/next-ko.png' });
await tapPitch(page, 40, 90); await click(page, '[data-ko="1-clean"]');
check('after the kickout: Attack', await tab(), 'attack');
await tick();
await tapPitch(page, 40, 120); await click(page, '[data-field-player]'); await click(page, '[data-attack="short"]');
check('dropped short: stays', await tab(), 'attack');
await tick();
await click(page, '[data-mode="oppshot"]'); await tapPitch(page, 40, 20); await click(page, '[data-oppshot="wide"]');
check('their wide: our kickout', await tab(), 'ours');
await click(page, '#stripUndo');
check('undo: back to their shot', await tab(), 'oppshot');
await tick();
await click(page, '[data-attack], [data-mode="attack"]'); await tapPitch(page, 40, 120); await click(page, '[data-attack="wide"]');
check('no player: asks, with the kickout tab behind it', [await tab(), await page.locator('#sheet[open]').count()], ['theirs', 1]);
await tick(); await click(page, '#sheet [data-set-scorer], #sheet .chip');
const log = (await liveMeta(page)).log.filter((e) => !e.deleted).sort((a, b) => a.seq - b.seq);
check('kickout is theirs, won by us', [log[1].type, log[1].team, log[1].outcome], ['kickout', 'theirs', 'lost_clean']);

// Their "Dropped short" sits where a player button is on Attack: a double tap must not pick that player.
await tick(); await click(page, '[data-mode="oppshot"]'); await tapPitch(page, 40, 20);
const b = await page.locator('[data-oppshot="short"]').boundingBox(); await page.mouse.dblclick(b.x + b.width / 4, b.y + b.height / 4);
check('double tap: tab moved on, no player picked', [await tab(), await page.locator('.panel .chip.on').count()], ['attack', 0]);

await click(page, '#openHelp'); await click(page, '#sheet [data-open-layout]'); await click(page, '#sheet [data-layout="tabs"]'); await click(page, '#sheet [data-close]');
await tick(); await tapPitch(page, 40, 120); await click(page, '[data-field-player]'); await click(page, '[data-attack="point"]');
check('switched off mid-match: the tab stays', await tab(), 'attack');
check('no page errors', errors.filter((e) => !e.includes('Offline copy')), []);
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
await browser.close(); process.exit(fails.length ? 1 : 0);
