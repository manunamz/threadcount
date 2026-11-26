import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { blockWords, fromElement, fromText } from './blocks.js';
import { fromEpub } from './epub.js';
import { fromPdf } from './pdf.js';

const MOST_BYTES = 40e6;
const UA = 'Mozilla/5.0 (compatible; threadcount/0.0; local reader)';

export async function ingestText(text, title) {
  return finish({ title, blocks: fromText(text) }, { kind: 'text' });
}

export async function ingestFile(name, bytes) {
  const kind = extname(name).slice(1).toLowerCase();
  return finish(await parse(kind, bytes, name), { kind: 'file', name });
}

async function parse(kind, bytes, name) {
  const base = name?.replace(/\.\w+$/, '');
  if (kind === 'pdf') { const got = await fromPdf(bytes); return { ...got, title: got.title || base }; }
  if (kind === 'epub') return fromEpub(bytes);
  const text = new TextDecoder().decode(bytes);
  if (kind === 'html' || kind === 'htm' || kind === 'xhtml') return fromHtml(text);
  if (['txt', 'md', 'markdown', 'text', ''].includes(kind)) {
    const blocks = fromText(text);
    return { title: blocks[0]?.kind === 'h' ? blocks[0].text : base, blocks };
  }
  throw new Error(`I can't read .${kind} files. Try PDF, EPUB, HTML, Markdown or plain text.`);
}

export function fromHtml(html) {
  const { document } = parseHTML(html);
  const meta = (name) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')?.trim();
  // arXiv's html is already clean, and Readability drops parts of it
  const paper = document.querySelector('article.ltx_document');
  if (paper) {
    for (const e of paper.querySelectorAll('.ltx_authors .ltx_note, .ltx_authors sup, .ltx_note_mark, .ltx_tag_note')) e.remove();
    const title = paper.querySelector('.ltx_title_document')?.textContent;
    const authors = [...paper.querySelectorAll('.ltx_personname')].map((e) => e.textContent.trim().split(/\n|\s{2,}/)[0]).slice(0, 8).join(', ');
    return { title, author: authors, blocks: fromElement(paper) };
  }
  const title = meta('og:title') || document.title;
  const author = meta('author') || '';
  const article = new Readability(document).parse();
  if (!article?.content) throw new Error('I found no article text on that page. Paste the text instead.');
  const body = parseHTML(`<!doctype html><html><body>${article.content}</body></html>`).document.body;
  return { title: article.title || title, author: article.byline || author, blocks: fromElement(body) };
}

export async function ingestUrl(raw) {
  let url;
  try { url = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error("That doesn't look like a URL."); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https addresses work.');
  const arxiv = url.hostname.replace(/^(www|export)\./, '') === 'arxiv.org' && url.pathname.match(/^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/)?.[1];
  const source = { kind: 'url', url: url.href };
  if (arxiv) {
    try {
      const got = await download(new URL(`https://arxiv.org/html/${arxiv}`));
      return finish(await parse('html', got.bytes), source);
    } catch {
      return finish(await parse('pdf', (await download(new URL(`https://arxiv.org/pdf/${arxiv}`))).bytes, arxiv), source);
    }
  }
  const { bytes, type } = await download(url);
  const ext = extname(url.pathname).slice(1).toLowerCase();
  const kind = type.includes('pdf') ? 'pdf' : type.includes('epub') ? 'epub' : type.includes('html') ? 'html'
    : type.startsWith('text/') ? 'txt' : ext;
  return finish(await parse(kind, bytes, decodeURIComponent(url.pathname.split('/').pop() || url.hostname)), source);
}

async function download(url) {
  let res;
  try {
    res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
  } catch (err) {
    throw new Error(`Could not reach ${url.hostname}: ${err.cause?.message ?? err.message}`);
  }
  if (!res.ok) throw new Error(`${url.hostname} answered ${res.status}. Paste the text or upload the file instead.`);
  const chunks = [];
  let size = 0;
  // read by hand, not for await: some browsers cannot iterate a stream
  const reader = res.body.getReader();
  for (let got = await reader.read(); !got.done; got = await reader.read()) {
    size += got.value.length;
    if (size > MOST_BYTES) { reader.cancel(); throw new Error('That source is over 40 MB.'); }
    chunks.push(got.value);
  }
  const bytes = new Uint8Array(size);
  chunks.reduce((at, c) => { bytes.set(c, at); return at + c.length; }, 0);
  return { bytes, type: res.headers.get('content-type') ?? '' };
}

function finish({ title, author = '', blocks }, source) {
  if (!blocks.length) throw new Error('There is no text in that source.');
  const fallback = blocks[0].text.split(/\s+/).slice(0, 9).join(' ');
  const id = createHash('sha256').update(JSON.stringify(blocks.map((b) => [b.kind, b.text]))).digest('hex').slice(0, 12);
  return {
    id, title: (title || fallback).replace(/\s+/g, ' ').trim().slice(0, 200), author: author.replace(/\s+/g, ' ').trim().slice(0, 200), source, blocks,
    words: blockWords(blocks), levels: {}, costUsd: 0, createdAt: Date.now(),
  };
}
