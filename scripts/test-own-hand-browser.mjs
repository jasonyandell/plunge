/** You can always see your own hand. Seven aces, a four is led, so only the 4-1 can be played: all seven must
 * still show, whatever the hints and highlighting switches say. Run after a build.
 *   node scripts/test-own-hand-browser.mjs           Chromium
 *   ENGINE=webkit node scripts/test-own-hand-browser.mjs */
import * as engines from 'playwright';
import { readFile, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const save = JSON.parse(await readFile('tests/fixtures/all-aces-four-led.json', 'utf8'));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  try { const body = await readFile(resolve('dist', path === '/' ? 'index.html' : path.slice(1))); res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? (path === '/' ? 'text/html' : 'application/octet-stream') }).end(body); }
  catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const deadline = setTimeout(() => { console.error('Own hand check exceeded 60 seconds'); process.exit(1); }, 60000);
const out = await mkdtemp(join(tmpdir(), 'plunge-own-hand-')), engine = process.env.ENGINE ?? 'chromium';
const browser = await engines[engine].launch();
try {
  for (const showHints of [true, false]) for (const highlightPlayable of [true, false]) {
    const name = `hints ${showHints ? 'on' : 'off'}, highlighting ${highlightPlayable ? 'on' : 'off'}`;
    const ctx = await browser.newContext({ viewport: { width: 402, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(s => { if (!localStorage.getItem('plunge:save:v1')) localStorage.setItem('plunge:save:v1', s); },
      JSON.stringify({ ...save, settings: { ...save.settings, showHints, highlightPlayable } }));
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.locator('[data-entry="resume"]').click();
    const hand = page.getByLabel('Your hand', { exact: true }), tiles = hand.locator('.dom');
    await tiles.first().waitFor(); await page.waitForTimeout(400);
    assert.equal(await tiles.count(), 7, name);
    for (const t of await tiles.evaluateAll(all => all.map(el => {
      const r = el.getBoundingClientRect(), box = getComputedStyle(el), svg = getComputedStyle(el.querySelector('svg'));
      return { label: el.getAttribute('aria-label'), opacity: box.opacity, filter: box.filter, svgOpacity: svg.opacity, visible: box.visibility,
        onScreen: r.width > 40 && r.height > 20 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
    }))) assert.deepEqual({ ...t, label: '' }, { label: '', opacity: '1', filter: 'none', svgOpacity: '1', visible: 'visible', onScreen: true }, `${name}: ${t.label}`);
    assert.equal(await hand.locator('.dom-illegal').count(), highlightPlayable ? 6 : 0, name);
    assert.equal(await hand.locator('.dom-legal').count(), highlightPlayable ? 1 : 0, name);
    assert.equal(await page.getByRole('button', { name: 'Get a hint', exact: true }).count(), showHints ? 1 : 0, name);
    await page.screenshot({ path: join(out, `${engine}-hints-${showHints}-highlight-${highlightPlayable}.png`) });
    if (!highlightPlayable) {
      await hand.getByRole('button', { name: 'three-one', exact: true }).click();
      await page.getByText('You must follow suit when you can.').waitFor();
      assert.equal(await tiles.count(), 7, name);
    }
    // The menu turns each switch on its own, and the hand follows at once.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const hints = page.getByRole('switch', { name: 'Show hints' }), marks = page.getByRole('switch', { name: 'Highlight playable dominoes' });
    await marks.click();
    assert.equal(await marks.getAttribute('aria-checked'), String(!highlightPlayable));
    assert.equal(await hints.getAttribute('aria-checked'), String(showHints));
    if (showHints && highlightPlayable) await page.screenshot({ path: join(out, `${engine}-menu.png`) });
    await page.getByRole('button', { name: 'Keep playing', exact: true }).click();
    assert.equal(await hand.locator('.dom-illegal').count(), highlightPlayable ? 0 : 6, name);
    await hand.getByRole('button', { name: /^four-one/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.hand > .dom').length === 6);
    await ctx.close(); console.log('OK', engine, name);
  }
  console.log(out);
} finally { clearTimeout(deadline); await browser.close(); server.close(); }
