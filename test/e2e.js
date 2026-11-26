// Drives the reader in Chromium on the fake engine. Run with `npm run test:e2e`.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const PORT = 4399;
const base = `http://localhost:${PORT}`;
const data = mkdtempSync(join(tmpdir(), 'threadcount-e2e-'));
const SHOTS = process.env.SHOTS;
const source = Array.from({ length: 80 }, (_, i) => `Paragraph ${i} says a thing that is numbered ${i}. ${'It carries on for a while with plain words so there is something to scroll past. '.repeat(3)}`).join('\n\n');
let server;
let browser;
let page;
const errors = [];

before(async () => {
  server = spawn('node', ['src/server.js'], { env: { ...process.env, PORT, THREADCOUNT_ENGINE: 'fake', THREADCOUNT_DATA: data, THREADCOUNT_FAKE_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => server.stdout.once('data', r));
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.fill('#input', source);
  await page.click('#submit');
});
after(async () => { await browser?.close(); server?.kill(); rmSync(data, { recursive: true, force: true }); });

const key = () => page.getAttribute('#text', 'data-key');
const until = (k) => page.waitForFunction((x) => document.querySelector('#text').dataset.key === x, k);
const block = () => page.evaluate(() => Number(document.querySelector('.here')?.dataset.block));

test('the source reads at once, then tldr takes over', async () => {
  await page.waitForSelector('[data-block="79"]');
  assert.equal(await key(), 'fidr');
  await until('tldr');
  assert.equal(await page.locator('.s').count(), 1);
});

test('a sentence leads to its passage, and zooming out and in returns', async () => {
  await page.keyboard.press('2');
  const s = page.locator('.s').nth(4);
  const word = (await s.textContent()).split(' ')[1];
  await s.click();
  assert.equal(await key(), 'fidr');
  const at = await block();
  assert.equal(String(at), word);
  assert.ok(await page.evaluate(() => { const r = document.querySelector('.here').getBoundingClientRect(); return r.top >= 56 && r.top < innerHeight; }));
  await page.mouse.move(700, 320);
  for (const k of ['-', '-', '+', '+']) await page.keyboard.press(k);
  assert.equal(await key(), 'fidr');
  assert.equal(await block(), at);
});

test('scrolled elsewhere, zooming out marks the sentence nearest', async () => {
  await page.evaluate(() => { const e = document.querySelector('[data-block="70"]'); scrollTo(0, scrollY + e.getBoundingClientRect().top - 300); });
  await page.keyboard.press('2');
  const text = await page.textContent('.here');
  assert.ok(Number(text.split(' ')[1]) > 60, text);
});

test('ctrl scroll moves one stop per flick', async () => {
  await page.mouse.move(700, 300);
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -40);
  await page.keyboard.up('Control');
  await until('fidr');
});

const morphing = () => page.evaluate(() => document.querySelector('article').classList.contains('morph'));
const rested = () => page.waitForFunction(() => document.querySelector('#stage').hidden && !document.querySelector('#swatch').classList.contains('on') && !document.querySelector('article').classList.contains('morph'));

const drag = async (words) => {
  const r = await page.locator('.track').boundingBox();
  const p = await page.evaluate(async (n) => (await import('/zoom.js')).scale(Number(document.querySelector('#gauge').getAttribute('aria-valuemax'))).at(n), words);
  const flat = r.width > r.height;
  const to = flat ? [r.x + r.width * p, r.y + 5] : [r.x + 20, r.y + r.height * p];
  await page.mouse.move(flat ? r.x : r.x + 20, flat ? r.y + 5 : r.y);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
};

test('the gauge writes a level at a word count, once', async () => {
  let asked = 0;
  page.on('request', (q) => { if (q.url().endsWith('/levels')) asked++; });
  await drag(600);
  await page.waitForFunction(() => /^w\d/.test(document.querySelector('#text').dataset.key));
  const words = Number((await page.textContent('.thumb output')).replace(/\D/g, ''));
  assert.ok(Math.abs(words - 600) < 60, String(words));
  await page.keyboard.press('3');
  await drag(600);
  assert.match(await key(), /^w\d/);
  assert.equal(asked, 1);
});

test('let go, the text stays at that length, and other touches do not lose it', async () => {
  await page.keyboard.press('2');
  await rested();
  await drag(250);
  assert.match(await key(), /^d2[45]\d$/);
  const n = (await page.innerText('#text')).split(/\s+/).length;
  assert.ok(Math.abs(n - 250) < 40, String(n));
  await page.mouse.wheel(0, 60);
  await page.waitForFunction(() => /^w2[45]\d$/.test(document.querySelector('#text').dataset.key));
  await page.waitForSelector('#status', { state: 'hidden' });
  // gone elsewhere meanwhile: it is kept, and nobody is pulled back
  await drag(420);
  const at = await key();
  assert.match(at, /^d4[12]\d$/);
  await page.keyboard.press('2');
  await page.waitForSelector('#status', { state: 'hidden' });
  assert.equal(await key(), 'nenm');
  await drag(420);
  assert.equal(await key(), at.replace('d', 'w'));
  // a second thought before the first is written
  await drag(800);
  await drag(330);
  await page.waitForFunction(() => /^w3[23]\d$/.test(document.querySelector('#text').dataset.key));
});

test('the text follows the gauge at every count on the way', async () => {
  await page.keyboard.press('3');
  await rested();
  const r = await page.locator('.track').boundingBox();
  await page.mouse.move(r.x + 20, r.y + r.height * 0.98);
  await page.mouse.down();
  await page.waitForTimeout(600);
  const seen = new Set();
  for (const p of [0.93, 0.8, 0.68, 0.58, 0.45]) {
    await page.mouse.move(r.x + 20, r.y + r.height * p);
    await page.waitForTimeout(220);
    const held = Number((await page.textContent('.thumb output')).replace(/\D/g, ''));
    const words = (await page.innerText('#text')).split(/\s+/).length;
    assert.ok(Math.abs(words - held) / held < 0.15, `${held}: ${words}`);
    seen.add(words);
  }
  assert.equal(seen.size, 5);
  await page.keyboard.press('Escape');
  assert.equal(await key(), 'fidr');
  await page.mouse.up();
  await rested();
  assert.equal(await key(), 'fidr');
});

test('a count can be typed, and past the longest rewrite it stays lifted', async () => {
  await page.keyboard.press('w');
  await page.keyboard.type('222');
  await page.keyboard.press('Enter');
  assert.equal(await key(), 'd222');
  await until('w222');
  await page.keyboard.press('w');
  await page.keyboard.type('3200');
  await page.keyboard.press('Enter');
  assert.equal(await key(), 'd3200');
  await page.waitForTimeout(600);
  assert.equal(await key(), 'd3200');
  await page.reload();
  await until('d3200');
  await page.keyboard.press('2');
  await rested();
});

const smallest = () => page.evaluate(async () => {
  const seen = (await import('/lens.js')).small();
  return seen && { size: Math.min(...seen.words.map((w) => w.size)), low: Math.max(...seen.words.map((w) => w.y)), words: seen.words.length };
});

test('a long text lies whole and small on the swatch until it is let go', async () => {
  await page.keyboard.press('2');
  await rested();
  const r = await page.locator('.track').boundingBox();
  const at = (p) => page.mouse.move(r.x + 20, r.y + r.height * p);
  await at(0.3);
  await page.mouse.down();
  const sizes = [];
  const widths = new Set();
  for (const p of [0.97, 0.8, 0.65]) {
    await at(p);
    await page.waitForTimeout(500);
    const held = Number((await page.textContent('.thumb output')).replace(/\D/g, ''));
    const seen = await smallest();
    assert.ok(seen.low < 800, `${held} ends at ${seen.low}`);
    assert.ok(Math.abs(seen.words - held) / held < 0.2, `${held}: ${seen.words}`);
    sizes.push(seen.size);
    widths.add(await page.evaluate(() => document.querySelector('#swatch').offsetWidth));
  }
  assert.equal(widths.size, 1, [...widths].join());
  assert.ok(sizes[0] < 6 && sizes[0] < sizes[1] && sizes[1] < sizes[2], String(sizes));
  await page.mouse.up();
  await rested();
  assert.equal(await smallest(), null);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#text')).fontSize), '18.4px');
  // a press and no drag shows the length of what is being read, and comes back to the same place
  await page.keyboard.press('3');
  await rested();
  const top = await page.evaluate(() => scrollY);
  await at(1);
  await page.mouse.down();
  await page.waitForTimeout(100);
  assert.ok((await smallest()).size < 6);
  await page.mouse.up();
  await rested();
  assert.equal(await key(), 'fidr');
  assert.equal(await page.evaluate(() => scrollY), top);
});

test('from a long text, all of it comes into sight before its length changes', async () => {
  await page.keyboard.press('3');
  await rested();
  const r = await page.locator('.track').boundingBox();
  await page.mouse.move(r.x + 20, r.y + r.height * 0.4);
  await page.mouse.down();
  await page.waitForTimeout(150);
  assert.equal(await key(), 'fidr');
  assert.ok((await smallest()).words > 3000);
  await page.waitForFunction(() => document.querySelector('#text').dataset.key[0] === 'd');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await rested();
  // a click too quick for that still shows it
  await page.keyboard.press('2');
  assert.ok((await smallest()).words > 3000);
  await page.waitForTimeout(300);
  assert.ok(await morphing());
  await rested();
  assert.equal(await key(), 'nenm');
});

test('a text that fits stands in the middle of the window, and grows up and down from there', async () => {
  const box = () => page.evaluate(() => { const top = document.querySelector('.head').getBoundingClientRect().top; const { bottom } = document.querySelector('#text').getBoundingClientRect(); return { h: bottom - top, mid: (top + bottom) / 2 }; });
  const mids = [];
  for (const n of ['12', '45', '90']) {
    await page.keyboard.press('w');
    await page.keyboard.type(n);
    await page.keyboard.press('Enter');
    mids.push(await box());
    await page.keyboard.press('Escape');
    await rested();
  }
  assert.ok(mids[0].h < mids[1].h && mids[1].h < mids[2].h, JSON.stringify(mids));
  for (const m of mids) assert.ok(Math.abs(m.mid - (78 + 784) / 2) < 2, JSON.stringify(mids));
  await page.keyboard.press('2');
  await rested();
});

test('escape cancels the writing, and the lifted text stays', async () => {
  await page.keyboard.press('3');
  await drag(300);
  await page.waitForSelector('#swatch', { state: 'visible' });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#swatch', { state: 'hidden' });
  await page.waitForSelector('#status', { state: 'hidden' });
  assert.match(await key(), /^d(29|30)\d$/);
});

test('the address brings back the level and place', async () => {
  await page.keyboard.press('2');
  await page.locator('.s').nth(6).click();
  const at = await block();
  await page.reload();
  await page.waitForSelector('.here');
  assert.equal(await block(), at);
});

test('a button press plays the transformation, and scrolling ends it', async () => {
  await rested();
  await page.click('[data-key="tldr"]');
  assert.ok(await morphing());
  assert.equal(await key(), 'tldr');
  await rested();
  await page.keyboard.press('3');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  assert.ok(await morphing());
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 200);
  await page.waitForFunction(() => !document.querySelector('article').classList.contains('morph'), null, { timeout: 400 });
});

