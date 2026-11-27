import { blockAt, drawMap, hidePeek, peekAt } from './aids.js';
import { draftOf } from './draft.js';
import * as lens from './lens.js';
import { anchorOf, landing, scale, sentenceFor, sentencesOf, stepFrom, stopsOf, ticks } from './zoom.js';

const $ = (q) => document.querySelector(q);
const text = $('#text');
const article = $('article');
const gauge = $('#gauge');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const flat = matchMedia('(max-width: 64rem)');
// built for a static host: the sample library as files, and nothing that writes
const STATIC = Boolean(document.querySelector('meta[name="threadcount-static"]'));
const minutes = (n) => (n < 240 ? `${Math.max(5, Math.ceil(n / 4 / 5) * 5)} sec` : n < 14400 ? `${Math.round(n / 240)} min` : `${Math.round(n / 14400)} hr`);
const fmt = (n) => Math.round(n).toLocaleString('en');

let doc = null;
let key = 'fidr';
let anchor = 0;
let held = null; // the gauge's word count while it is being set
let job = null;
let draft = null; // the key of the stand-in level
let lit = new Set(); // the passages behind the sentence pointed at
let settled = { top: 0, y: 0 }; // where the last zoom left the page and the pointer

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

// ---- a visitor's own key, in the static demo: it stays in this browser, and makes the demo whole

const KEY = 'threadcount-key';
const REPO = 'https://github.com/manunamz/threadcount';
let local = null; // the library in this browser, once there is a key
function storedKey() {
  try { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY); } catch { return null; }
}
async function useKey(key, remember) {
  const mod = await import('./local.js');
  await mod.connect(key);
  local = mod;
  try { (remember ? localStorage : sessionStorage).setItem(KEY, key); } catch {}
}
function forgetKey() {
  local = null;
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch {}
}
// a key kept from before is tried once, before anything is asked of the library
const ready = STATIC && storedKey() ? useKey(storedKey()).catch(forgetKey) : Promise.resolve();

async function api(path, { json, ...opts } = {}) {
  if (STATIC) {
    await ready;
    if (local) return local.request(path, { method: opts.method ?? (json ? 'POST' : 'GET'), json, body: opts.body, signal: opts.signal });
    if (json || opts.method) throw new Error('This demo cannot write without an API key. Add one in the library, or run threadcount on your own machine.');
    path = `${path.slice(1)}.json`;
  }
  if (json) Object.assign(opts, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) });
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}.`);
  return body;
}

// ---- shelf

async function showShelf() {
  job?.abort();
  drop();
  draft = null;
  lens.stop();
  hidePeek();
  doc = null;
  $('#reader').hidden = true;
  $('#shelf').hidden = false;
  document.title = 'threadcount';
  const { docs } = await api('/api/docs');
  if (STATIC) showKey();
  $('#docs').replaceChildren(...docs.map((d) => {
    const remove = el('button', { textContent: 'Remove', ariaLabel: `Remove ${d.title}` });
    remove.onclick = async () => {
      if (remove.textContent === 'Remove') { remove.textContent = 'Really?'; setTimeout(() => { remove.textContent = 'Remove'; }, 3000); return; }
      await api(`/api/docs/${d.id}`, { method: 'DELETE' });
      showShelf();
    };
    return el('li', {}, el('a', { href: `#${d.id}` }, el('b', { textContent: d.title }),
      d.tldr ? el('span', { textContent: d.tldr }) : '', el('small', { textContent: `${fmt(d.words)} words, ${minutes(d.words)}${d.author ? `, ${d.author.length > 60 ? `${d.author.slice(0, 60).replace(/,?\s+\S*$/, '')}…` : d.author}` : ''}` })), STATIC && !d.mine ? '' : remove);
  }));
  if (!docs.length) $('#docs').append(el('li', { className: 'hint', textContent: 'What you open is kept here.' }));
}

async function add(getting) {
  const msg = $('#addMsg');
  msg.className = '';
  msg.textContent = 'Reading the source…';
  $('#submit').disabled = true;
  try {
    const got = await getting;
    msg.textContent = '';
    $('#add').reset();
    location.hash = got.id;
  } catch (err) {
    msg.className = 'bad';
    msg.textContent = err.message;
  } finally { $('#submit').disabled = false; }
}

