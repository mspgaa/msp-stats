// Live screen fixes (2026-12-27): double taps, Move spot, undo/redo, going to
// the next half early, the edit sheet, subs that no longer fit, no-spot and arc
// questions, and nothing carried over into the next match.
import { OUT, open, setupMatch, click, tapTwice, tapPitch, MIN, liveMeta } from './lib.mjs';
const { browser, page, errors } = await open({ layout: 'tabs' }); // the fallback version; Next up is in next-up.mjs and full-match.mjs
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
const active = async () => (await liveMeta(page)).log.filter((e) => !e.deleted).sort((a, b) => a.half - b.half || a.seq - b.seq);
const last = async () => (await active()).at(-1);
const hint = async () => (await page.locator('#panelBody .hint').innerText()).replace(/\s+/g, ' ').trim();
const box = async () => (await page.locator('#strip .last .tx').innerText()).split('\n');
const sheets = () => page.locator('#sheet[open]').count();
const dbl = async (sel) => { const b = await page.locator(sel).first().boundingBox(); await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2); };
let el = 0; const at = async (m) => { await page.clock.fastForward(m * MIN - el); el = m * MIN; };

await setupMatch(page, { oppShots: true });
check('before throw-in: says the clock is stopped', (await hint()).startsWith('Clock stopped'), true);
check('buttons look off', await page.locator('#panelBody.stopped').count(), 1);
await click(page, '[data-attack="wide"]');
check('nothing logged with the clock stopped', (await active()).length, 0);
check('message sits above the pitch, clear of the top bar', await page.evaluate(() => {
  const m = document.querySelector('#liveMsg').getBoundingClientRect(); const t = document.querySelector('.topbar').getBoundingClientRect();
  return m.height > 0 && m.top >= t.bottom && !document.querySelector('#banner').offsetParent && getComputedStyle(document.querySelector('#banner')).display === 'none';
}), true);
await click(page, '#clockToggle');
check('running: hint is back to normal', await hint(), 'Tap the pitch for the shot spot');

// 1. Double tap on Point with no player: logged once, nobody credited.
await at(1); await dbl('[data-attack="point"]');
check('double tap: one point, no player', (await active()).map((e) => [e.outcome, e.player]), [['point', null]]);
check('player sheet is still asking', await sheets(), 1);
// ...and a double tap on the player doesn't go through to what's underneath.
await page.clock.fastForward(1000); await dbl('#sheet [data-scorer="11"]');
check('double tap on the player: only the player', [(await active()).map((e) => [e.outcome, e.player]), await page.locator('.panel .chip.on').count(), await hint()], [[['point', 11]], 0, 'Tap the pitch for the shot spot']);

// 2. No spot: amber, and the next pitch tap fills it.
check('no spot shows', (await box())[1], 'No spot. Tap the pitch');
await tapPitch(page, 40, 120);
check('pitch tap fills it', [Math.round((await last()).x), Math.round((await last()).y)], [40, 120]);
check('box: result first', await box(), ['Point', "1' Hutton J."]);
await at(2); await click(page, '[data-field-player="14"]'); await click(page, '[data-attack="wide"]');
await click(page, '[data-field-player="9"]'); // any other tap: the next pitch tap is for the next shot
await tapPitch(page, 30, 118);
check('another tap ends the question', [(await last()).x, await hint()], [null, 'Spot set ✓ clear']);
await click(page, '[data-mode="attack"]'); // tapping the tab you're on keeps the player and spot
check('same tab again keeps the selection', [await page.locator('.panel .chip.on').count(), await hint()], [1, 'Spot set ✓ clear']);
await click(page, '[data-attack="blocked"]');
await at(3); await click(page, '[data-field-player="14"]'); await click(page, '[data-attack="wide"]');
await page.clock.fastForward(16000); await tapPitch(page, 30, 118);
check('after 15 s a pitch tap is for the next shot', (await last()).x, null);
await click(page, '[data-clear-spot]');

// 3. Arc questions.
await at(4); await click(page, '[data-field-player="14"]'); await tapPitch(page, 42, 120); await click(page, '[data-attack="two_point"]');
check('2-pointer from inside', (await box())[1].startsWith('Inside the arc?'), true);
await at(5); await click(page, '[data-field-player="14"]'); await tapPitch(page, 42, 94); await click(page, '[data-attack="point"]');
check('point from outside', (await box())[1].startsWith('Outside the arc?'), true);

// 4. Undo, double tapped: one event gone, not put back, and only one.
const n = (await active()).length;
await dbl('#stripUndo');
check('double tap on Undo takes one off', (await active()).length, n - 1);
check('Redo is showing', await page.locator('#stripRedo').count(), 1);
await page.clock.fastForward(1000); await dbl('#stripRedo');
check('double tap on Redo puts it back', (await active()).length, n);

