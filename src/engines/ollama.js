// Runs a model on this machine, through Ollama.
const HOST = process.env.OLLAMA_HOST_URL || 'http://127.0.0.1:11434';

export async function run({ system, source, prompt, schema, model, signal }) {
  let res;
  try {
    res = await fetch(`${HOST}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        ...(schema && { format: schema }),
        keep_alive: '30m',
        options: { temperature: 0.2, num_ctx: 16384, num_predict: 8000 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: `<source>\n${source}\n</source>\n\n${prompt}` }],
      }),
    });
  } catch (err) {
    if (signal?.aborted) throw new Error('cancelled');
    throw new Error(`Ollama is not answering at ${HOST}: ${err.cause?.code ?? err.message}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Ollama: ${body.error ?? res.status}`);
  if (body.done_reason === 'length') throw new Error(`${model} ran out of room before it finished.`);
  if (!schema) return { data: body.message.content, costUsd: 0 };
  try { return { data: JSON.parse(body.message.content), costUsd: 0 }; } catch { throw new Error(`${model} did not answer in the form asked for.`); }
}
