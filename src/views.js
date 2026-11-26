// What the reader is sent of a source, by the server or as files in the static demo.
import { MOST_WORDS, targets } from './summarize.js';

/** a whole source, with the lengths it can be written at */
export const view = ({ digest, ...doc }) => ({ ...doc, targets: targets(doc.words), mostWords: Math.min(MOST_WORDS, Math.floor(doc.words * 0.6)) });

/** the library, newest first, as the shelf lists it */
export const shelf = (docs) => [...docs].sort((a, b) => b.createdAt - a.createdAt)
  .map(({ id, title, author, words, levels }) => ({ id, title, author, words, tldr: levels.tldr?.paragraphs[0][0].text ?? '' }));
