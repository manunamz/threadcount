// Drives the static demo in Chromium: built as Netlify builds it, served as plain files, with the
// Claude API answered here by the fake engine. Run with `npm run test:e2e`.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { run as fake } from '../src/engines/fake.js';

const PORT = 4398;
const base = `http://localhost:${PORT}`;
const DIST = join(import.meta.dirname, '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const source = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} says a thing that is numbered ${i}. ${'It carries on for a while with plain words so there is something to read. '.repeat(3)}`).join('\n\n');
let server;
let browser;
let page;
const errors = [];
const asked = [];
let keyOk = true;

/** one streamed message, as the API sends it */
function sse(text) {
  const ev = (type, body) => `event: ${type}\ndata: ${JSON.stringify({ type, ...body })}\n\n`;
  return ev('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } })
    + ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
    + ev('content_block_stop', { index: 0 })
    + ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } })
    + ev('message_stop', {});
}

before(async () => {
  execFileSync('node', ['src/static.js'], { cwd: join(import.meta.dirname, '..') });
  server = createServer(async (q, r) => {
    const p = new URL(q.url, base).pathname;
    try {
      const body = await readFile(join(DIST, p === '/' ? 'index.html' : p));
      r.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'text/html' });
      r.end(body);
    } catch { r.writeHead(404); r.end(); }
  }).listen(PORT);
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route('https://api.anthropic.com/**', async (route) => {
    const req = route.request();
    const headers = await req.allHeaders();
    asked.push({ url: req.url(), key: headers.authorization, browser: headers['anthropic-dangerous-direct-browser-access'] });
    const cors = { 'access-control-allow-origin': '*' };
    if (!keyOk) return route.fulfill({ status: 401, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
    if (req.url().includes('/v1/models')) return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }) });
    const body = JSON.parse(req.postData());
    const [src, prompt] = body.messages[0].content;
    const schema = body.output_config?.format?.schema;
    const { data } = await fake({ source: src.text, prompt: prompt.text, schema });
    return route.fulfill({ headers: cors, contentType: 'text/event-stream', body: sse(schema ? JSON.stringify(data) : data) });
  });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
});
after(async () => { await browser?.close(); server?.close(); });

const until = (k) => page.waitForFunction((x) => document.querySelector('#text').dataset.key === x, k);

test('without a key it is the sample library, read only, with the way to the real thing', async () => {
  await page.waitForSelector('#docs li');
  assert.equal(await page.locator('#docs li').count(), 3);
  assert.ok(await page.locator('#banner').isVisible());
  assert.match(await page.getAttribute('#banner', 'href'), /github\.com\/manunamz\/threadcount/);
  assert.ok(await page.locator('#keyForm').isVisible());
  assert.ok(await page.locator('#add').isHidden());
  assert.equal(await page.locator('#docs button').count(), 0);
  assert.equal(asked.length, 0);
});

test('a key the API turns away is said so, and kept nowhere', async () => {
  keyOk = false;
  await page.fill('#key', 'sk-ant-wrong');
  await page.click('#keySubmit');
  await page.waitForSelector('#keyMsg.bad');
  assert.match(await page.textContent('#keyMsg'), /not accepted/);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('threadcount-key') ?? localStorage.getItem('threadcount-key')), null);
  keyOk = true;
  asked.length = 0;
});

test('with a key, pasted text is read and written in the browser, straight to the API', async () => {
  await page.fill('#key', 'sk-ant-test');
  await page.click('#keySubmit');
  await page.waitForSelector('#add', { state: 'visible' });
  assert.ok(await page.locator('#keyForm').isHidden());
  await page.fill('#input', source);
  await page.click('#submit');
  await until('tldr');
  assert.ok(await page.locator('#banner').isHidden());
  const calls = asked.filter((a) => a.url.includes('/v1/messages'));
  assert.ok(calls.length >= 1);
  assert.ok(asked.every((a) => a.key === 'Bearer sk-ant-test' && a.browser === 'true'));
});

test('any word count is written with the key', async () => {
  await page.click('#count');
  await page.fill('#want', '120');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /^w\d/.test(document.querySelector('#text').dataset.key), null, { timeout: 10000 });
});

test('files are read in the browser: HTML through Readability, and PDF', async () => {
  await page.goto(`${base}/#`);
  await page.waitForSelector('#add', { state: 'visible' });
  const para = (i) => `<p>Section ${i} of the page explains one idea in plain words, and then explains it again so there is enough here for Readability to keep it.</p>`;
  const html = `<!doctype html><html><head><title>A page</title></head><body><nav>Home</nav><article><h1>A page about things</h1>${Array.from({ length: 12 }, (_, i) => para(i)).join('')}</article></body></html>`;
  await page.setInputFiles('#file', { name: 'page.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await until('tldr');
  assert.equal(await page.textContent('#title'), 'A page');
  await page.goto(`${base}/#`);
  await page.waitForSelector('#add', { state: 'visible' });
  await page.setInputFiles('#file', { name: 'tiny.pdf', mimeType: 'application/pdf', buffer: pdf('A short paper about reading at any length, with enough words in it to count.') });
  await page.waitForFunction(() => document.querySelector('#text').textContent.includes('A short paper'), null, { timeout: 15000 });
});

/** a one-page PDF with a line of text */
function pdf(line) {
  const parts = ['%PDF-1.4\n'];
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(parts.join('').length); parts.push(`${i + 1} 0 obj\n${o}\nendobj\n`); });
  const xref = parts.join('').length;
  parts.push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  parts.push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.from(parts.join(''));
}

test('the library keeps what was opened, beside the samples, and the key lasts the session', async () => {
  await page.reload();
  await page.goto(`${base}/#`);
  await page.waitForSelector('#docs li:nth-child(6)');
  assert.equal(await page.locator('#docs li').count(), 6);
  assert.equal(await page.locator('#docs li button').count(), 3);
  assert.ok(await page.locator('#keyed').isVisible());
});

test('forgetting the key brings the demo back as it was', async () => {
  await page.click('#keyForget');
  await page.waitForSelector('#keyForm', { state: 'visible' });
  assert.equal(await page.locator('#docs li').count(), 3);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('threadcount-key')), null);
  assert.deepEqual(errors, []);
});
