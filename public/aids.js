// What helps the reading along: the peek at a sentence's source, and the map of where things are.

const $ = (q) => document.querySelector(q);
const peek = $('#peek');
const map = $('#map');
const ctx = map.getContext('2d');

// ---- peek

let due;

/** after a moment, show the source of a sentence under it */
export function peekAt(span, blocks, all) {
  hidePeek();
  due = setTimeout(() => {
    if (!span.isConnected) return;
    const more = blocks.length - 1;
    const words = all[blocks[0]].text;
    peek.querySelector('q').textContent = words.length > 340 ? `${words.slice(0, 340).replace(/\s+\S*$/, '')}…` : words;
    peek.querySelector('span').textContent = `Passage ${blocks[0] + 1} of ${all.length}${more > 0 ? `, and ${more} more` : ''}. Click to go there.`;
    peek.hidden = false;
    const rects = [...span.getClientRects()];
    const low = rects[rects.length - 1];
    const box = peek.getBoundingClientRect();
    const below = low.bottom + 12;
    const above = rects[0].top - box.height - 12;
    peek.style.top = `${below + box.height < innerHeight - 8 || above < 78 ? below : above}px`;
    peek.style.left = `${Math.max(12, Math.min(innerWidth - box.width - 12, low.left))}px`;
  }, 450);
}

export function hidePeek() {
  clearTimeout(due);
  peek.hidden = true;
}

// ---- map

let edges = []; // where each block starts and ends down the map, 0 to 1
let of = null;

function layOut(doc) {
  if (of === doc) return;
  of = doc;
  const sizes = doc.blocks.map((b) => b.text.length + 40);
  const whole = sizes.reduce((a, b) => a + b, 0);
  let at = 0;
  edges = sizes.map((n) => [at / whole, (at += n) / whole]);
}

/** draw the source end to end: what the level draws on, what is pointed at, what is in the window */
export function drawMap(doc, { cited = new Set(), lit = new Set(), from, to } = {}) {
  layOut(doc);
  const w = map.clientWidth;
  const h = map.clientHeight;
  if (!w) return;
  const d = Math.min(2, devicePixelRatio || 1);
  if (map.width !== w * d || map.height !== h * d) { map.width = w * d; map.height = h * d; }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const css = getComputedStyle(map);
  const color = (n) => css.getPropertyValue(n).trim();
  if (from !== undefined) {
    ctx.fillStyle = color('--line');
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.roundRect(0, edges[from][0] * h - 2, w, Math.max(6, (edges[to][1] - edges[from][0]) * h + 4), 5);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // a phone's map is a narrow strip, so the bars narrow with it
  const off = Math.min(8, w * 0.15);
  const k = Math.min(1, (w - off) / 34);
  const bar = (i, fill, wide) => {
    const [a, b] = edges[i];
    const tall = (b - a) * h;
    ctx.fillStyle = fill;
    ctx.fillRect(w - off - wide * k, a * h, wide * k, Math.max(1, tall - (tall > 3 ? 1.5 : 0)));
  };
  doc.blocks.forEach((b, i) => bar(i, color('--line'), b.kind === 'h' ? 30 : 20));
  for (const i of cited) if (edges[i]) bar(i, color('--deep'), 20);
  for (const i of lit) if (edges[i]) bar(i, color('--lit'), 34);
}

/** the block at a height in the window */
export function blockAt(y) {
  const r = map.getBoundingClientRect();
  const p = (y - r.top) / r.height;
  const i = edges.findIndex(([, b]) => p < b);
  return i < 0 ? edges.length - 1 : i;
}