test('resting on a sentence shows its source', async () => {
  await page.keyboard.press('2');
  await rested();
  await page.mouse.move(5, 5);
  await page.evaluate(() => scrollTo(0, 0));
  const s = page.locator('.s').nth(2);
  await s.hover();
  await page.waitForSelector('#peek', { state: 'visible' });
  const n = (await s.textContent()).split(' ')[1];
  assert.match(await page.textContent('#peek q'), new RegExp(`^Paragraph ${n} `));
  await page.mouse.move(5, 5);
  await page.waitForSelector('#peek', { state: 'hidden' });
});

test('the map leads to a place in the source', async () => {
  const r = await page.locator('#map').boundingBox();
  await page.mouse.click(r.x + r.width / 2, r.y + r.height * 0.5);
  assert.equal(await key(), 'fidr');
  assert.ok(Math.abs((await block()) - 40) < 3, String(await block()));
  await rested();
});

test('help opens and its keys do not zoom', async () => {
  await page.keyboard.press('?');
  assert.ok(await page.isVisible('#help'));
  await page.keyboard.press('1');
  assert.equal(await key(), 'fidr');
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('#help')));
});

test('with reduced motion nothing plays', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('1');
  assert.ok(!(await morphing()));
  await page.emulateMedia({ reducedMotion: null });
});

test('phone: nothing spills sideways and the gauge still works', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const k of ['1', '2', '3']) {
    await page.keyboard.press(k);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), k);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `phone-${k}.png`) });
  }
  await drag(900);
  await page.waitForFunction(() => /^w\d/.test(document.querySelector('#text').dataset.key));
});

test('pasted markup is text, and other sites are turned away', async () => {
  const post = (body, headers = {}) => fetch(`${base}/api/docs`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const doc = await (await post({ text: '<img src=x onerror="window.pwned=1"> hello' })).json();
  await page.goto(`${base}/#${doc.id}`);
  await page.reload();
  await page.waitForSelector('[data-block="0"]');
  assert.equal(await page.locator('#text img').count(), 0);
  assert.equal((await post({ text: 'x' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);
  assert.deepEqual(errors, []);
});
