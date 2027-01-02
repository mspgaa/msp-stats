// Oola 2026-12-13 guards: a second kickout in a row needs a second tap, and a
// shot spot in the shooter's own half (beyond the 65) is moved to the other end.
import { open, setupMatch, click, tapPitch, MIN, liveMeta } from './lib.mjs';
const { browser, page, errors } = await open({ layout: 'tabs' }); // the fallback version; Next up is in next-up.mjs and full-match.mjs
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };
const active = async () => (await liveMeta(page)).log.filter((e) => !e.deleted);
await setupMatch(page, { oppShots: true });
await click(page, '#clockToggle');
let el = 0; const at = async (m) => { await page.clock.fastForward(m * MIN - el); el = m * MIN; };
// Our kickout, then the same again 1 s later (the Oola double log).
await click(page, '[data-mode="ours"]');
await at(1); await tapPitch(page, 14, 28); await click(page, '[data-ko="1-clean"]');
await page.clock.fastForward(1000); el += 1000;
await tapPitch(page, 14, 26); await click(page, '[data-ko="1-clean"]');
check('second kickout in a row not logged', (await active()).filter((e) => e.type === 'kickout').length, 1);
check('banner warns', (await page.locator('#liveMsg').innerText()).includes('Tap again'), true);
// Tap again within a few seconds: logged (a real second kickout).
await page.clock.fastForward(1500); el += 1500;
await click(page, '[data-ko="1-clean"]');
check('tap again logs it', (await active()).filter((e) => e.type === 'kickout').length, 2);
// Their kickout straight after ours is fine.
await click(page, '[data-mode="theirs"]');
await at(2); await tapPitch(page, 40, 70); await click(page, '[data-ko="1-break"]');
check('their kickout after ours logs', (await active()).filter((e) => e.type === 'kickout').length, 3);
// A shot between two of their kickouts clears the guard.
await click(page, '[data-mode="attack"]');
await at(3); await click(page, '[data-field-player="14"]'); await tapPitch(page, 40, 120); await click(page, '[data-attack="wide"]');
await click(page, '[data-mode="theirs"]');
await at(4); await tapPitch(page, 40, 70); await click(page, '[data-ko="0-clean"]');
check('kickout after a shot logs first time', (await active()).filter((e) => e.type === 'kickout').length, 4);
// Wrong-end spots
await click(page, '[data-mode="attack"]');
await at(5); await click(page, '[data-field-player="14"]'); await tapPitch(page, 20, 30); await click(page, '[data-attack="point"]');
let ev = (await active()).at(-1);
check('our shot in own half flipped', [Math.round(ev.x), Math.round(ev.y)], [65, 110]);
check('banner says moved', (await page.locator('#liveMsg').innerText()).includes('moved'), true);
await at(6); await click(page, '[data-field-player="14"]'); await tapPitch(page, 40, 60); await click(page, '[data-attack="turnover"]');
ev = (await active()).at(-1);
check('attack turnover spot left alone', [Math.round(ev.x), Math.round(ev.y)], [40, 60]);
await click(page, '[data-mode="oppshot"]');
await at(7); await tapPitch(page, 26.6, 124.4); await click(page, '[data-oppshot="point"]');
ev = (await active()).at(-1);
check('their shot at wrong end flipped', [Math.round(ev.x), Math.round(ev.y)], [58, 16]);
await at(8); await tapPitch(page, 40, 14); await click(page, '[data-oppshot="wide"]');
ev = (await active()).at(-1);
check('their normal shot left alone', [Math.round(ev.x), Math.round(ev.y)], [40, 14]);
check('no page errors', errors.filter((e) => !e.includes('Offline copy not installed')), []); // service workers are blocked in tests
await browser.close();
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
