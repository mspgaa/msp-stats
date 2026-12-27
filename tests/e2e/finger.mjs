// "At the finger" match screen: same log as the tabs, the block of buttons is
// always inside the pitch and clear of the spot, and every guard still holds.
import { OUT, open, setupMatch, click, tapPitch, tapTwice, MIN, liveMeta } from './lib.mjs';
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got).slice(0, 160)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
const setLayout = (page, k) => page.evaluate((v) => localStorage.setItem('msp.layout', v), k);
const switchTo = async (page, k) => { await click(page, '#openHelp'); await click(page, '#sheet [data-open-layout]'); await click(page, `#sheet [data-layout="${k}"]`); await click(page, '#sheet [data-close]'); await page.clock.fastForward(1000); };
const active = async (page) => (await liveMeta(page)).log.filter((e) => !e.deleted).sort((a, b) => a.half - b.half || a.seq - b.seq);
const noErrors = (errors) => errors.filter((e) => !e.includes('Offline copy'));
const kind = (page) => page.locator('#fingerBlock [data-finger-kind].on').getAttribute('data-finger-kind');
const isOpen = (page) => page.locator('#fingerBlock:not([hidden])').count();

// One match, every kind of event, logged by one version's own buttons.
const EVENTS = [
  ['shot', 40, 120, 'point', 14], ['ko', 'theirs', 40, 90, '1-clean'], ['shot', 30, 105, 'two_point', 11, true], ['ko', 'theirs', 20, 60, '0-break'],
  ['opp', 40, 20, 'point'], ['ko', 'ours', 20, 60, '1-break'], ['shot', 45, 130, 'goal', 13], ['ko', 'theirs', 0, 100, '0-out'],
  ['opp', 50, 30, 'wide', true], ['ko', 'ours', 60, 50, '0-clean'], ['opp', 30, 25, 'two_point'], ['ko', 'ours', 10, 75, '0-out'],
  ['shot', 50, 118, 'wide', 9], ['ko', 'theirs', 60, 80, '1-break'], ['shot', 40, 125, 'short', 'unsure'], ['shot', 42, 128, 'blocked', 15],
  ['opp', 40, 12, 'goal'], ['ko', 'ours', 40, 40, '1-clean'], ['opp', 44, 15, 'short'], ['opp', 41, 12, 'blocked'],
  ['lost', 7, 'free'], ['to', 'won', 5, 'forced'], ['lostAt', 50, 90, 10], ['to', 'lost', 'none', 'sideline'], ['to', 'won', 'unsure', null],
  ['sub', 0, 10], ['card', 'ours', 'yellow', 4], ['card', 'theirs', 'black', 6], ['shot', 20, 30, 'point', 12], // wrong end: turned round
  ['nospotShot', 'wide', 8], ['nospotKo', 'theirs', '1-clean'], ['cancelled', 40, 120], ['undone', 40, 120, 'point'],
];
async function logAll(page, layout, from = 0, to = EVENTS.length) {
  const finger = layout === 'finger';
  const who = async (n) => { await page.clock.fastForward(900); await click(page, n === 'unsure' ? '#sheet [data-scorer-skip]' : n === 'none' ? '#sheet [data-scorer-none]' : `#sheet [data-scorer="${n}"]`); };
  const pick = async (k) => {
    if (!finger) { await click(page, `[data-mode="${k}"]`); return; }
    if (await kind(page) !== k) await click(page, `[data-finger-kind="${k}"]`);
  };
  // Spot and kind, in the order each version does it.
  const at = async (k, x, y) => { if (finger) { await page.clock.fastForward(900); await tapPitch(page, x, y); await pick(k); } else { await pick(k); await tapPitch(page, x, y); } };
  const root = finger ? '#fingerBlock' : '#panelBody';
  for (const [n, ...a] of EVENTS.slice(from, to)) {
    await page.clock.fastForward(20000);
    if (n === 'shot') { await at('attack', a[0], a[1]); if (a[4]) await page.locator(`${root} #fromFree`).check(); await click(page, `${root} [data-attack="${a[2]}"]`); await who(a[3]); }
    if (n === 'opp') { await at('oppshot', a[0], a[1]); if (a[3]) await page.locator(`${root} #fromFree`).check(); await click(page, `${root} [data-oppshot="${a[2]}"]`); }
    if (n === 'ko') { await at(a[0], a[1], a[2]); await click(page, `${root} [data-ko="${a[3]}"]`); }
    if (!finger && !['opp', 'ko', 'nospotKo'].includes(n)) await pick('attack');
    if (n === 'lost') { await click(page, '#panelBody [data-attack="turnover"]'); await who(a[0]); await click(page, `[data-to-how="${a[1]}"]`); }
    if (n === 'lostAt') { await tapPitch(page, a[0], a[1]); await click(page, '#panelBody [data-attack="turnover"]'); await who(a[2]); }
    if (n === 'to') { await click(page, `#panelBody [data-to="${a[0]}"]`); await who(a[1]); if (a[2]) await click(page, `[data-to-how="${a[2]}"]`); }
    if (n === 'sub') { await click(page, '[data-sub-start]'); await click(page, `[data-sub-on] >> nth=${a[0]}`); await click(page, `[data-field-player="${a[1]}"]`); }
    if (n === 'card') { await click(page, '[data-card-start]'); await click(page, `[data-card-team="${a[0]}"]`); await click(page, `[data-card-colour="${a[1]}"]`); await click(page, `[data-card-player="${a[2]}"]`); await click(page, '[data-card-log]'); }
    if (n === 'nospotShot') { if (finger) { await click(page, '[data-finger-nospot]'); await pick('attack'); } await click(page, `${root} [data-attack="${a[0]}"]`); await who(a[1]); }
    if (n === 'nospotKo') { if (finger) await click(page, '[data-finger-nospot]'); await pick(a[0]); await click(page, `${root} [data-ko="${a[1]}"]`); }
    if (n === 'cancelled') { await at('attack', a[0], a[1]); await click(page, `${root} [data-attack="point"]`); await page.clock.fastForward(900); await click(page, '#sheet [data-scorer-cancel]'); }
    if (n === 'undone') { await at('attack', a[0], a[1]); await click(page, `${root} [data-attack="point"]`); await who(14); await click(page, '#stripUndo'); }
  }
}
// Player ids are made up per device: compare by name.
const plain = ({ log, meta }) => log.filter((e) => !e.deleted).sort((a, b) => a.seq - b.seq).map((e) => ({ ...e, ...Object.fromEntries(['playerId', 'offPlayerId'].map((k) => [k, meta.lineup.find((p) => p.playerId === e[k])?.name ?? e[k]])) })).map(({ type, outcome, team, player, playerId, x, y, offPlayer, offPlayerId, fromFree, how, noPlayer, half, seq }) =>
  ({ type, outcome, team, player, playerId, x: x == null ? null : Math.round(x), y: y == null ? null : Math.round(y), offPlayer, offPlayerId, fromFree, how, noPlayer, half, seq }));

