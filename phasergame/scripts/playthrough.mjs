/**
 * Plays a full game through the real interface in a headless browser.
 *
 *   npm run build && npm run preview -- --port 5190 &
 *   npm run playthrough -- --url http://localhost:5190/ --size 1280x720 --mode first|new --out shots/
 *
 * More options: --humans 2 (seats played by hand), --rivals 2 (computer seats), --chits 7,
 * --prefer merge|found (which chits the script likes best), --pace Normal, --limit seconds.
 *
 * It fails when a console error appears, when neither placing nor discarding is offered, or when the
 * final ranking is not reached. Set CHROMIUM to use another browser than /usr/bin/chromium.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const url = arg('url', 'http://localhost:5174/');
const [width, height] = arg('size', '1280x720').split('x').map(Number);
const mode = arg('mode', 'new');
const out = arg('out', null);
const pace = arg('pace', 'Instant');
const humans = Number(arg('humans', '1'));
const rivals = Number(arg('rivals', '3'));
const chits = arg('chits', null);
const likes = arg('prefer', 'merge') === 'found' ? ['found', 'lone', 'grow', 'merge'] : ['merge', 'found', 'grow', 'lone'];
const limit = Number(arg('limit', '240')) * 1000;
if (out) mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.stack));
await page.goto(url);
await page.waitForSelector('body.ready');
await page.waitForTimeout(1200);

const taken = new Set();
const once = async (name, settle = 500) => {
  if (!out || taken.has(name)) return;
  taken.add(name);
  await page.waitForTimeout(settle);
  await page.screenshot({ path: `${out}/${name}-${height}.png` });
};
const state = () =>
  page.evaluate(() => {
    const app = window.oilBaron;
    const s = app.state;
    return {
      dialog: document.querySelector('.dlg h2')?.textContent ?? null,
      waiting: app.waiting,
      phase: s?.phase,
      ai: s?.players[s.activePlayerIndex].isAi,
      empty: s?.phase === 'place_tile' && s.players[s.activePlayerIndex].hand.length === 0,
      companies: s ? Object.values(s.companies).filter((c) => c.isActive).length : 0,
    };
  });
const click = async (sel) => {
  await page.click(sel, { timeout: 30000 });
  await page.waitForTimeout(40);
};
const has = async (sel) => (await page.locator(sel).count()) > 0;

await once('title');
if (mode === 'first') await click('text=First game');
else {
  await click('text=New game');
  await once('new-game');
  for (let i = 0; i < 6; i++) await click(`.ng-p li:nth-child(${i + 1}) .seg >> text=${i < humans ? 'Human' : i < humans + rivals ? (i % 2 ? 'Smart' : 'Dumb') : 'None'}`);
  if (chits) await page.fill('#o-chits', chits);
  await click('#ng-start');
}
await page.waitForSelector('.game');
await page.waitForTimeout(700);
if (await has('.handover')) {
  await once('next-player');
  await click('.dlg .btn.primary');
}
if (pace !== 'Normal') await click(`.top .seg >> text=${pace}`);

const start = Date.now();
let turns = 0;
let finished = false;
let problem = null;
let ownDisposals = 0;
let darkTurns = 0;

while (!finished && !problem && Date.now() - start < limit) {
  const s = await state();
  if (s.dialog === 'The game is over') {
    await once('game-over');
    await click('.dlg .btn.primary');
    await page.waitForSelector('.finale');
    await once('final-ranking', 2600);
    finished = true;
  } else if (s.dialog?.includes('Found a company')) {
    await once('founding');
    const n = await page.locator('.card').count();
    await click(`.card:nth-child(${1 + (turns % n)})`);
  } else if (s.dialog === 'Merger') {
    await once('merger', 1500);
    await click('.merger .btn.primary');
  } else if (s.dialog?.includes('old shares')) {
    ownDisposals++;
    await once('old-shares');
    await click('.dispose .btn.primary');
  } else if (s.dialog === 'Next player') {
    await once('next-player');
    await click('.dlg .btn.primary');
  } else if (s.dialog) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(50);
  } else if (!s.waiting || s.ai) {
    if (pace === 'Normal' && s.ai && turns >= 4) await once('rival-turn', 0);
    await page.waitForTimeout(40);
  } else if (s.empty) {
    await once('no-chits');
    await click('#b-end');
  } else if (s.phase === 'place_tile') {
    if (mode === 'first' && turns < 4) await once(`lesson-${turns + 1}`, 1800);
    const kinds = ['.chit.glow', ...likes.map((k) => `.chit.${k}`)];
    let sel = null;
    for (const k of kinds) if (!sel && (await has(k))) sel = `${k} >> nth=0`;
    if (sel) {
      await click(sel);
      if (await has('.forecast .wide')) await once('merger-forecast', 1700);
      if (turns === 9) await once('early-field', 1700);
      if (turns === 19) await once('late-field', 1700);
      await click('#b-place');
      turns++;
    } else {
      darkTurns++;
      await once('dark-chits', 1700);
      await click('.chit.blocked >> nth=0');
      await once('dark-chit-chosen');
      if (await page.isEnabled('#b-discard')) {
        await click('#b-discard');
        turns++;
      } else problem = 'neither placing nor discarding is offered';
    }
  } else if (s.phase === 'buy_shares') {
    if (s.companies && (turns % 2 === 0 || (await has('.co.glow')))) {
      await click('#b-trade2');
      if (await has('.quick .btn')) {
        const amounts = page.locator('.quick .btn');
        await amounts.nth(Math.max(0, (await amounts.count()) - 2)).click();
        if (s.companies > 2) await once('share-market');
        await click('#trade-go');
        await page.waitForFunction(() => window.oilBaron.waiting);
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(40);
    }
    if (s.companies > 3 && turns > 10) await once('trading', 900);
    await click('#b-end');
  }
}
await browser.close();
const secs = Math.round((Date.now() - start) / 1000);
if (!finished && !problem) problem = `no final ranking after ${secs}s`;
console.log(`${mode} ${width}x${height}: ${finished ? 'reached the final ranking' : 'NOT finished'} after ${turns} own turns, ${secs}s, ${ownDisposals} mergers with own shares, ${darkTurns} turns with only dark chits, ${errors.length} console errors`);
if (problem) console.error(problem);
errors.forEach((e) => console.error(e));
process.exit(problem || errors.length ? 1 : 0);
