import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { parseHTML } from 'linkedom';
import { fromElement, fromText } from '../src/blocks.js';
import { fromEpub } from '../src/epub.js';
import { paragraphs } from '../src/pdf.js';
import { fromHtml } from '../src/ingest.js';
import { check, chunks, quickly, summarize } from '../src/summarize.js';
import { anchorOf, landing, scale, sentenceFor, stepFrom, stopsOf } from '../public/zoom.js';
import { fileName } from '../src/views.js';
import { draftOf } from '../public/draft.js';
import { page, pair, pose } from '../public/morph.js';

const texts = (bs) => bs.map((b) => `${b.kind}:${b.text}`);

test('text: headings, wrapped lines, lists, code and a wall of text', () => {
  assert.deepEqual(texts(fromText('# A\n\none\ntwo\n- x\n- y\n\n```\nk\n\n  v\n```\nend')), ['h:A', 'p:one two', 'p:- x', 'p:- y', 'pre:k\n\n  v', 'p:end']);
  const wall = fromText('This is a sentence. '.repeat(400));
  assert.ok(wall.length > 4 && wall.every((b) => b.text.endsWith('.')));
  assert.equal(wall.map((b) => b.text).join(' ').length, 400 * 20 - 1);
});

test('text: gutenberg wrapping is dropped', () => {
  assert.deepEqual(texts(fromText('legal\n*** START OF THE PROJECT GUTENBERG EBOOK X ***\n\nCHAPTER I\n\nHi.\n*** END OF THE PROJECT GUTENBERG EBOOK X ***\nmore')), ['h:CHAPTER I', 'p:Hi.']);
});

test('html: nesting is not repeated, br br parts, math and tables read', () => {
  const { document } = parseHTML('<html><body><div>a <b>b</b><p>c</p><ul><li><p>d</p></li></ul>e\n<br>\n<br>f<br>g</div><table><tr><td>1</td><td><math alttext="y"><mi>y</mi></math></td></tr></table><p><math alttext="x^2"><mi>x</mi></math></p></body></html>');
  assert.deepEqual(texts(fromElement(document.body)), ['p:a b', 'p:c', 'p:d', 'p:e', 'p:f g', 'p:1 | y', 'p:x^2']);
});

test('html: an article is found in its page', () => {
  const para = '<p>The quick brown fox jumps over the lazy dog, again and again, until the evening comes, and then it rests. </p>'.repeat(8);
  const got = fromHtml(`<html><head><title>T</title></head><body><nav>menu menu</nav><article><h1>T</h1>${para}</article></body></html>`);
  assert.equal(got.title, 'T');
  assert.ok(got.blocks.length >= 8 && !got.blocks.some((b) => /menu/.test(b.text)));
});

test('epub: spine order', () => {
  const zip = zipSync({
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container><rootfiles><rootfile full-path="O/c.opf"/></rootfiles></container>'),
    'O/c.opf': strToU8('<?xml version="1.0"?><package xmlns:dc="x"><metadata><dc:title>Bk</dc:title><dc:creator>Me</dc:creator></metadata><manifest><item id="b" href="b.xhtml"/><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'),
    'O/a.xhtml': strToU8('<?xml version="1.0"?><html><head><title>no</title></head><body><h1>One</h1><p><a id="x"/>first</p></body></html>'),
    'O/b.xhtml': strToU8('<html><body><p>second</p></body></html>'),
  });
  const got = fromEpub(zip);
  assert.equal(got.title, 'Bk');
  assert.equal(got.author, 'Me');
  assert.deepEqual(texts(got.blocks), ['h:One', 'p:first', 'p:second']);
});

test('pdf: hyphens heal, pages join, page numbers go', () => {
  const l = (text, y, size = 10) => ({ text, x: 50, y, end: 400, size });
  const page = (n, ...ls) => [...ls, l(String(n), 20)];
  const got = paragraphs([
    page(1, l('Title', 700, 18), l('A long para-', 660), l('graph that runs', 648), l('over the', 636)),
    page(2, l('page.', 700), l('Another one.', 670), l('It goes on', 658), l('a bit.', 646)),
  ]);
  assert.deepEqual(texts(got), ['h:Title', 'p:A long paragraph that runs over the page.', 'p:Another one. It goes on a bit.']);
});

const level = (...groups) => ({ paragraphs: [groups.map((blocks, i) => ({ text: `s${i}`, blocks }))], words: groups.length });

