// The transformation's arithmetic: which word becomes which, and when. No DOM.

const clamp = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, p) => a + (b - a) * p;
const ease = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2);
export const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** how long one word takes, as a share of the run */
const EACH = 0.45;
export const MAG = 1.07;

/**
 * Pair the words of two pages. A page is { words, pieces }; a piece is a block or sentence with a
 * rect, and kin(piece) gives its counterpart on the other page.
 * Words on both pages travel; the rest condense into, or unfold from, their counterpart.
 */
export function pair(from, to, kin) {
  // by word, and by word and either name of its piece
  const free = new Map();
  const add = (id, w) => { free.has(id) ? free.get(id).push(w) : free.set(id, [w]); };
  for (const w of from.words) {
    const n = norm(w.text);
    if (!n) continue;
    add(n, w);
    add(`${n}|${w.piece}`, w);
    add(`${n}<${kin(w.piece)}`, w);
  }
  const took = new Map();
  const used = new Set();
  const take = (w, id) => {
    const list = free.get(id);
    while (list?.length && used.has(list[0])) list.shift();
    if (!list?.length) return;
    used.add(list[0]);
    took.set(w, list.shift());
  };
  for (const w of to.words) {
    const n = norm(w.text);
    take(w, `${n}|${kin(w.piece)}`);
    if (!took.has(w)) take(w, `${n}<${w.piece}`);
  }
  // farther off, only words long enough to be worth following
  for (const w of to.words) if (!took.has(w) && norm(w.text).length > 3) take(w, norm(w.text));
  return [
    ...to.words.filter((w) => took.has(w)).map((w) => ({ kind: 'move', a: took.get(w), b: w })),
    ...from.words.filter((w) => !used.has(w)).map((w) => ({ kind: 'leave', a: w, b: spot(w, to, kin) })),
    ...to.words.filter((w) => !took.has(w)).map((w) => ({ kind: 'enter', a: spot(w, from, kin), b: w })),
  ];
}

/** the same level, whole and small, and at reading size: every word travels, those outside the window too */
export function pairSizes(small, full) {
  const there = new Map(full.words.map((w) => [`${w.piece}|${w.i}`, w]));
  const size = full.words.find((w) => /[b:]\d/.test(w.piece))?.size ?? 18;
  return small.words.flatMap((a) => {
    let b = there.get(`${a.piece}|${a.i}`);
    if (!b) {
      const r = full.rects.get(a.piece);
      if (!r) return [];
      const lines = Math.max(1, r.h / (size * 1.65));
      const line = a.at * lines;
      b = { ...a, x: r.x - r.w / 2 + (line % 1) * r.w * 0.95, y: r.y - r.h / 2 + (Math.floor(line) + 0.7) * (r.h / lines), w: (a.w * size) / a.size, size, font: a.font.replace(/[\d.]+px/, `${size}px`) };
    }
    return [{ kind: 'move', a, b }];
  });
}

/** where on the other page a word folds away to: as far through its counterpart as it is through its own piece */
function spot(w, page, kin) {
  const k = kin(w.piece);
  const there = page.byPiece.get(k);
  if (there) {
    const t = there[Math.floor(w.at * there.length)];
    return { x: t.x + t.w / 2, y: t.y };
  }
  const r = page.rects.get(k);
  return r ? { x: r.x, y: Math.max(-200, Math.min(page.height + 200, r.y)) } : { x: w.x + w.w / 2, y: w.y };
}

export function page(words, rects, height) {
  const byPiece = new Map();
  for (const w of words) byPiece.has(w.piece) ? byPiece.get(w.piece).push(w) : byPiece.set(w.piece, [w]);
  return { words, rects, height, byPiece };
}

/** a word's left, baseline, size and strength at time t; null when there is nothing to draw */
export function pose(item, t, focus) {
  const { kind, a, b } = item;
  const [x, y] = kind === 'move' ? [(a.x + b.x) / 2, (a.y + b.y) / 2] : kind === 'leave' ? [a.x, a.y] : [b.x, b.y];
  // the change spreads from the point zoomed about
  const due = (1 - EACH) * clamp(Math.hypot((x - focus.x) / 2, y - focus.y) / focus.far);
  const p = clamp((t - due) / EACH);
  const e = ease(p);
  if (kind === 'move') return { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e), scale: mix(a.size / b.size, 1, e), alpha: 1 };
  if (kind === 'leave') {
    if (p >= 0.7) return null;
    const s = mix(1, 0.25, e);
    return { x: mix(a.x + a.w / 2, b.x, e) - (a.w * s) / 2, y: mix(a.y, b.y, e), scale: s, alpha: 1 - p / 0.7 };
  }
  if (p <= 0.3) return null;
  const s = mix(0.25, 1, e);
  return { x: mix(a.x, b.x + b.w / 2, e) - (b.w * s) / 2, y: mix(a.y, b.y, e), scale: s, alpha: (p - 0.3) / 0.7 };
}

/** how wide to set a text so it makes a comfortable block: short ones narrow, up to the full measure */
export function widthFor(chars, size, leading) {
  return Math.round(Math.max(336, Math.min(664, Math.sqrt(1.7 * chars * 0.47 * size * leading))));
}

/** how wide to set a whole text made small, and in how many columns, so its lines never get endless */
export function spread(words, wide, room) {
  const far = clamp(Math.log(words / 400) / Math.log(15));
  const full = wide + Math.max(0, room - wide) * far;
  const columns = full < 600 || words < 6000 ? 1 : words < 20000 ? 2 : words < 50000 ? 3 : 4;
  return { wide: Math.round(full), columns };
}

/** where the sheet lies: it grows or shrinks with the text under it */
export const sheetAt = (a, b, t) => ({ x: mix(a.x, b.x, ease(t)), y: mix(a.y, b.y, ease(t)), w: mix(a.w, b.w, ease(t)), h: mix(a.h, b.h, ease(t)) });

/** what the sheet shows of a point: enlarged in the middle, gathered in at the edge; lift 0 is no glass at all */
export function bend(x, y, g, lift, mag = MAG) {
  const u = (2 * (x - g.x)) / g.w - 1;
  const v = (2 * (y - g.y)) / g.h - 1;
  if (Math.abs(u) >= 1 || Math.abs(v) >= 1) return { x, y, m: 1 };
  const k = (mag - 1) * lift;
  const mu = 1 + k * (1 - u ** 6);
  const mv = 1 + k * (1 - v ** 6);
  return { x: g.x + (g.w / 2) * (1 + u * mu), y: g.y + (g.h / 2) * (1 + v * mv), m: Math.min(mu, mv) };
}
