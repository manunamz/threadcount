// A source's id needs to be stable, not secret, and the browser has no synchronous sha256: two
// 32-bit FNV-1a hashes, seeded apart, make the twelve hex digits the server's ids have.
export function createHash() {
  let text = '';
  const hash = {
    update(s) { text += s; return hash; },
    digest() {
      let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
      }
      return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
    },
  };
  return hash;
}
