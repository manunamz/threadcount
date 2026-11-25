// Runs through the Claude API. Used when ANTHROPIC_API_KEY is set.
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

// $ per million tokens
const PRICES = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };

export async function run({ system, source, prompt, schema, model = 'claude-opus-5-5', effort = 'low', signal }) {
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 64000,
    system,
    // the source is the same at every level, so it is worth caching
    messages: [{ role: 'user', content: [{ type: 'text', text: source, cache_control: { type: 'ephemeral' } }, { type: 'text', text: prompt }] }],
    ...(schema && { thinking: { type: 'adaptive' } }),
    output_config: { effort, ...(schema && { format: { type: 'json_schema', schema } }) },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  }, { signal });
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') throw new Error('The model declined to summarize this source.');
  if (message.stop_reason === 'max_tokens') throw new Error('The summary was cut off at its length limit.');
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const u = message.usage;
  const [inP, outP] = PRICES[model] ?? [0, 0];
  const input = u.input_tokens + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0);
  return { data: schema ? JSON.parse(text) : text, costUsd: (input * inP + u.output_tokens * outP) / 1e6 };
}