const addFile = (file) => add(api(`/api/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }));

$('#add').onsubmit = (e) => {
  e.preventDefault();
  const v = $('#input').value.trim();
  if (v) add(api('/api/docs', { json: /^(https?:\/\/\S+|[\w-]+(\.[\w-]+)+(\/\S*)?)$/i.test(v) ? { url: v } : { text: v } }));
};
/** the demo's key form, or what the key allows once it is in */
function showKey() {
  $('#demo').hidden = false;
  $('#banner').hidden = false;
  $('#keyForm').hidden = Boolean(local);
  $('#keyed').hidden = !local;
  $('#add').hidden = !local;
}
if (STATIC) {
  for (const a of document.querySelectorAll('.repo')) a.href = REPO;
  $('.tries').hidden = true;
  $('#helpStatic').hidden = false;
  $('#keyForm').onsubmit = async (e) => {
    e.preventDefault();
    const key = $('#key').value.trim();
    if (!key) return;
    const msg = $('#keyMsg');
    msg.className = 'hint';
    msg.textContent = 'Checking the key…';
    $('#keySubmit').disabled = true;
    try {
      await useKey(key, $('#keyKeep').checked);
      $('#key').value = '';
      msg.textContent = '';
      showShelf();
    } catch (err) {
      msg.className = 'bad';
      msg.textContent = err.message;
    } finally { $('#keySubmit').disabled = false; }
  };
  $('#keyForget').onclick = () => { forgetKey(); showShelf(); };
}
for (const b of document.querySelectorAll('.tries button')) b.onclick = () => { $('#input').value = b.dataset.url; $('#submit').focus(); };
$('#file').onchange = (e) => { if (e.target.files[0]) addFile(e.target.files[0]); };
addEventListener('dragover', (e) => { if (!$('#shelf').hidden) { e.preventDefault(); document.body.classList.add('drop'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', (e) => {
  if ($('#shelf').hidden) return;
  e.preventDefault();
  document.body.classList.remove('drop');
  if (e.dataTransfer.files[0]) addFile(e.dataTransfer.files[0]);
});

// ---- reader

async function showDoc(id, wantKey, wantBlock) {
  job?.abort();
  drop();
  draft = null;
  lens.stop();
  let got;
  try { got = await api(`/api/docs/${id}`); } catch { location.hash = ''; return; }
  // the address may have moved on while the source was coming
  if (location.hash.slice(1).split('/')[0] !== id) return;
  doc = got;
  $('#banner').hidden = true;
  $('#shelf').hidden = true;
  $('#reader').hidden = false;
  document.title = doc.title;
  $('#title').textContent = doc.title;
  $('#by').replaceChildren(...[doc.author, doc.source.url && el('a', { href: doc.source.url, target: '_blank', rel: 'noreferrer', textContent: new URL(doc.source.url).hostname })].filter(Boolean).flatMap((x, i) => (i ? [', ', x] : [x])));
  anchor = doc.blocks[wantBlock] ? wantBlock : 0;
  drawTicks();
  const first = stopsOf(doc)[0].key;
  if (/^d\d+$/.test(wantKey) && Number(wantKey.slice(1)) < doc.words) { doc.levels[wantKey] = draftOf(doc, Number(wantKey.slice(1))); draft = wantKey; }
  if (wantKey && (wantKey === 'fidr' || doc.levels[wantKey])) show(wantKey, null, wantBlock > 0);
  else show(first, null, false);
  fill();
}

/** the two standing levels, if they are not written yet */
async function fill() {
  if (STATIC && !local) return;
  const missing = ['tldr', 'nenm'].filter((k) => doc.targets[k] && !doc.levels[k]);
  if (missing.length) await ask({}, 'Writing tldr and nenm. The full text is here meanwhile.', (moved) => { if (!moved && !scrub) change('tldr', null, false); });
}

function render() {
  hidePeek();
  lit = new Set();
  text.dataset.key = key;
  text.classList.toggle('draft', Boolean(doc.levels[key]?.draft));
  if (key === 'fidr') {
    text.replaceChildren(...doc.blocks.map((b) => {
      const e = el(b.kind === 'h' ? 'h2' : b.kind, { textContent: b.text });
      e.dataset.block = b.id;
      return e;
    }));
    return;
  }
  let i = 0;
  text.replaceChildren(...doc.levels[key].paragraphs.map((p) => el('p', {}, ...p.flatMap((s) => {
    const span = el('span', { className: 's', textContent: s.text, tabIndex: 0 });
    span.setAttribute('role', 'link');
    span.setAttribute('aria-description', 'Go to the source of this sentence');
    span.dataset.sentence = i++;
    return [span, ' '];
  }))));
}

const sentence = (e) => sentencesOf(doc.levels[key])[Number(e.dataset.sentence)];

/** the text's piece nearest a height in the window */
function pieceAt(y) {
  let best = null;
  let gap = Infinity;
  for (const e of text.querySelectorAll('[data-block], [data-sentence]')) {
    for (const r of e.getClientRects()) {
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < gap) { gap = d; best = e; }
    }
    if (gap === 0) break;
  }
  return best;
}

// what is being read sits a third of the way down
const readingLine = () => 56 + (innerHeight - 56) / 3;

function takeAnchor(piece) {
  if (!piece) return;
  anchor = piece.dataset.block !== undefined ? Number(piece.dataset.block) : anchorOf(sentence(piece), anchor);
}

/** lay a level out with its piece for the anchor at height y */
function place(next, y = readingLine(), mark = true) {
  key = next;
  render();
  const fits = lens.center();
  const piece = key === 'fidr' ? text.querySelector(`[data-block="${anchor}"]`) : text.querySelector(`[data-sentence="${sentenceFor(doc.levels[key], anchor)}"]`);
  if (mark && piece && key !== 'tldr') piece.classList.add('here');
  if (fits || key === 'tldr' || (!mark && y === null)) scrollTo(0, 0);
  else if (key !== 'fidr' && text.offsetHeight < innerHeight - (flat.matches ? 160 : 120)) scrollTo(0, Math.max(0, text.offsetTop + text.offsetHeight - innerHeight + (flat.matches ? 96 : 24)));
  else {
    const r = piece.getBoundingClientRect();
    scrollTo(0, scrollY + r.top - Math.min(y ?? readingLine(), readingLine()));
  }
  settled = { top: scrollY, y: y ?? readingLine() };
}

function show(next, y, mark) {
  held = null;
  place(next, y, mark);
  draw();
  history.replaceState(null, '', `#${doc.id}/${key}/${anchor}`);
}

// ---- transformation

/** what a piece is called while two levels are compared */
const pieceOf = (e) => (e.dataset.block !== undefined ? `b${e.dataset.block}` : e.dataset.sentence !== undefined ? `${key}:${e.dataset.sentence}` : e.id || e.tagName);

/** for a piece of either level, its counterpart in the other */
function kinOf(a, b) {
  const known = new Map();
  const find = (piece) => {
    if (/^b\d/.test(piece)) {
      const to = a === 'fidr' ? b : a;
      return `${to}:${sentenceFor(doc.levels[to], Number(piece.slice(1)))}`;
    }
    const [k, i] = piece.split(':');
    if (i === undefined) return piece;
    const { blocks } = sentencesOf(doc.levels[k])[i];
    const to = k === a ? b : a;
    return to === 'fidr' ? `b${blocks.includes(anchor) ? anchor : blocks[0]}` : `${to}:${sentenceFor(doc.levels[to], blocks[0])}`;
  };
  return (piece) => {
    if (!known.has(piece)) known.set(piece, find(piece));
    return known.get(piece);
  };
}

/** show a level, the words turning into it on the swatch */
function change(next, y = readingLine(), mark = true, about = y) {
  lens.stop();
  const was = key;
  if (still.matches || was === next) { show(next, y, mark); return; }
  const from = lens.capture(pieceOf);
  show(next, y, mark);
  const run = lens.plan(from, lens.capture(pieceOf), kinOf(was, next), about ?? readingLine());
  lens.play(run);
}

// the gauge: any word count there is, as the hand moves

let scrub = null; // a drag under way: { origin, top, then, timer }

/** the level for a word count, made up from the source if it is not written */
function levelAt(n) {
  const to = landing(n, stopsOf(doc));
  const name = to.key ?? (doc.levels[`w${n}`] ? `w${n}` : `d${n}`);
  if (name[0] === 'd') doc.levels[name] ??= draftOf(doc, n);
  return name;
}

/** keep one draft, and whatever else is in use */
function keepDraft(name) {
  for (const k of Object.keys(doc.levels)) if (doc.levels[k].draft && k !== name && k !== key && k !== scrub?.origin) delete doc.levels[k];
  draft = name;
}

function preview() {
  if (held === null) return;
  if (!scrub) {
    if (Math.abs(scrollY - settled.top) > 2) takeAnchor(pieceAt(readingLine()));
    scrub = { origin: key, top: scrollY, next: 0, timer: 0 };
    if (drawBack()) scrub.next = performance.now() + OUT;
  }
  const wait = scrub.next - performance.now();
  if (wait > 0) { scrub.timer ||= setTimeout(() => { if (scrub) { scrub.timer = 0; preview(); } }, wait); return; }
  turn(levelAt(held));
  if (scrub) scrub.next = performance.now() + 150;
}

/** the small page on the swatch, if it is of the level there is */
function under() {
  const small = lens.small();
  return small?.key === key ? small : null;
}

function shrunk() {
  const small = lens.shrunk(pieceOf);
  if (small) small.key = key;
  return small;
}

const OUT = 520;

/** before a length is chosen: draw back until all of a long text is in sight. False when it is already. */
function drawBack() {
  if (still.matches || under()) return false;
  const full = lens.capture(pieceOf);
  const small = shrunk();
  if (small) lens.play(lens.planSizes(small, full, true), { length: OUT, keep: true, small, toEnd: true });
  return Boolean(small);
}

/** turn the page into a level while a length is being chosen */
function turn(next, length = 260) {
  if (next === key) return;
  const was = key;
  const from = still.matches ? null : under() ?? lens.capture(pieceOf);
  place(next);
  if (from) {
    // all of it, however small that has to be, so its length can be seen
    const small = shrunk();
    const run = lens.plan(from, small ?? lens.capture(pieceOf), kinOf(was, next), readingLine());
    const how = { length, keep: true, small };
    if (lens.busy()) lens.follow(run, how);
    else lens.play(run, how);
  }
  if (scrub || doc.levels[next]?.draft) keepDraft(doc.levels[next]?.draft ? next : null);
  draw();
}

/** the length is chosen: back to reading size */
function near() {
  const small = under();
  if (small) lens.follow(lens.planSizes(small, lens.capture(pieceOf)), { length: 1100, pause: 180 });
  lens.release();
}

/** give the drag up, and go back to where it began */
function drop() {
  if (!scrub) return;
  const { origin, top, timer } = scrub;
  clearTimeout(timer);
  scrub = null;
  lens.stop();
  if (!doc) return;
  place(origin);
  keepDraft(doc.levels[origin]?.draft ? origin : null);
  scrollTo(0, top);
  settled.top = scrollY;
}

/** zoom to a level about a point: the piece there decides where the next level opens */
function zoomTo(next, piece, y = readingLine(), whole = false) {
  if (scrub) letGo();
  if (!next || next === key || (next !== 'fidr' && !doc.levels[next])) return;
  // a level too short to scroll can't bring its piece to y; not having moved means the same place
  const moved = Math.abs(scrollY - settled.top) > 2 || Math.abs(y - settled.y) > 24;
  const about = piece ? piece.getBoundingClientRect().top : y;
  if (piece || moved) takeAnchor(piece ?? pieceAt(y));
  if (!whole || still.matches) { change(next, y, true, about); return; }
  lens.stop();
  drawBack();
  turn(next, 700);
  near();
  history.replaceState(null, '', `#${doc.id}/${key}/${anchor}`);
}

async function ask(json, saying, then) {
  job?.abort();
  const mine = new AbortController();
  job = mine;
  const of = doc;
  const was = `${key}/${anchor}/${scrollY}`;
  say(saying, 'Cancel', () => mine.abort());
  try {
    const got = await api(`/api/docs/${of.id}/levels`, { json, signal: mine.signal });
    if (doc !== of || job !== mine) return;
    // the drafts are only here; the server has not heard of them
    const drafts = Object.entries(doc.levels).filter(([, l]) => l.draft);
    Object.assign(doc, got);
    for (const [k, l] of drafts) doc.levels[k] = l;
    quiet();
    then(`${key}/${anchor}/${scrollY}` !== was);
  } catch (err) {
    if (doc !== of || job !== mine) return;
    if (mine.signal.aborted) quiet();
    else say(err.message, 'Try again', () => ask(json, saying, then));
  } finally {
    if (job === mine) {
      job = null;
      if (!scrub) held = null;
      draw();
      if (json.words) fill();
    }
  }
}

function say(message, action, fn) {
  $('#status').hidden = false;
  $('#status span').textContent = message;
  $('#status button').textContent = action;
  $('#status button').onclick = fn;
}
const quiet = () => { $('#status').hidden = true; };

// ---- gauge

function drawTicks() {
  const { at } = scale(doc.words);
  $('.track').replaceChildren(...ticks(doc.words).map((t) => {
    const e = el('div', { className: t.major && at(t.words) < 0.96 ? 'tick major' : 'tick' });
    e.dataset.n = t.words >= 1000 ? `${t.words / 1000}k` : t.words;
    e.style.setProperty('--t', at(t.words));
    return e;
  }));
}

function draw() {
  const { at } = scale(doc.words);
  drawPlace();
  const stops = stopsOf(doc);
  const now = key === 'fidr' ? doc.words : doc.levels[key].words;
  for (const e of $('.track').querySelectorAll('.stop')) e.remove();
  $('.track').append(...stops.map((s) => {
    const e = el('div', { className: s.draft ? 'stop lifted' : 'stop', title: `${fmt(s.words)} words` });
    e.style.setProperty('--t', at(s.words));
    if (/^[tn]/.test(s.key) && s.key !== key) e.dataset.name = s.key;
    return e;
  }));
  const shown = held ?? now;
  gauge.style.setProperty('--p', at(shown));
  $('.thumb output').textContent = fmt(shown);
  gauge.setAttribute('aria-valuemax', doc.words);
  gauge.setAttribute('aria-valuenow', Math.round(shown));
  gauge.setAttribute('aria-valuetext', `${fmt(shown)} words`);
  $('#count').replaceChildren(`${fmt(now)} words`, el('i', { textContent: `, ${minutes(now)}${doc.levels[key]?.draft ? ', lifted' : ''}${key === 'fidr' ? '' : `, ${fmt(doc.words / now)}× shorter`}` }));
  for (const b of document.querySelectorAll('.levels button')) {
    b.setAttribute('aria-pressed', b.dataset.key === key);
    b.disabled = b.dataset.key !== 'fidr' && !doc.levels[b.dataset.key];
  }
}

function letGo() {
  held = null;
  drop();
  if (doc) draw();
}

/** stay at a word count, and have it written if it is not */
function settle(n = held) {
  if (n === null) return;
  held = null;
  if (scrub) clearTimeout(scrub.timer);
  const next = levelAt(n);
  if (scrub) {
    turn(next);
    scrub = null;
    near();
  } else {
    if (Math.abs(scrollY - settled.top) > 2) takeAnchor(pieceAt(readingLine()));
    if (next !== key) {
      lens.stop();
      drawBack();
      turn(next, 700);
      near();
    }
  }
  keepDraft(doc.levels[next]?.draft ? next : null);
  history.replaceState(null, '', `#${doc.id}/${key}/${anchor}`);
  draw();
  if (next !== draft || n > doc.mostWords || n < 10) return;
  if (STATIC && !local) return say('Lifted from the source. Only the marked lengths are written in this demo; add an API key in the library to write any length.', 'OK', quiet);
  ask({ words: n }, `Lifted from the source for now. Writing it at ${fmt(n)} words…`, () => {
    if (key === next && !scrub) change(doc.levels[`w${n}`].words < doc.words ? `w${n}` : 'fidr');
    keepDraft(key === next ? next : null);
  });
}

function wordsAt(e) {
  const r = $('.track').getBoundingClientRect();
  const p = flat.matches ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
  const n = scale(doc.words).words(p);
  return p >= 1 ? doc.words : Math.round(Math.max(10, n));
}
gauge.onpointerdown = (e) => { if (e.button) return; gauge.setPointerCapture(e.pointerId); held = wordsAt(e); draw(); preview(); };
gauge.onpointermove = (e) => { if (gauge.hasPointerCapture(e.pointerId)) { held = wordsAt(e); draw(); preview(); } };
gauge.onpointerup = () => { if (scrub) settle(); };
gauge.onpointercancel = letGo;
gauge.onblur = () => { if (!job) letGo(); };
gauge.onkeydown = (e) => {
  const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 4, PageUp: -4 }[e.key];
  if (by) {
    const s = scale(doc.words);
    held = Math.min(doc.words, Math.max(10, Math.round(s.words(s.at(Number(gauge.getAttribute('aria-valuenow'))) + by * 0.01))));
    draw();
    preview();
  } else if (e.key === 'Enter') settle();
  else return;
  e.preventDefault();
  e.stopPropagation();
};

