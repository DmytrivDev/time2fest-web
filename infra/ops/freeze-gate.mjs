// @ts-check
// Перший крок deploy.yml: `node infra/ops/freeze-gate.mjs [--now <ISO>]`.
// Входи — лише зі змінних середовища T2F_DEPLOY_REASON і T2F_DEPLOY_EMERGENCY ("true"), ніколи не з рядка shell.
// Код виходу: 0 — дозволено, 1 — заборонено, 2 — хибний --now або конфігурація (ворота закриті).
// Запис аварійного розгортання — підсумок прогону GitHub (EMERGENCY DEPLOY, причина) і run-name; окремої тривоги
// сервера немає (рецензія безпеки S5).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { freezeConfigError, freezeGate, freezeState } from './lib/freeze.mjs';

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
  /** @type {unknown} */
  let cfg;
  try {
    cfg = 'config' in io ? io.config : JSON.parse(fs.readFileSync(CONFIG_URL, 'utf8'));
  } catch {
    cfg = null;
  }
  const cfgError = freezeConfigError(cfg);
  if (cfgError) {
    out(cfgError);
    return 2;
  }
  const config = /** @type {import('./lib/freeze.mjs').FreezeConfig} */ (cfg);
  const i = argv.indexOf('--now');
  const nowMs = i >= 0 ? Date.parse(argv[i + 1] ?? '') : Date.now();
  if (Number.isNaN(nowMs)) {
    out('freeze: invalid --now');
    return 2;
  }
  const state = freezeState(nowMs, config);
  const emergency = (env.T2F_DEPLOY_EMERGENCY ?? '').trim().toLowerCase() === 'true';
  const decision = freezeGate({ state, reason: env.T2F_DEPLOY_REASON, emergency });
  const emergencyUsed = decision.allow && state === 'hard';
  // S9: the reason goes into inline code with backticks and line breaks removed (no Markdown injection).
  const reason = (env.T2F_DEPLOY_REASON ?? '').replace(/`/g, '').replace(/[\r\n]+/g, ' ').trim();
  const lines = [`### Freeze gate`];
  // S5: the run summary (with the run-name) is the record of an emergency deploy; make it impossible to miss.
  if (emergencyUsed) lines.push('', '## EMERGENCY DEPLOY', '', `> **EMERGENCY DEPLOY during the hard freeze.** Reason: \`${reason}\``, '');
  lines.push(`- state: \`${state}\``, `- decision: ${decision.allow ? 'allow' : 'DENY'}`);
  if (reason) lines.push(`- reason: \`${reason}\``);
  out(decision.message);
  if (env.GITHUB_STEP_SUMMARY) append(env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  return decision.allow ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = runFreezeGate(process.argv.slice(2), process.env);
}
