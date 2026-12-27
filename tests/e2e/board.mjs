// "One board" match screen: every event logged there and with the tabs gives the
// same log; the player question in the panel; guards; sizes; and switching version mid-match.
import { OUT, open, setupMatch, click, tapPitch, MIN, liveMeta } from './lib.mjs';
const { browser, page, errors } = await open();
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got).slice(0, 160)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
const active = async () => (await liveMeta(page)).log.filter((e) => !e.deleted).sort((a, b) => a.seq - b.seq);
const last = async () => (await active()).at(-1);
const has = (sel) => page.locator(sel).count();
const dbl = async (sel) => { const b = await page.locator(sel).first().boundingBox(); await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2); };
const tick = (ms = 20000) => page.clock.fastForward(ms);
const version = async (k) => { await click(page, '#openHelp'); await click(page, '#sheet [data-open-layout]'); await click(page, `#sheet [data-layout="${k}"]`); await click(page, '#sheet [data-close]'); await tick(1000); };
const leave = async () => { await click(page, '#openExport'); await click(page, '[data-to-menu]'); await page.waitForSelector('#home:not([hidden])'); };
const pick = async (k) => { await click(page, '.side [data-open-layout]'); await click(page, `#sheet [data-layout="${k}"]`); await click(page, '#sheet [data-close]'); await page.clock.runFor(500); };

// ---------- the same half, logged twice ----------
// Taps are counted for the board (clock, waits and checks aside).
const taps = {};
async function playHalf(board) {
  let n = 0;
  const tap = async (sel) => { await click(page, sel); n += 1; await tick(1000); };
  const spot = async (x, y) => { await tapPitch(page, x, y); n += 1; await tick(1000); };
  const tab = async (k) => { if (!board && !(await has(`[data-mode="${k}"].on`))) await tap(`[data-mode="${k}"]`); };
  const event = async (name, fn) => { n = 0; await fn(); if (board) taps[name] = n; await tick(); };
  const ko = (team, k) => (board ? `[data-ko="${k}"][data-ko-team="${team}"]` : `[data-ko="${k}"]`);
  let i = 0;
  for (const o of ['point', 'two_point', 'goal', 'wide', 'short', 'blocked']) {
    await event(`our ${o}`, async () => { await tab('attack'); await spot(30 + i, o === 'two_point' ? 92 : 118); await tap(`[data-attack="${o}"]`); await tap(`[data-scorer="${8 + i}"]`); });
    i += 1;
  }
  await event('our free', async () => { await tab('attack'); await spot(44, 115); await tap('#fromFree'); await tap('[data-attack="point"]'); await tap('[data-scorer="13"]'); });
  await event('our turnover and how', async () => { await tab('attack'); await spot(20, 70); await tap('[data-attack="turnover"]'); await tap('[data-scorer="11"]'); await tap('[data-to-how="error"]'); });
  for (const o of ['point', 'two_point', 'goal', 'wide', 'short', 'blocked']) {
    await event(`their ${o}`, async () => { await tab('oppshot'); await spot(35, 22); if (o === 'wide') await tap('#fromFree'); await tap(`[data-oppshot="${o}"]`); });
  }
  for (const k of ['1-clean', '1-break', '0-clean', '0-break', '0-out']) {
    await event(`our kickout ${k}`, async () => { await tab('ours'); await spot(25, 75); await tap(ko('ours', k)); });
    await event(`their kickout ${k}`, async () => { await tab('theirs'); await spot(60, 60); await tap(ko('theirs', k)); });
  }
  await event('turnover won', async () => { await tab('attack'); await tap('[data-to="won"]'); await tap('[data-scorer="6"]'); });
  await event('turnover lost, no single player', async () => { await tap('[data-to="lost"]'); await tap('[data-scorer-none]'); });
  await event('unsure', async () => { await spot(50, 120); await tap('[data-attack="wide"]'); await tap('[data-scorer-skip]'); });
  await event('cancelled', async () => { await spot(50, 120); await tap('[data-attack="wide"]'); await tap('[data-scorer-cancel]'); });
  await event('wrong end', async () => { await spot(50, 20); await tap('[data-attack="wide"]'); await tap('[data-scorer="14"]'); });
  await event('sub', async () => { await tap('[data-sub-start]'); await tap('[data-sub-on]'); await tap('[data-field-player="10"]'); });
  await event('blood sub', async () => {
    await tap('[data-sub-start]'); await tap('[data-sub-on]'); await tap('#bloodSub'); await tap('[data-field-player="12"]');
  });
  await event('card', async () => { await tap('[data-card-start]'); await tap('[data-card-colour="yellow"]'); await tap('[data-card-player="5"]'); await tap('[data-card-log]'); });
  return (await liveMeta(page)).log.sort((a, b) => a.seq - b.seq)
    .map(({ id, matchId, createdAt, updatedAt, editedAt, playerId, offPlayerId, x, y, ...e }) => ({ ...e, x: x && Math.round(x * 10) / 10, y: y && Math.round(y * 10) / 10, timeMs: Math.round(e.timeMs / MIN), known: !!playerId, off: !!offPlayerId }));
}
await setupMatch(page, { oppShots: true });
await click(page, '#clockToggle');
const byTabs = await playHalf(false);
await leave();
await pick('board');
check('picked on Home', await page.locator('#navLayout').innerText(), 'One board');
await setupMatch(page, { oppShots: true });
check('no tabs, no filters', [await page.locator('#tabs').isVisible(), await has('#filters .seg')], [false, 0]);
await click(page, '#clockToggle');
const byBoard = await playHalf(true);
// Spots within a metre are the same: a message row can nudge the pitch a pixel or two mid-tap.
const strip = (l) => l.map(({ timeMs, x, y, ...e }, i) => { const o = byTabs[i] ?? {}; const near = (a, b) => (a != null && b != null && Math.abs(a - b) <= 1 ? b : a); return { ...e, x: near(x, o.x), y: near(y, o.y) }; });
check('events logged', [byTabs.length, byBoard.length], [32, 32]); // one of them cancelled
for (let i = 0; i < byTabs.length; i++) if (JSON.stringify(strip(byTabs)[i]) !== JSON.stringify(strip(byBoard)[i])) check(`event ${i} is the same`, strip(byBoard)[i], strip(byTabs)[i]);
check('same log as the tabs', JSON.stringify(strip(byBoard)) === JSON.stringify(strip(byTabs)), true);
check('pitch: this half\'s shots, one kickout', [await has('#pitch .shot-score, #pitch .shot-miss'), await has('#pitch .ko-line')], [15, 1]);
await page.screenshot({ path: OUT + '/board-full.png' });
console.log('taps on the board:', taps);

