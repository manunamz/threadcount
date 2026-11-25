// Runs through the local `claude` CLI, with whatever login Claude Code has. No tools.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = process.env.THREADCOUNT_CLAUDE_BIN || 'claude';

export function run({ system, source, prompt, schema, model = 'claude-opus-5-5', effort = 'low', signal }) {
  const args = [
    '-p', '--output-format', 'json', ...(schema ? ['--json-schema', JSON.stringify(schema)] : []),
    '--system-prompt', system, '--tools', '', '--setting-sources', '', '--strict-mcp-config',
    '--no-session-persistence', '--model', model, '--effort', effort,
  ];
  // an empty cwd, so no project's CLAUDE.md is picked up
  const cwd = mkdtempSync(join(tmpdir(), 'threadcount-'));
  return new Promise((resolve, reject) => {
    const child = spawn(BIN, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const kill = () => child.kill('SIGTERM');
    signal?.addEventListener('abort', kill, { once: true });
    if (signal?.aborted) kill();
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (c) => { out += c; });
    child.stderr.setEncoding('utf8').on('data', (c) => { err += c; });
    child.stdin.on('error', () => {});
    child.on('error', (e) => { rmSync(cwd, { recursive: true, force: true }); reject(e); });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', kill);
      rmSync(cwd, { recursive: true, force: true });
      if (signal?.aborted) return reject(new Error('cancelled'));
      let msg;
      try {
        const parsed = JSON.parse(out);
        msg = Array.isArray(parsed) ? parsed.find((m) => m.type === 'result') : parsed;
      } catch { /* reported below */ }
      if (!msg) return reject(new Error(`claude exited ${code}: ${(err || out).slice(-400) || 'no output'}`));
      if (msg.is_error || (schema && !msg.structured_output)) return reject(new Error(`claude: ${msg.subtype ?? 'error'}: ${String(msg.result ?? '').slice(0, 300)}`));
      resolve({ data: schema ? msg.structured_output : msg.result, costUsd: msg.total_cost_usd ?? 0 });
    });
    child.stdin.end(`<source>\n${source}\n</source>\n\n${prompt}`);
  });
}
