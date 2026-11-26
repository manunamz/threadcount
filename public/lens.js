// The swatch: the words of the page are drawn on a canvas over it while they change; too small to read, they are woven in.
import { MAG, bend, columnsFor, page, pair, pairSizes, pose, sheetAt } from './morph.js';

const canvas = document.querySelector('#stage');
const swatch = document.querySelector('#swatch');
const article = document.querySelector('article');
const text = document.querySelector('#text');
const ctx = canvas.getContext('2d');

let frame = 0;
let pause = 0;
let kept = false;
let heldAt = 0; // the scroll position the drawing stands for

let whole = null; // the page that is on the swatch, if it is a small one
let queue = []; // what is to play after it
let sure = false; // whether what plays is to be seen to its end

let lift = 0; // how far down the swatch is, 1 on the text
let tones = {}; // the thread colors, read once a run
let loom = null; // the warp, while words are threads

// ---- what is on the page

// a word, or as much of one as a line can break after
const PART = /[^\s\-\u2013\u2014]+[\-\u2013\u2014]*|[\-\u2013\u2014]+/g;

/** the words in and near the window, where they stand, and the pieces they belong to */
export function capture(pieceOf, small = false) {
  const words = [];
  const rects = new Map();
  const pad = innerHeight * 0.3;
  for (const e of article.querySelectorAll('.head h1, .head p, [data-block], [data-sentence]')) {
    const box = e.getBoundingClientRect();
    const piece = pieceOf(e);
    rects.set(piece, { x: box.left + box.width / 2, y: box.top + box.height / 2, w: box.width, h: box.height });
    if (box.bottom < -pad || box.top > innerHeight + pad || !box.width) continue;
    const css = getComputedStyle(e);
    const font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    ctx.font = font;
    const m = ctx.measureText('x');
    const tall = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
    const mine = [];
    if (small && text.contains(e) && parseFloat(css.fontSize) < 8) {
      guess(e, (w) => mine.push({ ...w, size: parseFloat(css.fontSize), font, color: css.color, piece }));
      mine.forEach((w, i) => { w.i = i; w.at = i / mine.length; words.push(w); });
      continue;
    }
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walk.nextNode()) {
      for (const hit of walk.currentNode.data.matchAll(PART)) {
        range.setStart(walk.currentNode, hit.index);
        range.setEnd(walk.currentNode, hit.index + hit[0].length);
        const r = range.getBoundingClientRect();
        mine.push({ text: hit[0], x: r.left, y: r.top + (m.fontBoundingBoxAscent * r.height) / tall, w: r.width, size: parseFloat(css.fontSize), font, color: css.color, piece });
      }
    }
    mine.forEach((w, i) => { w.i = i; w.at = i / mine.length; });
    words.push(...mine.filter((w) => w.y > -pad && w.y < innerHeight + pad));
  }
  return { ...page(words, rects, innerHeight), box: article.getBoundingClientRect() };
}

/** roughly where an element's words stand: asking about each takes too long when all are in the window */
function guess(e, each) {
  const range = document.createRange();
  range.selectNodeContents(e);
  const lines = [...range.getClientRects()].filter((r) => r.width);
  if (!lines.length) return;
  const words = e.textContent.match(PART) ?? [];
  const wide = lines.reduce((n, r) => n + r.width, 0) / Math.max(1, words.reduce((n, w) => n + w.length + 1, -1));
  let at = 0;
  let x = lines[0].left;
  for (const t of words) {
    if (x + (t.length * wide) / 2 > lines[at].right && at < lines.length - 1) x = lines[++at].left;
    const w = Math.min(t.length * wide, lines[at].width);
    each({ text: t, x: Math.max(lines[at].left, Math.min(x, lines[at].right - w)), y: lines[at].top + lines[at].height * 0.75, w });
    x += w + wide;
  }
}

const isFlat = () => matchMedia('(max-width: 64rem)').matches;