// ---------- the player question ----------
await tick(); await tapPitch(page, 42, 118); await dbl('[data-attack="point"]');
check('double tap: one point, still asking, nobody credited', [(await active()).length, await has('.b-ask'), (await last()).player], [32, 1, null]);
await tick(1000); await dbl('.b-ask [data-scorer="11"]');
check('double tap on the player: only the player', [(await active()).length, (await last()).player, await has('.b-ask')], [32, 11, 0]);
await tick(); await tapPitch(page, 40, 118); await click(page, '[data-attack="wide"]');
await tapPitch(page, 30, 22);
check('pitch tapped instead: kept as unsure, spot is for the next one', [(await last()).outcome, (await last()).player, (await last()).noPlayer, Math.round((await last()).y), await has('.b-ask'), await has('#pitch .pending')], ['wide', null, false, 118, 0, 1]);
await click(page, '[data-oppshot="blocked"]');
check('next one logged on its own spot', [(await last()).type, Math.round((await last()).y), (await last()).player], ['opp_shot', 22, null]);
await tick(); await click(page, '[data-attack="short"]');
check('no spot: the question says so', (await page.locator('.b-ask > p').innerText()).startsWith('No spot'), true);
await tapPitch(page, 33, 119);
check('pitch tap adds the spot, still asking', [Math.round((await last()).x), await has('.b-ask')], [33, 1]);
await tick(1000); await click(page, '[data-subs]');
check('Subs shows the bench', [await has('.b-players.bench .chip'), await has('.b-players .frow')], [8, 0]);
await tick(1000); await click(page, '[data-subs]'); await tick(1000);
// Card and sub while it is still asking; it waits, with the players who were on.
await click(page, '[data-sub-start]'); await click(page, '[data-sub-on]'); await tick(1000); await click(page, '[data-field-player="15"]'); await tick(1000);
check('after a sub: still asking, with the player who has gone off', [await has('.b-ask'), await has('[data-scorer="15"]')], [1, 1]);
await click(page, '[data-scorer="15"]');
check('answer goes to the shot, not the sub', (await active()).slice(-2).map((e) => [e.type, e.player === 15]), [['attack', true], ['sub', false]]);
await tick(); await tapPitch(page, 40, 118); await click(page, '[data-attack="wide"]'); await click(page, '#stripUndo');
check('undo ends the question', [await has('.b-ask'), (await last()).type], [0, 'sub']);
await tick();

