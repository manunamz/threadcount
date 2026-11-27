# threadcount

[![underhood: mech and magic](https://underhood-badge.netlify.app/badges/fully-loaded.svg)](https://underhood-badge.netlify.app)

[![Demo: opening Ada Lovelace's notes on the Analytical Engine, switching between tldr, nenm and fidr, holding the gauge so the whole text shrinks into threads and back, then following a sentence to its source](media/demo.webp)](media/demo.mp4)

Semantic zoom for text. Point it at a source and read it at any size:

- **tldr** (too long; didn't read): one sentence
- **nenm** (not enough need more): one paragraph
- **fidr** (f#@$! it, down the rabbit hole): the full source, verbatim, never rewritten by a model
- or drag the gauge to any **word count** in between

Every generated sentence is linked to the passages it condenses, so zooming happens *about a point*: zoom in on a sentence and you land on its source; zoom out and the sentence covering your place is marked.

## Run

```sh
npm install
npm start            # http://localhost:4327
```

Takes a link (article, arXiv, PDF, EPUB or plain text), pasted text, or a file. Everything you open is kept in `data/`, one file per source, named for its title.

| | |
|---|---|
| `1` `2` `3` | tldr, nenm, fidr |
| `+` `-`, pinch, ctrl/cmd scroll | one stop in or out |
| click a sentence | go to its source |
| gauge | drag, or arrows then Enter, to a word count |
| rest on a sentence | peek at its source |
| map (right edge) | click to go to that place in the source |
| `c`, `?` | copy this level, help |
| Esc | cancel |

## Static demo

`npm run build:static` builds `dist/`, which `netlify.toml` builds and publishes. `yarn demo` (or `npm run demo`) builds it and serves it at http://localhost:4328, as Netlify would. It is the reader with no server, and the sample sources in `demo/`: three public-domain classics of science, written ahead of time at a few lengths: Ada Lovelace's notes on the Analytical Engine ([Fourmilab](https://www.fourmilab.ch/babbage/sketch.html)), Michael Faraday's *The Chemical History of a Candle* ([Project Gutenberg](https://www.gutenberg.org/ebooks/14474)) and Albert Einstein's *Relativity: The Special and General Theory* ([Project Gutenberg](https://www.gutenberg.org/ebooks/30155)). Any other length is lifted from the source.

A visitor can add their own Anthropic API key to make it whole: open pasted text and files (PDF, EPUB, HTML, Markdown, text) and write any length. The key stays in their browser (for the session, or on the device if they ask) and goes only to api.anthropic.com; what they open is kept in the browser too. `src/local.js` does the server's part in the page, bundled with the ingest and writing code into `dist/local.js`. Links mostly can't be read this way, since few sites let another site's page fetch them.

To change the samples, open them in the app and copy their files from `data/` to `demo/`.

## How it works

`src/ingest.js` turns a source into numbered blocks, in code. `src/summarize.js` asks for levels whose sentences cite block numbers, checks them (real passages, one sentence for tldr, length), and retries once. Over 400k characters, the source is first condensed in pieces to a digest whose sentences keep their links. Levels are cached per source, so each is paid for once. `public/zoom.js` is the zoom's arithmetic. `public/morph.js` decides which word becomes which (by the same links) and `public/lens.js` draws it on a canvas over a linen swatch, weaving words too small to read in as threads; the page underneath is already the new level, so anything can cut the show short.

Let go of the gauge at a new length and `public/draft.js` fills it at once with whole sentences from the source, in grey, until the written level replaces it.

Word counts are written by a smaller model, from the shortest written level that is long enough (else the source), and cached like the rest. `THREADCOUNT_SMALL` names it: `claude-haiku-5-5` (default), `ollama:<model>` for one on this machine, or `off` to use the main model. `THREADCOUNT_SMALL_CHARS` is how much source it is given at once (24,000 for Ollama).

Rewrites stop at 2,500 words or 60% of the source, whichever is less; past that the text stays lifted.

## Engines

`cli` (default) uses the local `claude` login; `api` is used when `ANTHROPIC_API_KEY` is set; `fake` uses no model, for tests.

`THREADCOUNT_ENGINE`, `THREADCOUNT_MODEL` (default `claude-opus-5-5`), `THREADCOUNT_EFFORT` (default `low`), `THREADCOUNT_DATA`, `PORT`.

The server listens on this machine only and turns away requests from other sites.

## Test

```sh
npm test
npx playwright install chromium && npm run test:e2e
```

## Citations

- Orion Reed, [a semantic zoom in tldraw](https://x.com/OrionReedOne/status/1790263523857019227) (May 2024): a graph view and a text editor as two ends of one continuous spectrum.
- Anish Acharya, ["semantic zoom"](https://x.com/illscience/status/2123565303384932712) (November 2026): pinch and zoom to change how fine-grained the prose is.
- Maximillian Piras, [Zoomer](https://x.com/MVXMXM/status/2125247744549802437) (November 2026): a text editor designed for semantic zoom.

## License

MIT. See [LICENSE](LICENSE).