const logs = {};
for (const k of ['tabs', 'finger', 'mixed']) {
  const { browser, page, errors } = await open();
  await setLayout(page, k === 'mixed' ? 'tabs' : k);
  await setupMatch(page, { oppShots: true });
  await click(page, '#clockToggle');
  if (k === 'mixed') {
    await logAll(page, 'tabs', 0, 10); await switchTo(page, 'finger'); await logAll(page, 'finger', 10, 22); await switchTo(page, 'tabs');
    check('back in tabs: no block, tabs showing', [await isOpen(page), await page.locator('#tabs button').first().isVisible()], [0, true]);
    await logAll(page, 'tabs', 22, 26); await switchTo(page, 'finger'); await logAll(page, 'finger', 26);
  } else await logAll(page, k);
  if (k === 'finger') {
    check('last six', await page.locator('.fg-ev').count(), 6);
    await page.screenshot({ path: OUT + '/finger-end.png' });
    const last = (await active(page)).at(-1).id;
    check('newest first', await page.locator('.fg-ev').first().getAttribute('data-recent'), last);
    await page.locator('.fg-ev').nth(3).click();
    check('tap one to fix it', await page.locator('#sheet [data-delete]').count(), 1);
    await click(page, '#sheet [data-close]');
  }
  logs[k] = plain(await liveMeta(page));
  check(`${k}: no page errors`, noErrors(errors), []);
  await browser.close();
}
check('every event logged', logs.tabs.length, EVENTS.length - 2);
check('finger logs exactly what the tabs log', logs.finger, logs.tabs);
check('changing version mid-match too', logs.mixed, logs.tabs);