// 5. Move spot: says what is moving; any other tap ends it.
await click(page, '.strip [data-recent]'); await click(page, '[data-move]');
check('hint says what is moving', await hint(), "Moving: 5' Lloyd G. Point Cancel");
await click(page, '[data-mode="ours"]');
check('a tab ends it', await hint(), 'Tap where the kickout landed');
const spot = [(await last()).x, (await last()).y];
await tapPitch(page, 20, 40); await click(page, '[data-ko="1-clean"]');
check('the kickout got the tap, not the old shot', [(await active()).at(-2).x, (await active()).at(-2).y], spot);
check('kickout box', await box(), ['MSP won clean', "5' MSP kickout"]);
await click(page, '.strip [data-recent]'); await click(page, '[data-move]'); await click(page, '[data-move-cancel]');
check('Cancel ends it', await hint(), 'Tap where the kickout landed');

// 6. Edit a kickout: result marked, wrong team fixed (who won it stays), minute changed.
await click(page, '.strip [data-recent]');
check('current result marked', await page.locator('#sheet [data-set-ko].on').getAttribute('data-set-ko'), '1-clean');
await click(page, '[data-ev-team="theirs"]');
check('kickout moved to them, still won by us', [(await last()).team, (await last()).outcome], ['theirs', 'lost_clean']);
await click(page, '[data-ev-min="-1"]');
check('a minute earlier, still last in order', [Math.floor((await last()).timeMs / MIN), (await last()).type], [4, 'kickout']);
await click(page, '[data-ev-min="1"]'); await click(page, '#sheet [data-close]');
check('Done closes when it came from the box', await sheets(), 0);

// 7. Done goes back to the events list.
await click(page, '#openEvents'); await click(page, '#sheet .ev-row >> nth=1');
check('Dropped short fits', await page.evaluate(() => [...document.querySelectorAll('#sheet .out')].every((b) => b.scrollWidth <= b.clientWidth)), true);
await page.screenshot({ path: OUT + '/fix-edit.png' });
await click(page, '#sheet [data-close]');
check('back in the list', await page.locator('#sheet h2').innerText().then((t) => t.startsWith('Events')), true);
await click(page, '#sheet [data-close]');

// 8. Subs and cards clear the picked player; a sent-off player can't be picked.
await click(page, '[data-mode="attack"]');
await at(8); await click(page, '[data-field-player="10"]'); await click(page, '[data-sub-start]'); await click(page, '[data-sub-on] >> nth=0'); await click(page, '[data-field-player="10"]');
check('no player picked after a sub', await page.locator('.panel .chip.on').count(), 0);
await at(9); await click(page, '[data-sub-start]'); await click(page, '[data-sub-on]:has-text("17")'); await click(page, '[data-field-player="16"]'); // 17 on for 16
await at(10); await click(page, '[data-card-start]'); await click(page, '[data-card-colour="red"]'); await click(page, '[data-card-player="5"]'); await click(page, '[data-card-log]');
check('sent off: greyed and not tappable', await page.locator('[data-field-player="5"]').isDisabled(), true);
await at(10.5); await click(page, '[data-card-start]'); await click(page, '[data-card-colour="black"]'); await click(page, '[data-card-player="6"]'); await click(page, '[data-card-log]');
check('sin bin: greyed but tappable', [await page.locator('[data-field-player="6"].binned').count(), await page.locator('[data-field-player="6"]').isEnabled()], [1, true]);

// 9. The edit sheet offers who was on at the time, always with the event's own player.
await at(11); await click(page, '[data-field-player="17"]'); await tapPitch(page, 40, 120); await click(page, '[data-attack="wide"]');
await click(page, '.strip [data-recent]');
check('sub offered and marked, the player he replaced is not', [await page.locator('#sheet [data-set-player="17"].on').count(), await page.locator('#sheet [data-set-player="10"]').count()], [1, 0]);
await click(page, '#sheet [data-subs]');
check('the rest are behind Subs', await page.locator('#sheet [data-set-player="10"]').count(), 1);
await click(page, '#sheet [data-close]');
await click(page, '#openEvents'); await page.locator('#sheet .ev-row', { hasText: "8' · Sub" }).click();
// 10. Fix the first sub: 18 came on, not 16. The later "17 for 16" no longer fits.
await click(page, '[data-sub-fix-on]:not(.on) >> nth=1'); // bench then: 16, 17, 18...
check('sub corrected', (await active()).find((e) => e.type === 'sub').player, 18);
await page.screenshot({ path: OUT + '/fix-sub.png' });
await click(page, '#sheet [data-close]'); await click(page, '#sheet [data-close]');
await click(page, '#nextHalf');
check('half sheet lists the sub that no longer fits', (await page.locator('#sheet .gaps .ev-row').allInnerTexts()).some((t) => t.includes('does not fit')), true);
await page.locator('#sheet .gaps .ev-row', { hasText: 'does not fit' }).click();
await click(page, '[data-sub-fix-off]:not(.on) >> nth=9'); // slot 10: 18 now
await click(page, '#sheet [data-close]');
check('Done goes back to the half sheet, sub fits now', [(await page.locator('#sheet h2').innerText()), (await page.locator('#sheet .gaps .ev-row').allInnerTexts()).some((t) => t.includes('does not fit'))], ['End of 1st half', false]);

