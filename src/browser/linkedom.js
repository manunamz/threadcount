// The browser has a DOM of its own; this stands in for linkedom when the ingest code is bundled for it.
export const parseHTML = (html) => ({ document: new DOMParser().parseFromString(html, 'text/html') });
const Parser = globalThis.DOMParser;
export { Parser as DOMParser };
