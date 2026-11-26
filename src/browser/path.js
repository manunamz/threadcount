// Just the path functions the ingest code uses, for the browser.
export const extname = (p) => p.match(/(\.[^./]+)$/)?.[1] ?? '';
const dirname = (p) => p.replace(/\/[^/]*$/, '') || (p.startsWith('/') ? '/' : '.');
function join(...parts) {
  const out = [];
  for (const seg of parts.join('/').split('/')) {
    if (seg === '..') out.pop();
    else if (seg && seg !== '.') out.push(seg);
  }
  return out.join('/');
}
export const posix = { dirname, join };
