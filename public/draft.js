// A stand-in at a word count, until the written level comes: whole sentences, lifted as they are.

const count = (s) => s.split(/\s+/).filter(Boolean).length;

/** the sentences a draft can draw on: the next level down if there is one, else the source */
function poolOf(doc, words) {
  const deeper = Object.values(doc.levels)
    .filter((l) => !l.draft && l.words > words && l.words < doc.words)
    .sort((a, b) => a.words - b.words)[0];
  if (deeper) return deeper.paragraphs.flat().map((s) => ({ text: s.text, blocks: s.blocks, rank: 0 }));
  const cited = new Set(Object.values(doc.levels).filter((l) => !l.draft).flatMap((l) => l.paragraphs.flat().flatMap((s) => s.blocks)));
  const prose = doc.blocks.filter((b) => b.kind === 'p');
  return (prose.length ? prose : doc.blocks).flatMap((b) =>
    (b.text.match(/[\s\S]+?(?:[.!?]["')\]]*(?=\s+["'(\[]?\p{Lu})|$)/gu) ?? [b.text]).map((t, i) => ({ text: t.trim(), blocks: [b.id], rank: i + (cited.has(b.id) ? 0 : 1.5) }))).filter((s) => s.text);
}

/** halves of the order, then quarters, and so on: any start of it is spread evenly */
function spread(n) {
  const bits = Math.ceil(Math.log2(Math.max(2, n)));
  return Array.from({ length: 2 ** bits }, (_, i) => {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    return r;
  }).filter((i) => i < n);
}

export function draftOf(doc, target) {
  const pool = poolOf(doc, target).map((s, at) => ({ ...s, at, words: count(s.text) }));
  const turn = new Map(spread(pool.length).map((i, t) => [i, t]));
  const order = [...pool].sort((a, b) => a.rank - b.rank || turn.get(a.at) - turn.get(b.at));
  const took = [];
  let words = 0;
  for (const s of order) {
    if (words + s.words > target * 1.08) continue;
    took.push(s);
    words += s.words;
    if (words >= target * 0.95) break;
  }
  // shorter than any sentence: the shortest one, cut
  if (!took.length) {
    const s = pool.reduce((a, b) => (b.words < a.words ? b : a));
    took.push({ ...s, text: `${s.text.split(/\s+/).slice(0, target).join(' ')}…` });
    words = Math.min(s.words, target);
  }
  took.sort((a, b) => a.at - b.at);
  const paragraphs = [[]];
  let size = 0;
  for (const s of took) {
    if (size > 110) { paragraphs.push([]); size = 0; }
    paragraphs.at(-1).push({ text: s.text, blocks: s.blocks });
    size += s.words;
  }
  return { paragraphs, words, target, draft: true };
}
