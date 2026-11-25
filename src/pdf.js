import { getDocumentProxy } from 'unpdf';
import { number } from './blocks.js';

/** pdf.js text items gathered into lines */
function linesOf(items) {
  const lines = [];
  let line = null;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const [, , , , x, y] = it.transform;
    const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
    if (!it.str.trim()) { if (line && it.str) line.text += ' '; continue; }
    if (line && Math.abs(line.y - y) < Math.max(line.size, size) * 0.5 && x >= line.end - size * 2) {
      if (x - line.end > size * 0.2 && !line.text.endsWith(' ')) line.text += ' ';
      line.text += it.str;
      line.end = x + it.width;
      line.size = Math.max(line.size, size);
    } else {
      line = { text: it.str, x, y, end: x + it.width, size };
      lines.push(line);
    }
  }
  return lines;
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
const furniture = (text) => text.replace(/\d+/g, '#').trim();

/** lines (per page) to blocks: page furniture out, hyphens healed, gaps and size changes part paragraphs */
export function paragraphs(pages) {
  const edges = new Map();
  for (const lines of pages) {
    const ends = new Set([...lines.slice(0, 2), ...lines.slice(-2)].map((l) => furniture(l.text)));
    for (const t of ends) edges.set(t, (edges.get(t) ?? 0) + 1);
  }
  const isEdge = (lines, i) => {
    if (i > 1 && i < lines.length - 2) return false;
    const t = furniture(lines[i].text);
    return t === '#' || (pages.length > 2 && edges.get(t) >= Math.max(3, pages.length * 0.4));
  };
  const kept = pages.map((lines) => lines.filter((_, i) => !isEdge(lines, i)));
  const all = kept.flat();
  const body = median(all.map((l) => l.size));
  const gaps = kept.flatMap((ls) => ls.slice(1).map((l, i) => ls[i].y - l.y)).filter((g) => g > 0 && g < body * 3);
  const gap = median(gaps) || body * 1.2;

  const parts = [];
  let cur = null;
  let prev = null;
  for (const lines of kept) {
    let top = true;
    for (const l of lines) {
      const head = l.size > body * 1.12 || (/^(\d+(\.\d+)*\.?|[IVX]+\.)\s+[A-Z]/.test(l.text) && l.size > body * 1.05);
      // a new page or column continues the paragraph unless the last line ended a sentence
      const jump = top || (prev && l.y > prev.y);
      const broke = !cur || !prev
        || Math.abs(l.size - cur.size) > body * 0.12
        || (jump ? /[.!?:”"]$/.test(prev.text.trim()) : prev.y - l.y > gap * 1.35 || (l.x - prev.x > body * 0.8 && /[.!?:]$/.test(prev.text.trim()) && l.x - prev.x < body * 5));
      if (broke) { cur = { kind: head ? 'h' : 'p', text: '', size: l.size }; parts.push(cur); }
      const text = l.text.trim();
      cur.text = /[a-z]-$/.test(cur.text) && /^[a-z]/.test(text) ? cur.text.slice(0, -1) + text : `${cur.text} ${text}`;
      prev = l;
      top = false;
    }
  }
  return number(parts);
}

export async function fromPdf(bytes) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    pages.push(linesOf((await (await pdf.getPage(n)).getTextContent()).items));
  }
  const blocks = paragraphs(pages);
  if (!blocks.length) throw new Error('This PDF has no text layer, so it is probably a scan. OCR it first.');
  const { info } = await pdf.getMetadata().catch(() => ({ info: {} }));
  const first = pages.find((lines) => lines.length) ?? [];
  // the biggest upright type on the first page; arXiv's margin stamp is big too
  const top = first.filter((l) => !/^arXiv:/.test(l.text.trim()));
  const biggest = Math.max(...top.map((l) => l.size));
  const title = info?.Title?.trim() || top.filter((l) => l.size > biggest - 0.5).slice(0, 3).map((l) => l.text.trim()).join(' ');
  return { title, author: info?.Author?.trim() || '', blocks };
}