// Where the block goes: taps all over the pitch, edges and corners too.
{
  const { browser, page, errors } = await open();
  await setLayout(page, 'finger');
  await setupMatch(page, { oppShots: true });
  await click(page, '#clockToggle');
  const r = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; }, sel);
  for (const h of [688, 796]) {
    await page.setViewportSize({ width: 1180, height: h });
    for (const dir of ['right', 'left']) {
      if (await page.evaluate(() => document.querySelector('#dirLabel').textContent.includes('→')) !== (dir === 'right')) { await click(page, '#flip'); await page.clock.fastForward(1000); if ((await page.locator('#flip').innerText()).includes('again')) await click(page, '#flip'); }
      check(`${h}: attacking ${dir}`, (await page.locator('#dirLabel').innerText()).includes(dir === 'right' ? '→' : '←'), true);
      const area = await r('#pitch');
      const pts = await page.evaluate(() => { // corners and edges, a little off the pitch, and a grid
        const m = document.querySelector('#pitch svg').getScreenCTM(); const out = [];
        for (const vx of [-3.5, 0, 17, 35, 52, 69, 71, 88, 105, 123, 140, 143.5]) for (const vy of [-3.5, 0, 21, 42, 64, 85, 88.5]) out.push([m.a * vx + m.e, m.d * vy + m.f]);
        return out;
      });
      const bad = []; const seen = [];
      for (let pass = 0; pass < 2; pass++) for (const [i, [x, y]] of pts.entries()) {
        await page.clock.fastForward(1000);
        await page.mouse.click(x, y);
        if (!await isOpen(page)) { bad.push(['shut', x, y]); continue; }
        const b = await r('#fingerBlock');
        if (b.x < area.x - 1 || b.y < area.y - 1 || b.r > area.r + 1 || b.b > area.b + 1) bad.push(['outside', x, y, b]);
        if (Math.max(b.x - x, x - b.r, b.y - y, y - b.b) < 22) bad.push(['covers', x, y, b]);
        if (pass === 0) seen[i] = JSON.stringify(b); else if (seen[i] !== JSON.stringify(b)) bad.push(['moved', x, y]);
        await click(page, '[data-finger-close]');
      }
      check(`${h} ${dir}: ${pts.length} spots, inside, clear of the spot, same place each time`, bad, []);
      // The player question goes in the same place.
      const who = [];
      for (const [x, y] of [pts[0], pts[6], pts[45], pts.at(-7), pts.at(-1)]) {
        await page.clock.fastForward(20000);
        // The jump in time can show "Not saved yet" for a moment, which moves the pitch 4 px.
        await page.waitForSelector('#unsaved', { state: 'hidden' });
        await page.mouse.click(x, y); await click(page, '[data-finger-kind="attack"]');
        await click(page, '[data-attack="blocked"]');
        const b = await r('#sheet');
        if (b.x < area.x - 1 || b.y < area.y - 1 || b.r > area.r + 1 || b.b > area.b + 1 || Math.max(b.x - x, x - b.r, b.y - y, y - b.b) < 22) who.push([x, y, b]);
        const small = await page.evaluate(() => [...document.querySelectorAll('#sheet button')].filter((e) => { const q = e.getBoundingClientRect(); return q.height < 44 || q.width < 44; }).length);
        if (small) who.push(['small', small]);
        await page.clock.fastForward(1000); await click(page, '#sheet [data-scorer="14"]');
      }
      check(`${h} ${dir}: player question inside and clear`, who, []);
    }
    await page.clock.fastForward(1000); await tapPitch(page, 40, 120);
    for (const k of ['attack', 'oppshot', 'ours', 'theirs']) {
      await click(page, `[data-finger-kind="${k}"]`);
      check(`${h} ${k}: results at least 84 x 52, nothing cut off`, await page.evaluate(() => [...document.querySelectorAll('#fingerBlock .out, #fingerBlock .fg-free, #fingerBlock .fg-kinds button')].filter((e) => { const q = e.getBoundingClientRect(); return q.width < 84 || q.height < (e.closest('.fg-kinds') ? 48 : 52) || e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1; }).map((e) => e.innerText)), []);
    }
    await click(page, '[data-finger-close]');
  }
  check('placement: no page errors', noErrors(errors), []);
  await browser.close();
}

