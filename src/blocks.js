// A source is a flat list of blocks: { id, kind: 'h' | 'p' | 'pre', text }.
// Ids are positions, so they order the text and never collide.

export const countWords = (text) => text.match(/\S+/g)?.length ?? 0;

const tidy = (text) => text.replace(/\s+/g, ' ').trim();

const LONG = 2400;

// a wall of text parts at sentence ends, so a summary can point into it
function split(part) {
  if (part.kind === 'pre' || part.text.length <= LONG) return [part];
  const out = [''];
  for (const s of part.text.match(/[\s\S]+?(?:[.!?]["”’)]?(?=\s)|$)/g)) {
    if (out.at(-1) && out.at(-1).length + s.length > LONG / 2) out.push('');
    out[out.length - 1] += s;
  }
  return out.map((text) => ({ ...part, text }));
}

export function number(parts) {
  return parts
    .flatMap(split)
    .map(({ kind, text }) => ({ kind, text: kind === 'pre' ? text.replace(/^\n+|\s+$/g, '') : tidy(text) }))
    .filter((b) => b.text)
    .map((b, id) => ({ id, ...b }));
}

export function blockWords(blocks) {
  return blocks.reduce((n, b) => n + countWords(b.text), 0);
}

/** plain text or markdown: blank lines part paragraphs, # and CHAPTER lines are headings */
export function fromText(raw) {
  const text = ungutenberg(raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
  const parts = [];
  let lines = [];
  let fence = null;
  const flush = () => {
    const joined = lines.join('\n');
    if (joined.trim()) parts.push({ kind: isChapter(joined) ? 'h' : 'p', text: joined });
    lines = [];
  };
  for (const line of text.split('\n')) {
    const mark = line.match(/^ {0,3}(```|~~~)/)?.[1];
    if (fence) {
      if (mark === fence) { parts.push({ kind: 'pre', text: lines.join('\n') }); lines = []; fence = null; }
      else lines.push(line);
      continue;
    }
    if (mark) { flush(); fence = mark; continue; }
    const heading = line.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*$/);
    if (heading) { flush(); parts.push({ kind: 'h', text: heading[1] }); continue; }
    if (!line.trim()) { flush(); continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) flush();
    lines.push(line);
  }
  if (fence) parts.push({ kind: 'pre', text: lines.join('\n') });
  else flush();
  return number(parts);
}

const isChapter = (text) => text.length < 80 && /^\s*(chapter|book|part|section|canto|act|scene)\s+([ivxlcdm]+|\d+)\b/i.test(text);

function ungutenberg(text) {
  const start = text.match(/^\*\*\* ?START OF TH(E|IS) PROJECT GUTENBERG.*$/m);
  const end = text.match(/^\*\*\* ?END OF TH(E|IS) PROJECT GUTENBERG.*$/m);
  return text.slice(start ? start.index + start[0].length : 0, end ? end.index : undefined);
}

const BLOCK = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'NAV', 'SVG', 'BUTTON', 'FORM', 'IFRAME', 'HEAD', 'TITLE']);
const nameOf = (el) => el.nodeName.toUpperCase().replace(/^.*:/, '');
const hasBlock = (el) => [...el.childNodes].some((c) => c.nodeType === 1 && (BLOCK.has(nameOf(c)) || hasBlock(c)));

/** an html element's blocks; math reads as its TeX, table rows as one block each */
export function fromElement(root) {
  for (const m of root.querySelectorAll('math')) m.replaceWith(m.getAttribute('alttext') ?? m.textContent);
  const parts = [];
  let buf = '';
  let kind = 'p';
  const flush = () => { if (buf.trim()) parts.push({ kind, text: buf }); buf = ''; };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { buf += child.textContent.replace(/\s+/g, (s) => (/\n\s*$/.test(buf) ? '' : ' ')); continue; }
      if (child.nodeType !== 1) continue;
      const name = nameOf(child);
      if (SKIP.has(name)) continue;
      // two in a row part paragraphs
      if (name === 'BR') { if (/\n\s*$/.test(buf)) flush(); else buf += '\n'; continue; }
      if (name === 'PRE') { flush(); parts.push({ kind: 'pre', text: child.textContent }); continue; }
      if (name === 'TR') {
        flush();
        const cells = [...child.childNodes].filter((c) => c.nodeType === 1).map((c) => tidy(c.textContent)).filter(Boolean);
        if (cells.length) parts.push({ kind: 'p', text: cells.join(' | ') });
        continue;
      }
      if (!BLOCK.has(name) && !hasBlock(child)) { walk(child); continue; }
      flush();
      const was = kind;
      if (/^H[1-6]$/.test(name)) kind = 'h';
      walk(child);
      flush();
      kind = was;
    }
  };
  walk(root);
  flush();
  return number(parts);
}