// ---------- guards ----------
const n = (await active()).length;
await dbl('[data-oppshot="wide"]');
check('double tap on their wide: one', (await active()).length, n + 1);
await tick(1000); await dbl('[data-ko="1-clean"][data-ko-team="ours"]'); await tick(1000);
await dbl('[data-ko="1-break"][data-ko-team="ours"]');
check('second kickout in a row: asks first', [(await active()).length, await page.locator('#liveMsg').isVisible()], [n + 2, true]);
await tick(1000); await click(page, '[data-ko="1-break"][data-ko-team="ours"]');
check('...then logs', (await active()).length, n + 3);
await tick(1000); await click(page, '#oppScoreBtn');
check('their score card: no sheet, says where', [await has('#sheet[open]'), (await page.locator('#liveMsg').innerText()).includes('Tap the spot')], [0, true]);
await tick(); await click(page, '#clockToggle'); await tapPitch(page, 40, 118); await tick(1000);
for (const s of ['[data-attack="point"]', '[data-oppshot="goal"]', '[data-ko="0-out"][data-ko-team="theirs"]', '[data-to="won"]']) await click(page, s);
check('clock stopped: nothing logged', (await active()).length, n + 3);
await click(page, '#clockToggle'); await tick();
// Free: for either team's next shot, then off again.
await tapPitch(page, 40, 20); await click(page, '#fromFree');
check('free shows on both shot rows', await page.locator('.b-isfree:visible').count(), 2);
await click(page, '[data-oppshot="point"]');
check('their free, then off', [(await last()).fromFree, await page.locator('#fromFree').isChecked()], [true, false]);
await tick(); await click(page, '.strip [data-recent]'); await click(page, '[data-move]');
check('moving is named', (await page.locator('.b-top .hint').innerText()).startsWith('Moving:'), true);
await tapPitch(page, 20, 25);
check('moved', Math.round((await last()).x), 20);

// ---------- sizes ----------
async function sizes(name) {
  for (const h of [688, 796]) {
    await page.setViewportSize({ width: 1180, height: h });
    const r = await page.evaluate(() => {
      const p = document.querySelector('.panel');
      const all = [...document.querySelectorAll('#panelBody button:not(.link), #panelBody .b-free, #filters button')];
      return { scroll: p.scrollHeight > p.clientHeight + 1 || document.documentElement.scrollHeight > innerHeight + 1,
        small: all.filter((b) => b.getBoundingClientRect().height < 43.9).map((b) => b.textContent.trim()),
        cut: all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()),
        out: all.filter((b) => b.closest('#panelBody') && b.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom + 1).map((b) => b.textContent.trim()),
        min: Math.round(Math.min(...all.filter((b) => b.matches('.b-block .out')).map((b) => b.getBoundingClientRect().height))) };
    });
    check(`${name} at ${h}: no scroll, 44 px, nothing cut off (smallest ${r.min})`, [r.scroll, r.small, r.cut, r.out], [false, [], [], []]);
    await page.screenshot({ path: `${OUT}/board-${name}-${h}.png` });
  }
  await page.setViewportSize({ width: 1180, height: 688 });
}
await sizes('all');
await tapPitch(page, 40, 118); await click(page, '#fromFree'); await sizes('spot'); await click(page, '[data-attack="turnover"]'); await sizes('question');
await tick(1000); await click(page, '[data-subs]'); await sizes('question-subs'); await tick(1000); await click(page, '[data-scorer-skip]'); await tick();
await click(page, '[data-sub-start]'); await sizes('sub-on'); await click(page, '[data-sub-on]'); await sizes('sub-off'); await tick(1000); await click(page, '[data-sub-cancel]'); await tick(1000);

