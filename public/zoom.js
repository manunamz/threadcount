// The zoom's arithmetic: no DOM, so it can be tested.
// An anchor is a block id, the one point every level can be asked about.

// a level is never changed once made
const flats = new WeakMap();
export function sentencesOf(level) {
  if (!flats.has(level)) flats.set(level, level.paragraphs.flat());
  return flats.get(level);
}

const citers = new WeakMap();
function citersOf(level) {
  if (!citers.has(level)) {
    const by = new Map();
    sentencesOf(level).forEach((s, i) => s.blocks.forEach((b, rank) => {
      if (!by.has(b) || rank < by.get(b).rank) by.set(b, { i, rank });
    }));
    citers.set(level, by);
  }
  return citers.get(level);
}

/** which sentence of a level stands for a block: one that cites it, the earlier the better, else the nearest */
export function sentenceFor(level, block) {
  const by = citersOf(level);
  if (by.has(block)) return by.get(block).i;
  let best = 0;
  let gap = Infinity;
  for (const [b, { i }] of by) if (Math.abs(b - block) < gap || (Math.abs(b - block) === gap && i < best)) { gap = Math.abs(b - block); best = i; }
  return best;
}

/** the anchor for a sentence; it stays put if the sentence already covers it, so in, out, in comes back */
export function anchorOf(sentence, current) {
  return sentence.blocks.includes(current) ? current : sentence.blocks[0];
}

/** levels smallest first, the source last; one no smaller than the source is left out */
export function stopsOf(doc) {
  const stops = Object.entries(doc.levels)
    .filter(([, l]) => l.words < doc.words)
    .map(([key, l]) => ({ key, words: l.words, target: l.target ?? l.words, draft: Boolean(l.draft) }))
    .sort((a, b) => a.words - b.words);
  return [...stops, { key: 'fidr', words: doc.words, target: doc.words, draft: false }];
}

export function stepFrom(stops, key, by) {
  const i = stops.findIndex((s) => s.key === key);
  return stops[Math.max(0, Math.min(stops.length - 1, i + by))].key;
}

/** word counts on a log scale, 0 at the surface and 1 at the source */
export function scale(words) {
  const least = Math.min(10, words / 2);
  const span = Math.log(words / least);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  return {
    at: (n) => clamp(Math.log(Math.max(n, least) / least) / span),
    words: (p) => least * Math.exp(clamp(p) * span),
  };
}

export function ticks(words) {
  const out = [];
  for (let d = 10; d < words; d *= 10) for (let m = 1; m < 10; m++) if (m * d < words) out.push({ words: m * d, major: m === 1 || m === 2 || m === 5 });
  return out;
}

/** what a word count means: a written stop all but there, by its size or the size asked for; else that count itself */
export function landing(n, stops) {
  const off = (s) => Math.min(Math.abs(s.words - n), Math.abs(s.target - n)) / n;
  const near = stops.filter((s) => !s.draft).reduce((a, b) => (off(b) < off(a) ? b : a));
  return off(near) < 0.02 ? { key: near.key } : { words: n };
}