// 11. Next half with time left needs a second tap (a double tap is one).
const go = page.locator('[data-confirm-half]');
await go.dblclick();
check('early: asks again', (await go.innerText()).endsWith('left. Tap again'), true);
check('still the 1st half', await page.locator('#halfLabel').innerText(), '1st half');
await click(page, '[data-confirm-half]');
check('now the 2nd half, ends flipped', [await page.locator('#halfLabel').innerText(), await page.locator('#dirLabel').innerText()], ['2nd half', '← MSP attack']);
await page.clock.fastForward(10000);
await click(page, '#clockAdjust'); await click(page, '[data-half-back]'); await click(page, '#sheet [data-close]');
check('back to the 1st half: ends, and the clock never stopped', [await page.locator('#halfLabel').innerText(), await page.locator('#dirLabel').innerText(), await page.locator('#clockToggle').innerText(), /^23:\d\d$/.test(await page.locator('#clockTime').innerText())], ['1st half', 'MSP attack →', 'Pause', true]);
await at(36); await click(page, '#nextHalf'); await click(page, '[data-confirm-half]');
check('time up: one tap', await page.locator('#halfLabel').innerText(), '2nd half');
await click(page, '#clockToggle'); await click(page, '[data-field-player="14"]'); await click(page, '[data-attack="goal"]');
await click(page, '#clockAdjust');
check('no way back once something is logged', await page.locator('[data-half-back]').count(), 0);
await click(page, '#sheet [data-close]');
// 12. Put an event in the half it belongs to: first in this half -> last in the 1st.
await click(page, '.strip [data-recent]'); await click(page, '[data-ev-half="1"]'); await click(page, '#sheet [data-close]');
check('moved to the end of the 1st half', [(await last()).outcome, (await last()).half, Math.floor((await last()).timeMs / MIN)], ['goal', 1, 36]);

// 13. Nothing half-done carries into the next match.
await click(page, '#viewToggle'); await click(page, '#viewToggle');
await click(page, '[data-sub-start]'); await click(page, '[data-sub-on]'); await page.selectOption('#playerFilter', '14');
await click(page, '#viewToggle');
await click(page, '#openExport'); await click(page, '[data-to-menu]'); await page.waitForSelector('#home:not([hidden])');
await setupMatch(page, { oppShots: false });
check('fresh live screen', [await page.locator('.sub-panel').count(), await page.locator('#playerFilter').inputValue(), await page.locator('.live-main').isVisible(), await page.locator('#viewToggle').innerText()], [0, 'all', true, 'Stats']);
// 14. "Take off" removes the wrong tap itself.
await click(page, '#clockToggle');
await at(37); await click(page, '#oppScoreBtn'); await click(page, '[data-opp="point"][data-delta="1"]');
await at(38); await click(page, '#oppScoreBtn'); await click(page, '[data-opp="goal"][data-delta="1"]');
await click(page, '#oppScoreBtn'); await click(page, '[data-opp="point"][data-delta="-1"]');
check('the point is gone, no minus logged', (await active()).map((e) => [e.outcome, e.delta]), [['goal', 1]]);
await click(page, '#oppScoreBtn'); await click(page, '[data-opp="point"][data-delta="-1"]');
check('nothing to take off: nothing logged', (await active()).length, 1);
await click(page, '#sheet [data-close]');
// 15. End match early: a second tap.
await click(page, '#nextHalf'); await tapTwice(page, '[data-confirm-half]'); await click(page, '#nextHalf');
await click(page, '[data-end-match]');
check('end match asks again', (await page.locator('[data-end-match]').innerText()).includes('35:00 left'), true);
await click(page, '[data-end-match]');
await page.waitForSelector('#home:not([hidden])');
const errs = errors.filter((e) => !e.includes('Offline copy not installed'));
check('no page errors', errs, []);
await browser.close();
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
