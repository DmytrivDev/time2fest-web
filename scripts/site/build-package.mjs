#!/usr/bin/env node
// Стан сайту (2026-12-22): ОДНА команда, що збирає обидва стани й пакет для Worker-а краю. Щоденні набори країн потрапляють
// в обидва стани, бо обидві збірки читають ті самі дані (`data/`, `content/prelaunch/`).
//   pnpm build:package [--flavor prod|rehearsal] [--out out-package] [--skip-prefest] [--skip-festive]
// 0. `prebuild`:  sync_tokens --check, sync_yt_loader
// 1. передстарт: `node scripts/prelaunch/build.mjs --index`            → out-prelaunch/
// 2. свято:      `node scripts/site/build.mjs --flavor <flavor>`         → out/ (prod) | out-edge-rehearsal/ (rehearsal)
// 3. пакет:      `node scripts/site/package-states.mjs --prefest out-prelaunch --festive <2> --out <out>`
// `--skip-*` — узяти вже зібраний вихід (наприклад, з артефакту CI). Важка команда (п'ять `next build`): на ноутбуці — лише
// за потреби; перед збіркою перевірити вільне місце на диску.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLAVORS } from './build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const PACKAGE_FLAVORS = ['prod', 'rehearsal'];

export function packageSteps(argv) {
  const flag = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
  const flavor = flag('--flavor', 'prod');
  if (!PACKAGE_FLAVORS.includes(flavor)) throw new Error(`--flavor must be one of ${PACKAGE_FLAVORS.join(', ')}`);
  const festive = FLAVORS[flavor].out;
  const out = flag('--out', 'out-package');
  // Те саме, що `prebuild` у package.json: токени дизайну й копія завантажувача YouTube.
  const steps = [['scripts/sync_tokens.mjs', '--check'], ['scripts/sync_yt_loader.mjs']];
  if (!argv.includes('--skip-prefest')) steps.push(['scripts/prelaunch/build.mjs', '--index']);
  if (!argv.includes('--skip-festive')) steps.push(['scripts/site/build.mjs', '--flavor', flavor]);
  steps.push(['scripts/site/package-states.mjs', '--prefest', 'out-prelaunch', '--festive', festive, '--out', out]);
  return steps;
}

function main(argv) {
  for (const step of packageSteps(argv)) {
    console.log(`\n[build:package] node ${step.join(' ')}`);
    const r = spawnSync(process.execPath, step, { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) {
      console.error(`[build:package] failed: node ${step.join(' ')} (exit ${r.status})`);
      return r.status || 1;
    }
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`[build:package] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
}