test('zoom: out and in comes back to the same block', () => {
  const l = level([0, 1], [4, 5, 6], [9]);
  for (const block of [0, 1, 4, 5, 6, 9]) {
    const s = l.paragraphs[0][sentenceFor(l, block)];
    assert.equal(anchorOf(s, block), block);
  }
  assert.equal(sentenceFor(l, 8), 2);
  assert.equal(anchorOf(l.paragraphs[0][1], 99), 4);
});

test('zoom: stops, steps and the scale', () => {
  const stops = stopsOf({ words: 1000, levels: { nenm: { words: 150 }, tldr: { words: 20 }, w1100: { words: 1100 } } });
  assert.deepEqual(stops.map((s) => s.key), ['tldr', 'nenm', 'fidr']);
  assert.equal(stepFrom(stops, 'tldr', -1), 'tldr');
  assert.equal(stepFrom(stops, 'nenm', 1), 'fidr');
  const s = scale(1000);
  assert.ok(Math.abs(s.words(s.at(137)) - 137) < 1e-6);
  assert.deepEqual(landing(151, stops), { key: 'nenm' });
  assert.deepEqual(landing(160, stops), { words: 160 });
  assert.deepEqual(landing(995, stops), { key: 'fidr' });
  assert.deepEqual(landing(600, stopsOf({ words: 1000, levels: { w600: { words: 662, target: 600 } } })), { key: 'w600' });
});

test('check: passages must exist, tldr is one sentence, length is soft', () => {
  const resolve = (n) => (n < 3 ? [n] : null);
  const mk = (...ss) => ({ paragraphs: [{ sentences: ss.map(([text, passages]) => ({ text, passages })) }] });
  assert.equal(check(mk(['Short and true.', [1, 7]]), { key: 'tldr', target: 30 }, resolve).problems.length, 0);
  assert.ok(check(mk(['Nothing real.', [9]]), { key: 'tldr', target: 30 }, resolve).hard);
  assert.ok(check(mk(['One.', [0]], ['Two.', [1]]), { key: 'tldr', target: 30 }, resolve).hard);
  assert.ok(check(undefined, { key: 'nenm', target: 30 }, resolve).hard);
  const short = check(mk(['Too short.', [0]]), { key: 'w100', target: 100 }, resolve);
  assert.ok(!short.hard && short.problems.length === 1);
});

test('summarize: a bad answer is retried once with its problems; twice is an error', async () => {
  const doc = { blocks: fromText('one\n\ntwo') };
  const answer = (passages) => ({ data: { levels: [{ name: 'tldr', paragraphs: [{ sentences: [{ text: 'All of it.', passages }] }] }] }, costUsd: 1 });
  let cost = 0;
  const ctx = (answers) => ({ engine: { run: async () => answers.shift() }, onCost: (c) => { cost += c; } });
  const got = await summarize(doc, [{ key: 'tldr', target: 30 }], ctx([answer([50]), answer([1])]));
  assert.deepEqual(got.tldr.paragraphs[0][0].blocks, [1]);
  assert.equal(cost, 2);
  await assert.rejects(summarize(doc, [{ key: 'tldr', target: 30 }], ctx([answer([50]), answer([])])), /failed its checks/);
});

test('summarize: a long source goes through a digest and links still reach its blocks', async () => {
  const { run } = await import('../src/engines/fake.js');
  const doc = { blocks: fromText(Array.from({ length: 60 }, (_, i) => `Paragraph number ${i} has quite a few words in it for the purpose of this test.`).join('\n\n')) };
  let calls = 0;
  const got = await summarize(doc, [{ key: 'nenm', target: 100 }], { engine: { run: (o) => { calls++; return run(o); } }, onCost: () => {}, oneCall: 1000, chunk: 1500 });
  assert.ok(calls >= chunks(doc.blocks, 1500).length + 1);
  const cited = got.nenm.paragraphs.flat().flatMap((s) => s.blocks);
  assert.ok(Math.max(...cited) > 40 && cited.every((b) => doc.blocks[b]));
  for (const s of got.nenm.paragraphs.flat()) assert.equal(doc.blocks[s.blocks[0]].text.split(' ')[2], s.text.split(' ')[2]);
});

