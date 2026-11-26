// The library in a visitor's own browser, for the static demo once they give it an Anthropic API key.
// It answers the reader's requests the way the server does, with the built-in samples alongside;
// the build bundles it, and the ingest code with it, into dist/local.js.
import Anthropic from '@anthropic-ai/sdk';
import { engine } from './engines/claude.js';
import { ingestFile, ingestText, ingestUrl } from './ingest.js';
import { MOST_WORDS, quickly, summarize, targets } from './summarize.js';
import { shelf, view } from './views.js';

let run = null;

/** use this key from now on; turned away if the API does not take it */
export async function connect(key) {
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  try {
    await client.models.list({ limit: 1 });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('That key was not accepted. Check it and try again.');
    if (err instanceof Anthropic.APIConnectionError) throw new Error('Could not reach api.anthropic.com. Check your connection.');
    throw err;
  }
  run = engine(client);
}

// tldr and nenm with the main model, word counts with the small one, as the server does by default
const main = { run: (opts) => run({ ...opts, model: 'claude-opus-5-5', effort: 'low' }) };
const small = { run: (opts) => run({ ...opts, model: 'claude-haiku-5-5', effort: 'low' }) };

// ---- what the visitor opened, kept in IndexedDB

let opened = null;
function db() {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('threadcount', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('docs', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error('This browser will not keep a library here (a private window, perhaps).'));
  });
  return opened;
}
async function tx(mode, fn) {
  const t = (await db()).transaction('docs', mode);
  const req = fn(t.objectStore('docs'));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
  });
}
const all = () => tx('readonly', (s) => s.getAll());
const get = (id) => tx('readonly', (s) => s.get(id));
const put = (doc) => tx('readwrite', (s) => s.put(doc));
const drop = (id) => tx('readwrite', (s) => s.delete(id));

// the samples are files beside the page; one written at a new length is kept here too
const samples = async () => (await (await fetch('api/docs.json')).json()).docs;
async function docOf(id) {
  const mine = await get(id);
  if (mine) return mine;
  const res = await fetch(`api/docs/${id}.json`);
  if (!res.ok) throw new Error('That source is not in the library.');
  return res.json();
}

async function keep(doc) {
  const had = await get(doc.id);
  if (!had) await put(doc);
  return view(had ?? doc);
}

function specsFor(doc, body) {
  const t = targets(doc.words);
  if (body.words === undefined) return ['tldr', 'nenm'].filter((k) => t[k]).map((key) => ({ key, target: t[key] }));
  const n = Math.round(Number(body.words));
  const most = Math.min(MOST_WORDS, Math.floor(doc.words * 0.6));
  if (!(n >= 10 && n <= most)) throw new Error(`This source can be rewritten at 10 to ${most} words.`);
  return [{ key: `w${n}`, target: n }];
}

async function write(doc, body, signal) {
  if (!run) throw new Error('Add your API key first.');
  const specs = specsFor(doc, body).filter((s) => !doc.levels[s.key]);
  if (specs.length) {
    const ctx = { signal, onCost: (c) => { doc.costUsd = (doc.costUsd ?? 0) + c; } };
    const quick = specs.length === 1 && specs[0].key[0] === 'w';
    Object.assign(doc.levels, await (quick ? quickly(doc, specs[0], { ...ctx, engine: small, most: 400000, width: 10 }) : summarize(doc, specs, { ...ctx, engine: main })));
    await put(doc);
  }
  return { levels: doc.levels, costUsd: doc.costUsd };
}

async function fromLink(url) {
  try {
    return await ingestUrl(url);
  } catch (err) {
    // most sites do not let another site's page read them, and the browser says only that it failed
    if (/^Could not reach/.test(err.message)) throw new Error("That site doesn't let a web page read it. Paste the text or upload the file instead.");
    throw err;
  }
}

/** a request the reader would make of the server */
export async function request(path, { method = 'GET', json, body, signal } = {}) {
  const [route, query] = path.split('?');
  const at = `${method} ${route}`;
  if (at === 'GET /api/docs') {
    const mine = await all();
    const ids = new Set(mine.map((d) => d.id));
    return { engine: 'browser', docs: [...shelf(mine).map((d) => ({ ...d, mine: true })), ...(await samples()).filter((d) => !ids.has(d.id))] };
  }
  if (at === 'POST /api/docs') {
    if (typeof json?.url === 'string' && json.url.trim()) return keep(await fromLink(json.url.trim()));
    if (typeof json?.text === 'string' && json.text.trim()) return keep(await ingestText(json.text, json.title));
    throw new Error('Give me a link, some text or a file.');
  }
  if (at === 'POST /api/files') return keep(await ingestFile(new URLSearchParams(query).get('name') ?? '', new Uint8Array(await body.arrayBuffer())));
  const m = route.match(/^\/api\/docs\/(\w+)(\/levels)?$/);
  if (m && method === 'GET' && !m[2]) return view(await docOf(m[1]));
  if (m && method === 'DELETE' && !m[2]) { await drop(m[1]); return { ok: true }; }
  if (m && method === 'POST' && m[2]) return write(await docOf(m[1]), json, signal);
  throw new Error('not found');
}
