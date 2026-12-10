#!/usr/bin/env node
// SPEC-25 (D1): full-site build — one `next build` per locale (`NEXT_PUBLIC_SITE_LOCALE`, basePath `/<l>` for uk|es|fr,
// set by next.config.ts), then assembly into one output (scripts/site/assemble.mjs).
//   node scripts/site/build.mjs --flavor prod|test|int|edge-test|rehearsal [--locales en,uk,es,fr] [--out <dir>]
//                               [--skip-next] [--keep-parts]
// Per-locale exports go to `out-<flavor>-<locale>` and are removed after assembly unless --keep-parts.
// Prints per-locale wall time, export size and file count, and the same for the assembled output.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_LOCALES, applyPlan, assemblyPlan, isSafeOutDir, listFiles } from './assemble.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** Flavor envs = today's package.json scripts (build, build:test, build:int, build:edge:test, build:edge:rehearsal). */
export const FLAVORS = {
  prod: { env: {}, out: 'out' },
  test: { env: { NEXT_PUBLIC_ENV: 'test' }, out: 'out-test' },
  int: { env: { NEXT_PUBLIC_ENV: 'test', NEXT_PUBLIC_API_MODE: 'http' }, out: 'out-int' },
  'edge-test': { env: { NEXT_PUBLIC_ENV: 'test', NEXT_PUBLIC_API_MODE: 'http' }, out: 'out-edge-test' },
  rehearsal: {
    env: {
      NEXT_PUBLIC_SITE_CLASS: 'rehearsal',
      NEXT_PUBLIC_ENV: 'test',
      NEXT_PUBLIC_API_MODE: 'http',
      NEXT_PUBLIC_REALTIME_URL: 'wss://rt-rehearsal.time2fest.com/connection/websocket',
    },
    out: 'out-edge-rehearsal',
  },
};

export function parseArgs(argv) {
  const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const flavor = flag('--flavor');
  if (!flavor || !(flavor in FLAVORS)) throw new Error(`--flavor must be one of ${Object.keys(FLAVORS).join(', ')}`);
  const locales = (flag('--locales') ?? SITE_LOCALES.join(',')).split(',').filter(Boolean);
  for (const l of locales) if (!SITE_LOCALES.includes(l)) throw new Error(`unknown locale: ${l}`);
  const out = flag('--out') ?? FLAVORS[flavor].out;
  if (/^out-base([\\/]|$)/.test(out.replace(/^\.[\\/]/, ''))) throw new Error('refusing to write into out-base/');
  // Same order as SITE_LOCALES so builds are reproducible regardless of the flag order.
  return {
    flavor,
    locales: SITE_LOCALES.filter((l) => locales.includes(l)),
    out,
    skipNext: argv.includes('--skip-next'),
    keepParts: argv.includes('--keep-parts'),
  };
}

function sizeOf(dir) {
  const files = listFiles(dir);
  let bytes = 0;
  for (const f of files) bytes += statSync(join(dir, f)).size;
  return { files: files.length, mb: +(bytes / 2 ** 20).toFixed(1) };
}

function main(argv) {
  const args = parseArgs(argv);
  if (!isSafeOutDir(args.out, ROOT)) {
    console.error(`[site] refusing --out ${args.out}: must be a direct child of the repo root named out or out-<name> (not out-base)`);
    return 1;
  }
  const nextBin = createRequire(join(ROOT, 'package.json')).resolve('next/dist/bin/next');
  const dirs = {};
  const report = [];
  for (const locale of args.locales) {
    const dist = `out-${args.flavor}-${locale}`;
    dirs[locale] = join(ROOT, dist);
    if (!args.skipNext) {
      const t0 = Date.now();
      console.log(`\n[site] ${args.flavor}/${locale}: next build → ${dist}`);
      const r = spawnSync(process.execPath, [nextBin, 'build'], {
        cwd: ROOT,
        stdio: 'inherit',
        env: { ...process.env, ...FLAVORS[args.flavor].env, NEXT_PUBLIC_SITE_LOCALE: locale, NEXT_DIST_DIR: dist },
      });
      if (r.status !== 0) {
        console.error(`[site] ${args.flavor}/${locale}: next build failed (exit ${r.status})`);
        return 1;
      }
      report.push({ locale, seconds: Math.round((Date.now() - t0) / 1000), ...sizeOf(dirs[locale]) });
    } else if (!existsSync(dirs[locale])) {
      console.error(`[site] --skip-next: ${dist} does not exist`);
      return 1;
    }
  }

  const outDir = join(ROOT, args.out);
  rmSync(outDir, { recursive: true, force: true });
  const exports = Object.fromEntries(args.locales.map((l) => [l, listFiles(dirs[l])]));
  const plan = assemblyPlan(exports, { publicFiles: listFiles(join(ROOT, 'public')) });
  applyPlan(plan, dirs, join(ROOT, 'public'), outDir);
  if (!args.keepParts) for (const l of args.locales) rmSync(dirs[l], { recursive: true, force: true });

  for (const r of report) console.log(`[site] ${r.locale}: ${r.seconds} s, ${r.mb} MB, ${r.files} files`);
  const total = sizeOf(outDir);
  console.log(`[site] ${args.out}: ${total.mb} MB, ${total.files} files (pruned ${plan.pruned.length} legacy legal files)`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`[site] ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
}
