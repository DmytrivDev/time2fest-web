// @ts-check
// Перший крок deploy.yml: `node infra/ops/freeze-gate.mjs [--now <ISO>]`.
// Входи — лише зі змінних середовища T2F_DEPLOY_REASON і T2F_DEPLOY_EMERGENCY ("true"), ніколи не з рядка shell.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { freezeGate, freezeState } from './lib/freeze.mjs';

const CONFIG_URL = new URL('./freeze.config.json', import.meta.url);

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {{ out?: (s: string) => void, appendFile?: (p: string, s: string) => void, config?: import('./lib/freeze.mjs').FreezeConfig }} [io]
 * @returns {number}
 */
export function runFreezeGate(argv, env, io = {}) {
  const out = io.out ?? ((/** @type {string} */ s) => console.log(s));
  const append = io.appendFile ?? ((/** @type {string} */ p, /** @type {string} */ s) => fs.appendFileSync(p, s));
  const cfg = io.config ?? JSON.parse(fs.readFileSync(CONFIG_URL, 'utf8'));
  const i = argv.indexOf('--now');
  const nowMs = i >= 0 ? Date.parse(argv[i + 1] ?? '') : Date.now();
  if (Number.isNaN(nowMs)) {
    out('freeze: invalid --now');
    return 2;
  }
  const state = freezeState(nowMs, cfg);
  const emergency = (env.T2F_DEPLOY_EMERGENCY ?? '').trim().toLowerCase() === 'true';
  const decision = freezeGate({ state, reason: env.T2F_DEPLOY_REASON, emergency });
  const emergencyUsed = decision.allow && state === 'hard';
  const lines = [`### Freeze gate`, `- state: \`${state}\``, `- decision: ${decision.allow ? 'allow' : 'DENY'}`, `- ${decision.message.replace(/[\r\n]+/g, ' ')}`];
  if (emergencyUsed) lines.push('- **EMERGENCY DEPLOY** (alarm `ops/emergency-deploy` is written by the server after success)');
  out(decision.message);
  if (env.GITHUB_STEP_SUMMARY) append(env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  return decision.allow ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = runFreezeGate(process.argv.slice(2), process.env);
}