// Guards.
{
  const { browser, page, errors } = await open();
  await setLayout(page, 'finger');
  await setupMatch(page, { oppShots: true, chains: true });
  const n = async () => (await active(page)).length;
  const wait = () => page.clock.fastForward(1000);
  const flip = async () => { await click(page, '#flip'); await wait(); await click(page, '#flip'); }; // mid-half it asks for a second tap
  const mid = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await tapPitch(page, 40, 120); await click(page, '#fingerBlock [data-attack="point"]');
  check('clock stopped: nothing logged, says so, block stays', [await n(), (await page.locator('#liveMsg').innerText()).startsWith('Clock stopped'), await page.locator('#fingerBlock.stopped .amb').count()], [0, true, 1]);
  await click(page, '#clockToggle');
  check('start keeps the block and the spot', await isOpen(page), 1);
  await click(page, '[data-throw-in="won"]');
  check('throw-in keeps it too', [await n(), await isOpen(page)], [1, 1]);
  await wait(); await click(page, '[data-finger-close]');
  check('Close logs nothing', [await n(), await isOpen(page)], [1, 0]);

  // Which one is offered first
  await tapPitch(page, 40, 120); check('their end: our shot', await kind(page), 'attack');
  await wait(); await tapPitch(page, 40, 20); check('tap our end: block moves, their shot', await kind(page), 'oppshot');
  await click(page, '[data-finger-kind="ours"]'); await wait(); await tapPitch(page, 45, 100);
  check('a choice made by hand stays when the spot moves', await kind(page), 'ours');
  await wait(); await click(page, '[data-finger-close]'); await wait();

  // Double taps
  const spot = await page.evaluate(() => { const m = document.querySelector('#pitch svg').getScreenCTM(); return [m.a * 119 + m.e, m.d * 40 + m.f]; });
  await page.mouse.dblclick(...spot);
  check('double tap on the pitch: just the block', [await isOpen(page), await n()], [1, 1]);
  await wait();
  // Second tap 28 px to the side, on the block itself: still the same double tap.
  await click(page, '[data-finger-close]'); await wait(); await page.mouse.click(...spot); await page.mouse.click(spot[0] - 28, spot[1]);
  check('a second tap that lands on a button does nothing', [await n(), await page.locator('#sheet[open]').count()], [1, 0]);
  await wait(); await page.mouse.dblclick(...await mid('#fingerBlock [data-attack="point"]'));
  check('double tap on Point: one point, nobody credited', (await active(page)).slice(1).map((e) => [e.outcome, e.player]), [['point', null]]);
  await wait(); await click(page, '#sheet [data-subs]'); check('Subs shows the bench', await page.locator('#sheet [data-scorer="16"]').count(), 1);
  check('and only the bench', await page.locator('#sheet [data-scorer="1"]').count(), 0);
  await wait(); await page.mouse.dblclick(...await mid('#sheet [data-scorer="16"]'));
  check('a sub credited; a double tap opens nothing behind', [(await active(page)).at(-1).player, await isOpen(page)], [16, 0]);
  await wait(); await tapPitch(page, 40, 120); check('after our point: their kickout', await kind(page), 'theirs');
  await page.mouse.dblclick(...await mid('[data-ko="1-clean"]'));
  check('double tap on a kickout: one, and no new block', [await n(), await isOpen(page)], [3, 0]);

  // Second kickout in a row
  await wait(); await tapPitch(page, 30, 90); await click(page, '[data-finger-kind="theirs"]'); await click(page, '[data-ko="0-clean"]');
  check('second kickout in a row: asks, block still there', [await n(), await isOpen(page), (await page.locator('#liveMsg').innerText()).includes('Tap again')], [3, 1, true]);
  await wait(); await click(page, '[data-ko="0-clean"]'); check('tap again logs it', [await n(), await isOpen(page)], [4, 0]);

  // Move spot and "No spot": the tap does that, and opens nothing
  await wait(); await click(page, '.fg-ev >> nth=0'); await click(page, '[data-move]');
  check('says what is moving', (await page.locator('#panelBody .hint').innerText()).startsWith('Moving:'), true);
  await wait(); await tapPitch(page, 60, 70);
  check('Move spot: moved, no block', [Math.round((await active(page)).at(-1).x), await isOpen(page)], [60, 0]);
  await click(page, '[data-finger-nospot]'); await click(page, '[data-finger-kind="attack"]'); await click(page, '#fingerBlock [data-attack="wide"]'); await wait(); await click(page, '#sheet [data-scorer-skip]'); await wait();
  await tapPitch(page, 44, 118);
  check('No spot: next tap fills it, no block', [Math.round((await active(page)).at(-1).x), await isOpen(page)], [44, 0]);
  await wait(); await tapPitch(page, 44, 100); check('the tap after that opens the block', await isOpen(page), 1);

  // An open block: other jobs
  await click(page, '[data-card-start]'); await click(page, '[data-card-colour="red"]'); await click(page, '[data-card-player="5"]'); await click(page, '[data-card-log]');
  check('a card leaves the block open', await isOpen(page), 1);
  await click(page, '#viewToggle'); await click(page, '#viewToggle'); check('so does a look at the stats', await page.locator('#fingerBlock').isVisible(), true);
  const before = await mid('#fingerBlock'); await flip(); const after = await mid('#fingerBlock');
  check('flip: the block follows the spot', [before[0] !== after[0], await isOpen(page)], [true, 1]);
  await wait(); await flip();
  await click(page, '[data-finger-kind="attack"]'); await click(page, '#fingerBlock [data-attack="short"]'); await wait();
  check('sent off: cannot be picked', await page.locator('#sheet [data-scorer="5"]').isDisabled(), true);
  await click(page, '#sheet [data-scorer="6"]'); await wait();
  const c = await n(); await click(page, '#oppScoreBtn'); check('their score card: their shot, no spot', [await kind(page), await isOpen(page)], ['oppshot', 1]);
  await click(page, '[data-oppshot="point"]'); check('logged', await n(), c + 1);
  await page.clock.fastForward(20000); await tapPitch(page, 40, 60); check('then our kickout', await kind(page), 'ours');
  await click(page, '#nextHalf'); await tapTwice(page, '[data-confirm-half]');
  check('next half: block gone, pitch clear', [await isOpen(page), await page.locator('#pitch .shot-score, #pitch .shot-miss, #pitch .ko, #pitch .pending').count()], [0, 0]);
  check('guards: no page errors', noErrors(errors), []);
  await browser.close();
}