/** stand a text that fits the window in the middle of it, between the bar and the foot; false when it is too long */
export function center() {
  article.style.paddingTop = '';
  const least = parseFloat(getComputedStyle(article).paddingTop);
  const tall = text.getBoundingClientRect().bottom - article.getBoundingClientRect().top - least;
  const foot = innerHeight - (isFlat() ? 84 : 16);
  if (least + tall > foot - 56) return false;
  article.style.paddingTop = `${Math.max(least, (78 + foot - tall) / 2)}px`;
  return true;
}

/** the whole text, small enough to lie in the window; null when it does at reading size. The page is left as it was. */
export function shrunk(pieceOf) {
  const top = scrollY;
  const pad = article.style.paddingTop;
  article.style.paddingTop = '';
  const was = parseFloat(getComputedStyle(text).fontSize);
  // from where the text begins, scrolled to the top
  const head = text.getBoundingClientRect().top - article.getBoundingClientRect().top;
  const flat = isFlat();
  const room = innerHeight - head - (flat ? 140 : 72);
  let size = was;
  if (text.offsetHeight <= room) { article.style.paddingTop = pad; return null; }
  const wide = text.offsetWidth;
  const columns = columnsFor(text.textContent.split(/\s+/).length, wide);
  article.classList.add('small');
  const fit = (n) => {
    text.style.columnCount = n === 1 ? '' : n;
    for (let i = 0; i < 4; i++) {
      const tall = text.offsetHeight;
      if (tall <= room && tall > room * 0.88) break;
      size = Math.max(0.8, Math.min(was, size * Math.sqrt((room * 0.95) / tall)));
      text.style.fontSize = `${size}px`;
    }
  };
  fit(columns);
  // many short paragraphs leave most of the sheet bare: more columns, then
  const filled = (text.textContent.length * 0.78 * size * size) / (wide * room);
  if (!flat && filled < 0.5 && columns < 5) fit(Math.min(5, Math.ceil(columns * Math.min(2, 0.8 / filled))));
  center();
  scrollTo({ top: 0, behavior: 'instant' });
  const seen = capture(pieceOf, true);
  text.style.fontSize = '';
  text.style.columnCount = '';
  article.style.paddingTop = pad;
  article.classList.remove('small');
  scrollTo({ top, behavior: 'instant' });
  return seen;
}

/** the sheet that covers a page's text in the window */
function sheet(seen) {
  const { box } = seen;
  const x = Math.max(8, box.left - 24);
  const ys = seen.words.map((w) => w.y).filter((y) => y > 78 && y < innerHeight);
  const foot = innerHeight - (isFlat() ? 84 : 16);
  const y = Math.max(78, Math.min(...ys, foot - 120) - 44);
  // text that runs on past the window takes the swatch with it
  const last = Math.max(...ys, 0) + 40;
  const low = last > foot ? innerHeight + 60 : last;
  return { x, y, w: Math.min(innerWidth - 8, box.right + 24) - x, h: Math.max(90, low - y) };
}

/** what it takes to turn one page into another, spreading from a height in the window */
export function plan(from, to, kin, y) {
  const [a, b] = [sheet(from), sheet(to)];
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y + a.h, b.y + b.h);
  const fy = Math.max(top, Math.min(bottom, y));
  return { items: pair(from, to, kin), a, b, focus: { x: a.x + a.w / 2, y: fy, far: Math.max(fy - top, bottom - fy, 120) } };
}

/** what it takes to bring a small page up to reading size, or back: all of it at once */
export function planSizes(small, full, out = false) {
  const items = pairSizes(small, full);
  const [a, b] = [sheet(small), sheet(full)];
  const focus = { x: 0, y: 0, far: Infinity };
  return out ? { items: items.map((i) => ({ ...i, a: i.b, b: i.a })), a: b, b: a, focus } : { items, a, b, focus };
}

// ---- drawing

function size() {
  const d = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(innerWidth * d);
  const h = Math.round(innerHeight * d);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  return d;
}