// ---- map, peek, copy, help

const map = $('#map');

/** the map, as things stand */
function drawPlace() {
  if (!doc) return;
  if (key === 'fidr') {
    const seen = [...text.children];
    const first = seen.findIndex((e) => e.getBoundingClientRect().bottom > 72);
    let end = first;
    while (end >= 0 && end < seen.length - 1 && seen[end + 1].getBoundingClientRect().top < innerHeight) end++;
    drawMap(doc, first < 0 ? {} : { lit: new Set([anchor]), from: first, to: end });
  } else drawMap(doc, { cited: new Set(sentencesOf(doc.levels[key]).flatMap((s) => s.blocks)), lit });
}

let drawing = 0;
const redraw = () => { drawing ||= requestAnimationFrame(() => { drawing = 0; drawPlace(); }); };
addEventListener('scroll', () => { hidePeek(); redraw(); }, { passive: true });
addEventListener('resize', () => { if (doc) lens.center(); redraw(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);

function point(s) {
  if (!s || article.classList.contains('morph')) return;
  lit = new Set(sentence(s).blocks);
  redraw();
  peekAt(s, sentence(s).blocks, doc.blocks);
}
function unpoint() {
  hidePeek();
  if (lit.size) { lit = new Set(); redraw(); }
}
text.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') point(e.target.closest('.s')); });
text.addEventListener('pointerout', (e) => { if (e.target.closest('.s')) unpoint(); });
text.addEventListener('focusin', (e) => { if (e.target.matches('.s:focus-visible')) point(e.target); });
text.addEventListener('focusout', unpoint);

map.onclick = (e) => {
  const block = blockAt(e.clientY);
  lens.stop();
  anchor = block;
  if (key === 'fidr') show('fidr');
  else change('fidr');
};

async function copy(button = $('#copy')) {
  const body = [...text.children].map((e) => e.textContent.trim()).join('\n\n');
  const was = button.textContent;
  try {
    await navigator.clipboard.writeText([doc.title, body, doc.source.url].filter(Boolean).join('\n\n'));
    button.textContent = 'Copied';
  } catch { button.textContent = 'Not allowed'; }
  setTimeout(() => { button.textContent = was; }, 1500);
}
$('#copy').onclick = () => copy();
// a phone keeps copy and help under one button
$('#moreCopy').onclick = () => copy($('#moreCopy'));
/** the help, from its top: on a phone it is taller than the window, and the first button would scroll it down */
function showHelp() { help.showModal(); help.scrollTop = 0; }
$('#moreHelp').onclick = () => { $('#more').hidePopover(); showHelp(); };
const want = $('#want');
$('#count').onclick = () => { want.hidden = false; $('#count').hidden = true; want.value = ''; want.placeholder = `10 to ${fmt(doc.words)}`; want.focus(); };
const unwant = () => { want.hidden = true; $('#count').hidden = false; };
want.onblur = unwant;
want.onkeydown = (e) => {
  e.stopPropagation();
  if (e.key === 'Escape') unwant();
  if (e.key !== 'Enter') return;
  const n = Number(want.value.replace(/\D/g, ''));
  unwant();
  if (n) settle(Math.max(10, Math.min(doc.words, n)));
};
const help = $('#help');
$('#helpOpen').onclick = () => showHelp();
help.onclick = (e) => { if (e.target === help) help.close(); };

// ---- gestures

const levels = document.querySelector('.levels');
levels.onclick = (e) => { const b = e.target.closest('[data-key]'); if (b) zoomTo(b.dataset.key, null, readingLine(), true); };

text.onclick = (e) => {
  const s = e.target.closest('.s');
  if (s && getSelection().isCollapsed) zoomTo('fidr', s);
};
text.onkeydown = (e) => {
  const s = e.target.closest('.s');
  if (s && e.key === 'Enter') zoomTo('fidr', s, readingLine());
};

// a gesture gathers until it is worth one stop
let gathered = 0;
let last = 0;
function gather(amount, y, when) {
  if (when - last > 300) gathered = 0;
  last = when;
  gathered += amount;
  if (Math.abs(gathered) < 1) return;
  const by = Math.sign(gathered);
  gathered = 0;
  zoomTo(stepFrom(stopsOf(doc), key, by), null, y);
}
const onPage = (e) => doc && !e.target.closest?.('#gauge');
let coolUntil = 0;
addEventListener('wheel', (e) => {
  if (!onPage(e) || !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  // one stop per flick: momentum would otherwise fall through every level
  if (e.timeStamp < coolUntil) return;
  const was = key;
  gather(-e.deltaY * (e.deltaMode ? 16 : 1) / 40, e.clientY, e.timeStamp);
  if (key !== was) coolUntil = e.timeStamp + 350;
}, { passive: false });

let spread = 0;
let pinchY = 0;
const measure = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
addEventListener('touchstart', (e) => {
  if (!onPage(e) || e.touches.length !== 2) return;
  spread = measure(e.touches);
  pinchY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
}, { passive: true });
addEventListener('touchmove', (e) => {
  if (!doc || !spread || e.touches.length !== 2) return;
  e.preventDefault();
  const ratio = measure(e.touches) / spread;
  if (ratio < 1.35 && ratio > 0.74) return;
  spread = measure(e.touches);
  zoomTo(stepFrom(stopsOf(doc), key, ratio > 1 ? 1 : -1), null, pinchY);
}, { passive: false });
addEventListener('touchend', () => { spread = 0; });

// Safari's trackpad pinch
let pinch = 1;
addEventListener('gesturestart', (e) => { if (doc && !spread) { e.preventDefault(); pinch = 1; } });
addEventListener('gesturechange', (e) => {
  if (!doc || spread) return;
  e.preventDefault();
  const ratio = e.scale / pinch;
  if (ratio < 1.35 && ratio > 0.74) return;
  pinch = e.scale;
  zoomTo(stepFrom(stopsOf(doc), key, ratio > 1 ? 1 : -1), null, e.clientY);
});

addEventListener('keydown', (e) => {
  if (!doc || help.open || e.ctrlKey || e.metaKey || e.altKey) return;
  const to = { 1: 'tldr', 2: 'nenm', 3: 'fidr' }[e.key];
  if (to) zoomTo(to, null, readingLine(), true);
  else if (e.key === '+' || e.key === '=') zoomTo(stepFrom(stopsOf(doc), key, 1));
  else if (e.key === '-') zoomTo(stepFrom(stopsOf(doc), key, -1));
  else if (e.key === 'c') copy();
  else if (e.key === 'w') $('#count').click();
  else if (e.key === '?') showHelp();
  else if (e.key === 'Escape') { if (job && !scrub) job.abort(); else { lens.stop(); letGo(); } }
  else return;
  e.preventDefault();
});

// the address keeps the place being read
let resting;
addEventListener('scroll', () => {
  clearTimeout(resting);
  resting = setTimeout(() => {
    if (!doc || key !== 'fidr') return;
    const at = Number(pieceAt(readingLine())?.dataset.block ?? anchor);
    history.replaceState(null, '', `#${doc.id}/${key}/${at}`);
  }, 250);
}, { passive: true });

function route() {
  const [id, k, block] = location.hash.slice(1).split('/');
  if (id) showDoc(id, k, Number(block ?? 0)); else showShelf();
}
addEventListener('hashchange', route);
route();
