#!/usr/bin/env node
// SPEC-25 (D1): full-site build — one `next build` per locale (`NEXT_PUBLIC_SITE_LOCALE`, basePath `/<l>` for uk|es|fr,
// set by next.config.ts), then assembly into one output (scripts/site/assemble.mjs).
//   node scripts/site/build.mjs --flavor prod|test|int|edge-test|rehearsal [--locales en,uk,es,fr] [--out <dir>]
//                               [--skip-next] [--keep-parts]
// Per-locale exports go to `out-<flavor>-<locale>` and are removed after assembly unless --keep-parts.
// Prints per-locale wall time, export size and file count, and the same for the assembled output.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_LOCALES, applyPlan, assemblyPlan, isSafeOutDir, listFiles } from './assemble.mjs';
import { copyScenes } from '../scene-files.mjs';
import { domainHeaders, FULL_SITE_STATIC_ROUTES, redirectsFile, robotsTxt, sitemapXml } from '../prelaunch/seo-files.mjs';

// `dirname` замість `new URL('../..')`: у тестах (jsdom) глобальний URL не з Node, і fileURLToPath його не приймає.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Flavor envs = today's package.json scripts (build, build:test, build:int, build:edge:test, build:edge:rehearsal).
 * `domain: true` (SPEC-22b M2) — the build for time2fest.com: open pages indexable (`NEXT_PUBLIC_SITE_INDEX`), plus the
 * domain files of out-prelaunch (`writeDomainFiles`). Every other flavor stays noindex (`public/_headers`, `<meta robots>`).
 */
export const FLAVORS = {
  // `NEXT_PUBLIC_PASS_SALES: 'after'` - продаж паса після свята, до 14 січня (власник 2027-01-01, lib/pass/sale.ts); `NEXT_PUBLIC_STREAMS: 'off'` - без живих
  // ефірів (lib/live/streamsClosed.ts); новий сезон - прибрати.
  // Пакет для дзеркала й домену (2026-12-22): код realtime є (`NEXT_PUBLIC_REALTIME`), адреса — від Worker-а в рантаймі.
  prod: { env: { NEXT_PUBLIC_SITE_INDEX: '1', NEXT_PUBLIC_REALTIME: '1', NEXT_PUBLIC_PASS_SALES: 'after', NEXT_PUBLIC_STREAMS: 'off' }, out: 'out', domain: true },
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

/**
 * Domain files of the full site (SPEC-22b M2), the same generators as `scripts/prelaunch/build.mjs --index`:
 * `robots.txt` with the sitemap address, `sitemap.xml` (open pages × 4 locales with hreflang, `/pricing/` too),
 * `_redirects` (legacy 301s; `/pricing/` is a page, no rule), `_headers` without `X-Robots-Tag: noindex` plus `/media/*` cache and
 * security headers; country scenes (`/scenes/`) and domain media (`/media/`: banner video, OG image, photos).
 */
export function writeDomainFiles(outDir, root = ROOT) {
  const sitemap = sitemapXml(SITE_LOCALES, undefined, FULL_SITE_STATIC_ROUTES);
  writeFileSync(join(outDir, 'sitemap.xml'), sitemap.text);
  writeFileSync(join(outDir, 'robots.txt'), robotsTxt(true));
  const redirects = redirectsFile({ fullSite: true });
  writeFileSync(join(outDir, '_redirects'), redirects.text);
  const media = join(root, 'content', 'prelaunch', 'media');
  const hasMedia = existsSync(media);
  if (hasMedia) cpSync(media, join(outDir, 'media'), { recursive: true });
  const scenesDir = join(root, 'content', 'prelaunch', 'scenes');
  const scenes = existsSync(scenesDir) ? copyScenes(scenesDir, outDir) : 0;
  const headers = join(outDir, '_headers');
  writeFileSync(headers, domainHeaders(existsSync(headers) ? readFileSync(headers, 'utf8') : '', { media: hasMedia }));
  return { sitemap: sitemap.count, redirects: redirects.count, dynamic: redirects.dynamic, scenes, media: hasMedia };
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
      // `next build` дописує свою теку збірки в `include` tsconfig.json; повертаємо файл як був, щоб дерево лишалось чистим
      // і `/package-id.json` не мав `dirty: true` (SPEC-22b: доказ «той самий коміт»).
      const tsconfig = join(ROOT, 'tsconfig.json');
      const tsconfigBefore = readFileSync(tsconfig);
      const r = spawnSync(process.execPath, [nextBin, 'build'], {
        cwd: ROOT,
        stdio: 'inherit',
        env: { ...process.env, ...FLAVORS[args.flavor].env, NEXT_PUBLIC_SITE_LOCALE: locale, NEXT_DIST_DIR: dist },
      });
      writeFileSync(tsconfig, tsconfigBefore);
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
  if (FLAVORS[args.flavor].domain) {
    const d = writeDomainFiles(outDir);
    console.log(
      `[site] domain files: sitemap ${d.sitemap} URLs, _redirects ${d.redirects} rules (${d.dynamic} with *), ${d.scenes} scenes, media ${d.media ? 'copied' : 'MISSING'}`,
    );
  }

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