const widths = new Map();
function letters(w) {
  const id = `${w.font}|${w.text}`;
  let out = widths.get(id);
  if (!out) {
    if (widths.size > 8000) widths.clear();
    ctx.font = w.font;
    let n = '';
    out = [...w.text].map((ch) => {
      const x = ctx.measureText(n).width;
      n += ch;
      return { ch, x, w: ctx.measureText(ch).width };
    });
    widths.set(id, out);
  }
  return out;
}

// below this a word is a thread
const THREAD = 4.5;
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** the warp, once most words are threads: as close as their lines, so the weave tightens with the count */
function warp(g, shown, d) {
  let n = 0, sum = 0, top = Infinity, low = -Infinity;
  for (const [w, at] of shown) {
    const drawn = w.size * at.scale;
    if (drawn >= THREAD) continue;
    n++; sum += drawn;
    top = Math.min(top, at.y - drawn); low = Math.max(low, at.y + drawn);
  }
  const a = lift * Math.min(1, Math.max(0, (n / (shown.length || 1) - 0.3) / 0.5));
  if (!a) return null;
  const gap = Math.max(4, (sum / n) * 1.6);
  const on = { x0: g.x + 14 + gap / 2, gap, ww: Math.max(0.8, gap * 0.3), a };
  top = Math.max(top, g.y + 16); low = Math.min(low, g.y + g.h - 16);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.globalAlpha = a * 0.6;
  ctx.fillStyle = tones.warp;
  for (let x = on.x0; x < g.x + g.w - 14; x += gap) ctx.fillRect(x - on.ww / 2, top, on.ww, low - top);
  return on;
}

/** a word too small to read: a run of weft, thick where the word is, thin through the space after */
function weft(w, at, g, mag, d, wide, mid, drawn) {
  const b = bend(mid.x, mid.y, g, lift, mag);
  const row = Math.round(w.y / (w.size * 1.65));
  const tone = hash(row);
  const x = b.x - wide * b.m, len = 2 * wide * b.m;
  const thin = Math.max(0.45, drawn * 0.16), th = Math.max(0.7, drawn * 0.42 * (0.8 + 0.4 * hash(row * 31 + w.i)));
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.fillStyle = tone < 0.72 ? tones.deep : tone < 0.97 ? tones.ink : tones.lit;
  ctx.globalAlpha = at.alpha * 0.45;
  ctx.fillRect(x, b.y - thin / 2, len + drawn * 0.3 * b.m, thin);
  ctx.globalAlpha = at.alpha * 0.8;
  ctx.fillRect(x, b.y - th / 2, len, th);
  if (!loom) return;
  // over, under: at every other crossing the warp lies on top
  ctx.globalAlpha = at.alpha * loom.a;
  ctx.fillStyle = tones.warp;
  for (let k = Math.max(0, Math.ceil((x - loom.x0) / loom.gap)); loom.x0 + k * loom.gap < x + len; k++) {
    if ((k + row) % 2 === 0) ctx.fillRect(loom.x0 + k * loom.gap - loom.ww / 2, b.y - th, loom.ww, 2 * th);
  }
}

/** one word; by the edge of the swatch it goes letter by letter, so lines curve */
function put(w, at, g, mag, d) {
  ctx.globalAlpha = at.alpha;
  ctx.fillStyle = w.color;
  ctx.font = w.font;
  const up = w.size * at.scale * 0.3;
  const wide = (w.w * at.scale) / 2;
  const mid = { x: at.x + wide, y: at.y - up };
  const drawn = w.size * at.scale;
  // too small to read: a thread, as good and far quicker
  if (drawn < THREAD) return weft(w, at, g, mag, d, wide, mid, drawn);
  const far = Math.max(Math.abs((2 * (mid.x - g.x)) / g.w - 1) + (2 * wide) / g.w, Math.abs((2 * (mid.y - g.y)) / g.h - 1));
  if (far < 0.75 || far > 1.1 || lift < 0.02) {
    const b = bend(mid.x, mid.y, g, lift, mag);
    const s = at.scale * b.m;
    ctx.setTransform(d * s, 0, 0, d * s, d * (b.x - wide * b.m), d * (b.y + up * b.m));
    ctx.fillText(w.text, 0, 0);
    return;
  }
  for (const l of letters(w)) {
    const half = (l.w * at.scale) / 2;
    const b = bend(at.x + l.x * at.scale + half, at.y - up, g, lift, mag);
    const s = at.scale * b.m;
    ctx.setTransform(d * s, 0, 0, d * s, d * (b.x - half * b.m), d * (b.y + up * b.m));
    ctx.fillText(l.ch, 0, 0);
  }
}

