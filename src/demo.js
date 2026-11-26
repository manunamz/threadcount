// The static demo on this machine, as Netlify would serve it: builds dist/, then serves it as plain files.
// `yarn demo` (or `npm run demo`); PORT sets the port.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };

/** dist/ as files, nothing more: no server routes, no writing */
export function serveDist(port) {
  return createServer(async (req, res) => {
    const path = normalize(join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    const file = path === DIST + sep || path === DIST ? join(DIST, 'index.html') : path;
    if (req.method !== 'GET' || !file.startsWith(DIST + sep)) { res.writeHead(404); return res.end(); }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  }).listen(port, '127.0.0.1');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await import('./static.js');
  const port = Number(process.env.PORT || 4328);
  serveDist(port).on('listening', () => console.log(`threadcount static demo → http://localhost:${port}`));
}