// ---------- switching mid-match ----------
await tapPitch(page, 40, 118); await click(page, '[data-attack="goal"]');
await version('tabs');
check('to the tabs mid-question: goal kept, no player', [(await last()).outcome, (await last()).player, await has('.b-ask'), await page.locator('#tabs').isVisible(), await page.locator('#tabs .on').getAttribute('data-mode')], ['goal', null, 0, true, 'attack']);
await tick(); await tapPitch(page, 40, 120); await click(page, '[data-field-player="14"]'); await click(page, '[data-attack="point"]');
check('tabs log as before', [(await last()).player, await has('#sheet[open]')], [14, 0]);
await version('board');
await tick(); await tapPitch(page, 40, 118); await click(page, '[data-attack="point"]'); await tick(1000); await click(page, '[data-scorer="13"]');
check('back on the board', [(await last()).player, await has('#sheet[open]')], [13, 0]);
await click(page, '#viewToggle'); await click(page, '#viewToggle');
check('stats and back: board still there', await has('.b-block'), 3);
// Second half: only its own shots.
await tick(1000); await click(page, '#nextHalf'); await click(page, '[data-confirm-half]'); await click(page, '[data-confirm-half]');
check('second half: empty pitch', await has('#pitch .shot-score, #pitch .shot-miss, #pitch .ko-line'), 0);
await leave();

// ---------- every mix of stats, and no team list ----------
for (const [name, set, blocks] of [
  ['none', { oppShots: false, koOurs: false, koTheirs: false, turnovers: false }, ['attack']],
  ['kickouts', { oppShots: false, koOurs: true, koTheirs: true, turnovers: false }, ['attack', 'ours', 'theirs']],
  ['shots', { oppShots: true, koOurs: false, koTheirs: false, turnovers: true }, ['attack', 'oppshot', 'to']],
  ['ours', { opp: 'Claughaun', oppShots: true, koOurs: true, koTheirs: false, turnovers: false }, ['attack', 'ours', 'oppshot']],
]) {
  await setupMatch(page, { starters: name === 'none' ? 0 : 15, subs: name === 'none' ? 0 : 3, ...set });
  await click(page, '#clockToggle'); await tick();
  const rows = await page.evaluate(() => [...new Set([...document.querySelectorAll('.b-block .out')].map((b) => (b.dataset.attack ? 'attack' : b.dataset.oppshot ? 'oppshot' : b.dataset.koTeam ?? 'to')))]);
  check(`${name}: only the rows being tracked`, rows, blocks);
  await sizes(name);
  if (name === 'none') {
    check('no team list: card but no sub', [await has('[data-card-start]'), await has('[data-sub-start]')], [1, 0]);
    await tapPitch(page, 40, 118); await click(page, '[data-attack="point"]'); await sizes('numbers'); await tick(1000); await click(page, '[data-subs]'); await sizes('numbers-16'); await tick(1000); await click(page, '[data-scorer="22"]');
    check('a number from 16 up', (await last()).player, 22);
    await click(page, '#oppScoreBtn'); await click(page, '[data-opp="goal"]');
    check('their score from the score card', [(await last()).type, (await last()).outcome], ['opp_score', 'goal']);
  }
  await leave();
}
await pick('tabs');
check('no page errors', errors.filter((e) => !e.includes('Offline copy')), []);
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
await browser.close(); process.exit(fails.length ? 1 : 0);
