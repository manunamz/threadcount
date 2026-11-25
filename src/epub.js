import { unzipSync, strFromU8 } from 'fflate';
import { parseHTML, DOMParser } from 'linkedom';
import { posix } from 'node:path';
import { fromElement, number } from './blocks.js';

const MOST = 50e6;

export function fromEpub(bytes) {
  let total = 0;
  const files = unzipSync(new Uint8Array(bytes), {
    filter: (f) => {
      if (!/\.(x?html?|xml|opf)$/i.test(f.name)) return false;
      total += f.originalSize;
      if (total > MOST) throw new Error('This EPUB unpacks to too much text.');
      return true;
    },
  });
  const read = (name) => {
    if (!files[name]) throw new Error(`This EPUB is missing ${name}.`);
    return strFromU8(files[name]);
  };
  const xml = (name) => new DOMParser().parseFromString(read(name), 'text/xml');
  const all = (doc, tag) => [...doc.querySelectorAll('*')].filter((e) => e.nodeName.replace(/^.*:/, '') === tag);

  const opfName = all(xml('META-INF/container.xml'), 'rootfile')[0]?.getAttribute('full-path');
  const opf = xml(opfName);
  const items = new Map(all(opf, 'item').map((i) => [i.getAttribute('id'), i.getAttribute('href')]));
  const parts = [];
  for (const ref of all(opf, 'itemref')) {
    const href = items.get(ref.getAttribute('idref'));
    if (!href) continue;
    const name = posix.join(posix.dirname(opfName), decodeURIComponent(href));
    // the prolog and self-closing tags trip the html parser
    const html = read(name).replace(/<\?xml[^>]*\?>/, '').replace(/<(a|span|div|p|title|script)(\s[^>]*)?\/>/g, '<$1$2></$1>');
    const { document } = parseHTML(html);
    parts.push(...fromElement(document.querySelector('body') ?? document.documentElement));
  }
  return { title: all(opf, 'title')[0]?.textContent.trim(), author: all(opf, 'creator')[0]?.textContent.trim() ?? '', blocks: number(parts) };
}