test('every word of both pages has one path, and starts and ends in place', () => {
  const w = (text, piece, x, y, at) => ({ text, piece, x, y, at, w: 40, size: 16 });
  const a = page([w('Deep', 's:0', 0, 100, 0), w('zoom.', 's:0', 50, 100, 0.5)], new Map(), 800);
  const b = page([w('A', 'b0', 0, 100, 0), w('zoom', 'b0', 50, 100, 0.3), w('goes', 'b0', 0, 400, 0.6)], new Map(), 800);
  const items = pair(a, b, (k) => (k === 's:0' ? 'b0' : 's:0'));
  assert.deepEqual(items.map((i) => i.kind).sort(), ['enter', 'enter', 'leave', 'move']);
  const focus = { x: 0, y: 100, far: 300 };
  for (const i of items) {
    const start = pose(i, 0, focus);
    const end = pose(i, 1, focus);
    if (i.kind === 'enter') assert.equal(start, null); else assert.equal(start.x, i.a.x);
    if (i.kind === 'leave') assert.equal(end, null); else { assert.equal(end.x, i.b.x); assert.equal(end.scale, 1); }
  }
});

test('a draft is near its length, in order, and all from the source', () => {
  const blocks = Array.from({ length: 60 }, (_, id) => ({ id, kind: 'p', text: `Block ${id} opens with ten words or so in it. It then goes on for about another ten words more.` }));
  const doc = { blocks, words: 1200, levels: {} };
  for (const n of [40, 150, 600]) {
    const d = draftOf(doc, n);
    assert.ok(Math.abs(d.words - n) <= n * 0.25, `${n}: ${d.words}`);
    const all = d.paragraphs.flat();
    assert.ok(all.every((s) => blocks[s.blocks[0]].text.includes(s.text)));
    assert.deepEqual(all.map((s) => s.blocks[0]), all.map((s) => s.blocks[0]).sort((a, b) => a - b));
  }
  assert.ok(draftOf({ ...doc, blocks: blocks.slice(0, 1) }, 3).words <= 3);
});

test('a quick level is written from the shortest level long enough, and keeps its links', async () => {
  const blocks = Array.from({ length: 50 }, (_, id) => ({ id, kind: 'p', text: `Block ${id} says some words that count as words here.` }));
  const level = (n, b) => ({ words: n, paragraphs: [[{ text: `Level of ${n}.`, blocks: [b] }]] });
  const doc = { blocks, words: 500, levels: { w100: level(100, 7), w300: level(300, 9) } };
  let seen;
  const engine = { run: async ({ source }) => { seen = source; return { data: 'Sure:\n[0] Short.\n[99] No such passage.', costUsd: 0 }; } };
  const ctx = { engine, onCost() {}, most: 1e6 };
  const got = await quickly(doc, { key: 'w50', target: 50 }, ctx);
  assert.equal(seen, '[0] Level of 100.');
  assert.deepEqual(got.w50.paragraphs, [[{ text: 'Short.', blocks: [7] }]]);
  await quickly({ ...doc, levels: {} }, { key: 'w50', target: 50 }, ctx);
  assert.match(seen, /^\[49\]/m);
  await quickly({ ...doc, levels: {} }, { key: 'w50', target: 50 }, { ...ctx, most: 700 });
  assert.ok(seen.length < 1000);
});

test('a piece the small model fails is lifted; all failing is an error', async () => {
  const blocks = Array.from({ length: 60 }, (_, id) => ({ id, kind: 'p', text: `Block ${id} says some words that count as words here.` }));
  const doc = { blocks, words: 600, levels: {} };
  const engine = (bad) => ({ run: async ({ source }) => ({ data: bad(source) ? 'no idea' : '[0] Written by the model.', costUsd: 0 }) });
  const got = await quickly(doc, { key: 'w300', target: 300 }, { engine: engine((s) => s.includes('Block 0 ')), onCost() {}, most: 1e6 });
  assert.match(got.w300.paragraphs[0][0].text, /^Block \d/);
  assert.ok(got.w300.paragraphs.flat().some((s) => s.text === 'Written by the model.'));
  await assert.rejects(quickly(doc, { key: 'w300', target: 300 }, { engine: engine(() => true), onCost() {}, most: 1e6 }), /no sentence/);
});

test('files: a source is kept under its title and id', () => {
  assert.equal(fileName({ id: 'abc123def456', title: "Fenimore Cooper's Literary Offences" }), 'fenimore-coopers-literary-offences--abc123def456.json');
  assert.equal(fileName({ id: 'abc123def456', title: 'Über Café — naïve' }), 'uber-cafe-naive--abc123def456.json');
  assert.equal(fileName({ id: 'abc123def456', title: '日本語' }), 'untitled--abc123def456.json');
  assert.ok(fileName({ id: 'x', title: 'word '.repeat(40) }).split('--')[0].length <= 60);
});
