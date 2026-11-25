// No model: lifts words from evenly spaced passages. For tests and interface work.
export async function run({ source, prompt, schema, signal }) {
  await new Promise((r) => setTimeout(r, Number(process.env.THREADCOUNT_FAKE_MS || 0)));
  if (signal?.aborted) throw new Error('cancelled');
  const rows = [...source.matchAll(/^\[(\d+)\] (.+)$/gm)].map((m) => ({ n: Number(m[1]), words: m[2].split(/\s+/) }));
  const long = rows.filter((r) => r.words.length > 6);
  const pool = long.length ? long : rows;
  if (!schema) {
    const target = Number(prompt.match(/(\d+) words/)[1]);
    const count = Math.max(1, Math.round(target / 18));
    return { data: Array.from({ length: count }, (_, i) => {
      const row = pool[Math.floor((i * pool.length) / count)];
      return `[${row.n}] ${Array.from({ length: Math.floor(target / count) }, (_, j) => row.words[j % row.words.length].replace(/[.!?]/g, '')).join(' ')}.`;
    }).join('\n'), costUsd: 0 };
  }
  const levels = [...prompt.matchAll(/^- "([\w:]+)":(.*)$/gm)].map(([, name, rest]) => {
    const target = Number(rest.match(/(\d+) words/)[1]);
    const count = name === 'tldr' ? 1 : Math.max(1, Math.round(target / 18));
    const each = Math.floor(target / count);
    const sentences = Array.from({ length: count }, (_, i) => {
      const row = pool[Math.floor((i * pool.length) / count)];
      const text = Array.from({ length: each }, (_, j) => row.words[j % row.words.length].replace(/[.!?]/g, '')).join(' ');
      return { text: `${text}.`, passages: [row.n] };
    });
    return { name, paragraphs: [{ sentences }] };
  });
  return { data: { levels }, costUsd: 0 };
}