// Nothing extra tracked, and no team list; then everything but one.
for (const [what, opts, want, side] of [
  ['all off, no team list', { starters: 0, subs: 0, turnovers: false, koOurs: false, koTheirs: false }, ['attack'], ['Attack lost\nturnover', 'Card', 'No spot\nshot']],
  ['our kickouts only', { subs: 2, turnovers: false, koTheirs: false }, ['attack', 'ours'], ['Attack lost\nturnover', 'Make a sub', 'Card', 'No spot\nshot, kickout']],
  ['their kickouts only', { subs: 2, koOurs: false }, ['attack', 'theirs'], ['Attack lost\nturnover', 'Turnover won', 'Turnover lost\nno attack', 'Make a sub', 'Card', 'No spot\nshot, kickout']],
]) {
  const { browser, page, errors } = await open();
  await setLayout(page, 'finger'); await setupMatch(page, opts); await click(page, '#clockToggle'); await page.clock.fastForward(MIN);
  await tapPitch(page, 40, 120);
  check(`${what}: choices`, await page.locator('[data-finger-kind]').evaluateAll((b) => b.map((x) => x.dataset.fingerKind)), want);
  check(`${what}: side buttons`, (await page.locator('.fg-side .out').allInnerTexts()), side);
  await click(page, '#fingerBlock [data-attack="point"]'); await page.clock.fastForward(1000);
  if (!opts.starters && opts.starters !== undefined) {
    await click(page, '#sheet [data-subs]'); await page.screenshot({ path: OUT + '/finger-numbers.png' }); await click(page, '#sheet [data-scorer="22"]');
    check('number 22 with no team list', (await active(page)).at(-1).player, 22);
  } else await click(page, '#sheet [data-scorer="14"]');
  await page.clock.fastForward(1000); await tapPitch(page, 40, 20);
  check(`${what}: next tap offers`, await kind(page), want.includes('theirs') ? 'theirs' : want.includes('ours') ? 'ours' : 'attack');
  await click(page, '[data-finger-close]'); await click(page, '#oppScoreBtn');
  check(`${what}: their score sheet as before`, await page.locator('#sheet [data-opp="point"]').count(), 2);
  await click(page, '#sheet [data-close]');
  check(`${what}: no page errors`, noErrors(errors), []);
  await browser.close();
}
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
