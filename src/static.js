// Builds the static demo into dist/: the reader as it is, and the sample sources in demo/ as files to
// fetch in place of the server. Nothing in it can write, so only the lengths already in demo/ are written.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shelf, view } from './views.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');

const docs = [];
for (const f of (await readdir(join(ROOT, 'demo'))).filter((f) => f.endsWith('.json'))) docs.push(JSON.parse(await readFile(join(ROOT, 'demo', f), 'utf8')));

await rm(OUT, { recursive: true, force: true });
await cp(join(ROOT, 'public'), OUT, { recursive: true });
await mkdir(join(OUT, 'api', 'docs'), { recursive: true });
await writeFile(join(OUT, 'api', 'docs.json'), JSON.stringify({ engine: 'static', docs: shelf(docs) }));
for (const d of docs) await writeFile(join(OUT, 'api', 'docs', `${d.id}.json`), JSON.stringify(view(d)));

// the page learns it is static from here
const page = join(OUT, 'index.html');
await writeFile(page, (await readFile(page, 'utf8')).replace('<head>', '<head>\n<meta name="threadcount-static" content="1">'));
console.log(`dist/: ${docs.length} sources`);