function lay(g) {
  Object.assign(swatch.style, { left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` });
  swatch.classList.add('on');
}

function paint(run, t) {
  const d = size();
  const g = sheetAt(run.a, run.b, t);
  // narrow screens have less room to enlarge into
  const mag = Math.min(MAG, Math.min(MAG, 1 + Math.max(0, g.w - 340) / 4000));
  const shown = [];
  for (const i of run.items) {
    const at = pose(i, t, run.focus);
    if (at && at.y > -60 && at.y < innerHeight + 60) shown.push([i.kind === 'leave' ? i.a : i.b, at]);
  }
  loom = warp(g, shown, d);
  for (const [w, at] of shown) put(w, at, g, mag, d);
  lay(g);
}

// ---- runs

/** cut whatever is running short; the page underneath is already right */
export function stop() {
  cancelAnimationFrame(frame);
  clearTimeout(pause);
  frame = 0;
  whole = null;
  queue = [];
  sure = false;
  size();
  lift = 0;
  swatch.classList.remove('on');
  article.classList.remove('morph');
  canvas.hidden = true;
}

function begin() {
  stop();
  canvas.hidden = false;
  heldAt = scrollY;
  const css = getComputedStyle(document.documentElement);
  for (const k of ['deep', 'ink', 'lit', 'warp']) tones[k] = css.getPropertyValue(`--${k}`).trim();
}

/** run a plan: the swatch comes down, the words change, and it lifts, unless it is kept down */
export function play(run, { length = 950, keep = false, small = null, toEnd = false } = {}) {
  const low = lift;
  const rest = queue;
  begin();
  queue = rest;
  sure = toEnd;
  whole = small;
  kept = keep;
  lift = low;
  article.classList.add('morph');
  const down = keep ? 0 : 160 * (1 - low);
  const up = 260;
  const start = performance.now();
  let rose = 0;
  const soft = (p) => p * p * (3 - 2 * p);
  const step = (now) => {
    const at = Math.max(0, now - start);
    const p = Math.max(0, Math.min(1, (at - down) / length));
    if (p === 1) sure = false;
    if (p === 1 && queue.length) {
      paint(run, 1);
      sure = true;
      pause = setTimeout(() => { const [next, how] = queue.shift(); play(next, how); }, queue[0][1].pause ?? 0);
      return;
    }
    if (p === 1 && !kept && !rose) rose = now;
    const off = rose ? (now - rose) / up : 0;
    if (rose) lift = soft(Math.max(0, 1 - off));
    else lift = Math.max(lift, low + (1 - low) * soft(Math.min(1, at / 160)));
    paint(run, p);
    if (rose) swatch.classList.remove('on');
    if (off >= 1) stop();
    else frame = requestAnimationFrame(step);
  };
  step(start);
}

/** the hand is off: the swatch may lift when the words have settled */
export const release = () => { kept = false; for (const [, how] of queue) how.keep = false; };

/** the small page on the swatch, if there is one */
export const small = () => queue.reduce((was, [, how]) => how.small ?? was, whole);

/** whether something is playing that should not be cut short */
export const busy = () => sure || queue.length > 0;

/** what to play once the words have settled */
export const follow = (run, how = {}) => { queue.push([run, how]); heldAt = scrollY; };

// reading on, or turning the phone, ends the show
addEventListener('scroll', () => { if (article.classList.contains('morph') && Math.abs(scrollY - heldAt) > 2) stop(); }, { passive: true });
addEventListener('resize', () => { if (article.classList.contains('morph')) stop(); });
