import { createServer } from 'node:http';
import { readFile, readdir, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { join, extname, dirname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestFile, ingestText, ingestUrl } from './ingest.js';
import { MOST_WORDS, quickly, summarize, targets } from './summarize.js';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, '..', 'public');
const DATA = process.env.THREADCOUNT_DATA || join(here, '..', 'data');
const PORT = Number(process.env.PORT || 4327);
const MODEL = process.env.THREADCOUNT_MODEL || undefined;
const EFFORT = process.env.THREADCOUNT_EFFORT || undefined;
const MOST_BYTES = 40e6;

const engineName = process.env.THREADCOUNT_ENGINE || (process.env.ANTHROPIC_API_KEY ? 'api' : 'cli');
if (!['api', 'cli', 'fake'].includes(engineName)) throw new Error(`THREADCOUNT_ENGINE must be api, cli or fake, not ${engineName}`);
const { run } = await import(`./engines/${engineName}.js`);
const engine = { run: (opts) => run({ ...opts, model: MODEL, effort: EFFORT }) };

// word counts are asked for often and wanted soon, so a smaller model writes them
const SMALL = process.env.THREADCOUNT_SMALL || 'claude-haiku-5-5';
const local = SMALL.startsWith('ollama:');
const small = SMALL === 'off' ? null : {
  run: local
    ? await import('./engines/ollama.js').then((m) => (opts) => m.run({ ...opts, model: SMALL.slice(7) }))
    : (opts) => run({ ...opts, model: SMALL, effort: 'low' }),
};
// characters of source it is given at once
const SMALL_CHARS = Number(process.env.THREADCOUNT_SMALL_CHARS || (local ? 24000 : 400000));

await mkdir(DATA, { recursive: true });

// one live object per doc, so levels written at once never overwrite each other
const docs = new Map();
for (const f of await readdir(DATA)) {
  if (!f.endsWith('.json')) continue;
  try { const d = JSON.parse(await readFile(join(DATA, f), 'utf8')); docs.set(d.id, d); } catch (err) { console.error(`skipped ${f}: ${err.message}`); }
}

const saving = new Map();
function save(doc) {
  const next = (saving.get(doc.id) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const path = join(DATA, `${doc.id}.json`);
    await writeFile(`${path}.tmp`, JSON.stringify(doc));
    await rename(`${path}.tmp`, path);
  });
  saving.set(doc.id, next);
  return next;
}

class Bad extends Error {}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function bytesOf(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MOST_BYTES) throw new Bad('That source is over 40 MB.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function jsonOf(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Bad('Expected JSON.');
  try { return JSON.parse(await bytesOf(req)); } catch (err) { throw err instanceof Bad ? err : new Bad('Unreadable JSON.'); }
}

const view = ({ digest, ...doc }) => ({ ...doc, targets: targets(doc.words), mostWords: Math.min(MOST_WORDS, Math.floor(doc.words * 0.6)) });

async function add(res, getting) {
  let doc;
  try { doc = await getting; } catch (err) { throw new Bad(err.message); }
  if (!docs.has(doc.id)) { docs.set(doc.id, doc); await save(doc); }
  send(res, 201, view(docs.get(doc.id)));
}

// `${doc}/${keys}` -> { promise, waiters, controller }
const writing = new Map();

function specsFor(doc, body) {
  const t = targets(doc.words);
  if (body.words !== undefined) {
    const n = Math.round(Number(body.words));
    if (!(n >= 10 && n <= view(doc).mostWords)) throw new Bad(`This source can be rewritten at 10 to ${view(doc).mostWords} words.`);
    return [{ key: `w${n}`, target: n }];
  }
  return ['tldr', 'nenm'].filter((k) => t[k]).map((key) => ({ key, target: t[key] }));
}

async function writeLevels(req, res, doc) {
  const specs = specsFor(doc, await jsonOf(req)).filter((s) => !doc.levels[s.key]);
  if (specs.length) {
    const id = `${doc.id}/${specs.map((s) => s.key)}`;
    let job = writing.get(id);
    if (!job) {
      const controller = new AbortController();
      const ctx = { signal: controller.signal, onCost: (c) => { doc.costUsd += c; } };
      const quick = small && specs.length === 1 && specs[0].key[0] === 'w';
      const promise = (quick ? quickly(doc, specs[0], { ...ctx, engine: small, most: SMALL_CHARS, width: local ? 2 : 10 }) : summarize(doc, specs, { ...ctx, engine }))
        .then((levels) => { Object.assign(doc.levels, levels); })
        .finally(async () => { if (writing.get(id) === job) writing.delete(id); if (docs.has(doc.id)) await save(doc); });
      job = { promise, controller, waiters: 0 };
      writing.set(id, job);
    }
    job.waiters++;
    // the last reader to leave stops the work
    res.on('close', () => {
      if (--job.waiters || res.writableFinished) return;
      if (writing.get(id) === job) writing.delete(id);
      job.controller.abort();
    });
    await job.promise;
  }
  send(res, 200, { levels: doc.levels, costUsd: doc.costUsd });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

async function handle(req, res) {
  // only this machine's own pages may ask: other sites could spend tokens or read the library
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(res, 403, { error: 'wrong host' });
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return send(res, 403, { error: 'wrong origin' });
  const url = new URL(req.url, 'http://x');
  const at = `${req.method} ${url.pathname}`;

  if (at === 'GET /api/docs') {
    return send(res, 200, {
      engine: engineName,
      docs: [...docs.values()].sort((a, b) => b.createdAt - a.createdAt)
        .map(({ id, title, author, words, levels }) => ({ id, title, author, words, tldr: levels.tldr?.paragraphs[0][0].text ?? '' })),
    });
  }
  if (at === 'POST /api/docs') {
    const { url: from, text, title } = await jsonOf(req);
    if (typeof from === 'string' && from.trim()) return add(res, ingestUrl(from.trim()));
    if (typeof text === 'string' && text.trim()) return add(res, ingestText(text, title));
    throw new Bad('Give me a link, some text or a file.');
  }
  if (at === 'POST /api/files') return add(res, ingestFile(url.searchParams.get('name') ?? '', await bytesOf(req)));

  const m = url.pathname.match(/^\/api\/docs\/(\w+)(\/levels)?$/);
  if (m) {
    const doc = docs.get(m[1]);
    if (!doc) return send(res, 404, { error: 'That source is not in the library.' });
    if (req.method === 'POST' && m[2]) return writeLevels(req, res, doc);
    if (req.method === 'GET' && !m[2]) return send(res, 200, view(doc));
    if (req.method === 'DELETE' && !m[2]) {
      docs.delete(doc.id);
      await saving.get(doc.id)?.catch(() => {});
      await unlink(join(DATA, `${doc.id}.json`)).catch(() => {});
      return send(res, 200, { ok: true });
    }
  }
  if (req.method !== 'GET' || url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });

  const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(PUBLIC + sep)) return send(res, 404, { error: 'not found' });
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { send(res, 404, { error: 'not found' }); }
}

createServer((req, res) => handle(req, res).catch((err) => {
  if (res.headersSent || res.destroyed) return;
  if (!(err instanceof Bad) && err.message !== 'cancelled') console.error(err);
  send(res, err instanceof Bad ? 400 : 500, { error: err.message });
})).listen(PORT, '127.0.0.1', () => console.log(`threadcount → http://localhost:${PORT}  (engine: ${engineName}, word counts: ${small ? SMALL : 'same'})`));
