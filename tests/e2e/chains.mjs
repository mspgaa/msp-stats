// Attack chains (2026-12-17): start of each attack worked out from the log.
// Checks the setup toggle link to turnovers, the stats table, the event list
// labels, no scrolling, and the PDF page.
import { open, setupMatch, click, tapPitch, MIN } from './lib.mjs';
import { execSync } from 'node:child_process';
const { browser, page, errors } = await open();
const fails = [];
const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`); if (!ok) fails.push(what); };

// Setup: ticking chains ticks turnovers; unticking turnovers unticks chains.
await click(page, '#goNew'); await page.waitForSelector('#setup:not([hidden])');
const box = (id) => page.locator(`[data-module="${id}"]`);
if (await box('turnovers').isChecked()) await box('turnovers').click({ force: true });
await box('attack_chains').click({ force: true });
check('chains ticks turnovers', await box('turnovers').isChecked(), true);
await box('turnovers').click({ force: true });
check('turnovers off unticks chains', await box('attack_chains').isChecked(), false);
await page.goto('http://localhost:8000/'); await page.waitForSelector('#home:not([hidden])');
await setupMatch(page, { chains: true });
await page.screenshot({ path: '/tmp/chains-setup.png' });

let el = 0; const at = async (m) => { await page.clock.fastForward(m * MIN - el); el = m * MIN; };
const shot = async (p, out, x = 40, y = 120) => { await click(page, `[data-field-player="${p}"]`); if (out !== 'turnover') await tapPitch(page, x, y); await click(page, `[data-attack="${out}"]`); };
const to = async (kind, p) => { await click(page, `[data-field-player="${p}"]`); await click(page, `[data-to="${kind}"]`); };
const ko = async (team, we, contest, x, y) => { await click(page, `[data-mode="${team}"]`); await tapPitch(page, x, y); await click(page, `[data-ko="${we ? 1 : 0}-${contest}"]`); await click(page, '[data-mode="attack"]'); };

await click(page, '#clockToggle');
check('throw-in buttons when the half starts', await page.locator('[data-throw-in]').count(), 2);
await page.screenshot({ path: '/tmp/chains-throwin.png' });
await at(0.2); await click(page, '[data-throw-in="won"]');
check('throw-in buttons gone after a tap', await page.locator('[data-throw-in]').count(), 0);
check('last event: throw-in won', (await page.locator('.strip .last b').innerText()).includes('Throw-in · MSP won'), true);
await at(1); await shot(14, 'wide');               // throw-in -> wide
await at(2); await ko('ours', true, 'clean', 40, 40);
await at(3); await shot(11, 'point');              // our KO kept -> point
await at(4); await ko('theirs', true, 'break', 40, 80);
await at(5); await shot(13, 'goal', 42, 128);      // their KO won -> goal
await at(6); await ko('ours', false, 'break', 40, 50); // lost: nothing pending
await at(7); await to('won', 6);
// The 3 "how" buttons take the timeline's place; the T/O is already logged.
check('how buttons show after T/O won', await page.locator('[data-to-how]').count(), 3);
check('logging buttons still there', await page.locator('[data-attack="point"]').isVisible(), true);
await page.screenshot({ path: '/tmp/chains-how.png' });
await click(page, '[data-to-how="forced"]');
check('how buttons gone after a tap', await page.locator('[data-to-how]').count(), 0);
check('last event says how', (await page.locator('.strip .last b').innerText()).includes('tackle / block'), true);
await at(8); await shot(12, 'turnover');           // turnover won (tackle) -> turnover
await at(8.5); await to('won', 6);                 // skipped: logging carries on
await at(8.7); await shot(9, 'point', 35, 115);    // turnover won (no type) -> point
await at(8.8); await to('won', 7);
await page.clock.fastForward(10500); el += 10500;
check('how buttons time out', await page.locator('[data-to-how]').count(), 0);
await at(8.99); await ko('ours', false, 'clean', 40, 50); // lost: clears the T/O won
await at(9); await shot(15, 'point');              // nothing logged -> start not logged
await at(10); await ko('theirs', true, 'clean', 30, 70);
await at(11); await shot(10, 'point', 30, 110);    // their KO won -> point

await click(page, '#viewToggle'); await page.waitForTimeout(300);
const st = await page.locator('#statsTables').innerText();
const line = (label) => st.split('\n').find((l) => l.startsWith(label))?.replace(/\s+/g, ' ');
check('their KO won 2/2', line('Their kickout won')?.includes('2/2'), true);
check('our KO kept 1/1', line('Our kickout kept')?.includes('1/1'), true);
check('turnover won 1/2', line('Turnover won')?.includes('1/2'), true);
check('tackle / block 0/1', line('Tackle / block')?.includes('0/1'), true);
check('type not tapped 1/1', line('Type not tapped')?.includes('1/1'), true);
check('throw-in 0/1', line('Throw-in')?.includes('0/1'), true);
check('start not logged 1/1', line('Start not logged')?.includes('1/1'), true);
check('stats view does not scroll', await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true);
await page.screenshot({ path: '/tmp/chains-stats.png' });
await click(page, '#viewToggle');

// Event list labels
await click(page, '#openEvents');
const rows = await page.locator('#sheet .ev-row').allInnerTexts();
if (rows.length) {
  check('event list shows the start', rows.some((r) => r.includes('from their kickout won')) && rows.some((r) => r.includes('start not logged')), true);
  await page.screenshot({ path: '/tmp/chains-list.png' });
  await click(page, '#sheet [data-close]');
}

await click(page, '#openExport');
await click(page, '[data-pick-file="full"]'); await page.waitForSelector('[data-save-file]');
const [dl] = await Promise.all([page.waitForEvent('download'), click(page, '[data-save-file]')]);
await dl.saveAs('/tmp/chains-ft.pdf');
const txt = execSync('pdftotext -layout /tmp/chains-ft.pdf -').toString().replace(/ +/g, ' ');
check('PDF has 5 pages', /page 5 of 5/.test(txt), true);
check('PDF attack chains page', /page 3 of 5: Attack chains/.test(txt) && /Their kickout won 2\/2 \(100%\)/.test(txt) && /- Tackle \/ block 0\/1 \(0%\)/.test(txt), true);
const errs = errors.filter((e) => !e.includes('Offline copy not installed'));
console.log(errs);
console.log(fails.length || errs.length ? `${fails.length} FAILED` : 'ALL OK');
await browser.close();
