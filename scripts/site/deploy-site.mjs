#!/usr/bin/env node
// @ts-check
// Викладання сайту (2026-12-22): ОДИН пакет (`out-package`, обидва стани) — спершу на дзеркало rehearsal.time2fest.com,
// коротка перевірка, і лише тоді ТІ САМІ байти — на time2fest.com. Правило власника: дзеркало й домен отримують один
// коміт, одну збірку, однакові хеші файлів; різниця — лише поза пакетом (KV, vars Worker-а, сервер, noindex, годинник,
// Access). Стан сайту (KV `SITE_STATE`) команда НЕ чіпає. Документація — infra/cloudflare/site-state.md, «Викладання».
//
//   pnpm deploy:site [--package <dir>] [--rehearsal-only] [--allow-branch] [--dry-run] [--take-domain-from <holder>]
//
// 1. коміт — на origin/master (`--allow-branch` — лише з `--rehearsal-only`, для пробних запусків);
// 2. пакет збирається ОДИН раз (`build-package.mjs`) або береться готовий (`--package`, наприклад артефакт CI);
//    `/package-id.json` перераховується й має збігтися з байтами теки;
// 3. `wrangler deploy --env rehearsal --assets <пакет>`;
// 4. перевірка дзеркала: `/`, `/uk/`, сторінка країни, `/pass/`, `/api/state`, `/package-id.json` = локальний хеш;
// 5. лише якщо 4 пройшов: запобіжник (той самий хеш, чисте дерево, мораторій, тримач домену) і
//    `wrangler deploy --env production --assets <пакет> --tag full-site`; далі `https://time2fest.com/package-id.json`;
// 6. друкує коміт і хеш на обох адресах.
// Режиму «лише production» немає; аварійний відкат — `wrangler rollback` (site-state.md, «Відкат»).
// Ключ — лише зі змінної `CLOUDFLARE_API_TOKEN`; у вивід і аргументи не потрапляє.
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageHash, verifyPackageId } from './package-id.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EDGE_DIR = join(ROOT, 'workers', 'edge');
const WRANGLER_JS = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const MORATORIUM = join(ROOT, 'workers', 'prelaunch', 'MORATORIUM');

export const REHEARSAL_ORIGIN = 'https://rehearsal.time2fest.com';
export const PRODUCTION_ORIGIN = 'https://time2fest.com';
/** Мітка версії production (той самий запобіжник, що `workers/prelaunch/scripts/fullSiteGuard.mjs`). */
export const FULL_SITE_TAG = 'full-site';
export const DEFAULT_PACKAGE = 'out-package';
export const PRODUCTION_WORKER = 't2f-prelaunch';
/** Скільки чекати, поки нова версія почне відповідати (поширення по вузлах — секунди). */
export const SMOKE_ATTEMPTS = 12;
export const SMOKE_DELAY_MS = 5_000;
/** Спроби `wrangler deploy` на одне середовище і пауза між ними (повтор після «fetch failed»). */
export const DEPLOY_ATTEMPTS = 3;
export const DEPLOY_RETRY_MS = 20_000;

/**
 * @typedef {{ code: number, stdout: string }} RunResult
 * @typedef {(cmd: string, args: string[], opts: { cwd: string, env: NodeJS.ProcessEnv, capture?: boolean }) => Promise<RunResult>} Runner
 * @typedef {{
 *   packageDir: string | null,
 *   rehearsalOnly: boolean,
 *   allowBranch: boolean,
 *   dryRun: boolean,
 *   takeFrom: string | undefined,
 * }} Args
 */

/** @param {string[]} argv @returns {Args} */
export function parseArgs(argv) {
  const known = ['--package', '--rehearsal-only', '--allow-branch', '--dry-run', '--take-domain-from'];
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (!known.includes(a)) throw new Error(`unknown argument: ${a}`);
    if (a === '--package' || a === '--take-domain-from') {
      if (!argv[i + 1] || String(argv[i + 1]).startsWith('--')) throw new Error(`${a} needs a value`);
      i += 1;
    }
  }
  const val = (/** @type {string} */ n) => (argv.includes(n) ? String(argv[argv.indexOf(n) + 1]) : undefined);
  const args = {
    packageDir: val('--package') ?? null,
    rehearsalOnly: argv.includes('--rehearsal-only'),
    allowBranch: argv.includes('--allow-branch'),
    dryRun: argv.includes('--dry-run'),
    takeFrom: val('--take-domain-from'),
  };
  if (args.allowBranch && !args.rehearsalOnly) throw new Error('--allow-branch only with --rehearsal-only: a branch commit never goes to time2fest.com');
  return args;
}

/** @type {Runner} */
function realRun(cmd, args, opts) {
  return new Promise((done) => {
    const child = nodeSpawn(cmd, args, { cwd: opts.cwd, env: opts.env, shell: false, stdio: ['ignore', opts.capture ? 'pipe' : 'inherit', 'inherit'] });
    let stdout = '';
    child.stdout?.on('data', (d) => (stdout += String(d)));
    child.on('error', () => done({ code: 1, stdout }));
    child.on('close', (code) => done({ code: code ?? 1, stdout }));
  });
}

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Перевірка однієї адреси пакета на хості. Сторінки — 200 і HTML зі вставкою хоста (`window.__T2F_HOST__` з очікуваним
 * класом: доказ, що відповідає новий Worker); `/api/state` — 200 і стан; `/package-id.json` — хеш пакета.
 * @param {typeof globalThis.fetch} fetch
 * @param {string} origin
 * @param {{ hash: string, hostClass: 'rehearsal' | 'production', countryPath: string, full: boolean }} o
 * @returns {Promise<{ ok: boolean, lines: string[], servedHash: string | null }>}
 */
export async function smokeOnce(fetch, origin, o) {
  const lines = [];
  let ok = true;
  let servedHash = null;
  const get = async (/** @type {string} */ p) => {
    try {
      return await fetch(`${origin}${p}`, { headers: { 'user-agent': 't2f-deploy-site', 'cache-control': 'no-cache' }, redirect: 'follow' });
    } catch (e) {
      return { ok: false, status: 0, headers: new Headers(), text: async () => String(e), json: async () => null };
    }
  };
  const pages = o.full ? ['/', '/uk/', o.countryPath, '/pass/'] : ['/'];
  for (const p of pages) {
    const res = await get(p);
    const body = res.status === 200 ? await res.text() : '';
    const injected = body.includes(`window.__T2F_HOST__={"class":"${o.hostClass}"`);
    const good = res.status === 200 && injected;
    if (!good) ok = false;
    lines.push(`${good ? 'ok  ' : 'FAIL'} ${p} → ${res.status}${res.status === 200 && !injected ? ' (no host config: old Worker?)' : ''}`);
  }
  if (o.full) {
    const res = await get('/api/state');
    /** @type {any} */
    let body = null;
    try {
      body = res.status === 200 ? await res.json() : null;
    } catch {
      body = null;
    }
    const good = res.status === 200 && (body?.state === 'prefest' || body?.state === 'festive');
    if (!good) ok = false;
    lines.push(`${good ? 'ok  ' : 'FAIL'} /api/state → ${res.status}${good ? ` (${body.state})` : ''}`);
  }
  const res = await get('/package-id.json');
  /** @type {any} */
  let id = null;
  try {
    id = res.status === 200 ? await res.json() : null;
  } catch {
    id = null;
  }
  servedHash = typeof id?.sha256 === 'string' ? id.sha256 : null;
  const same = servedHash === o.hash;
  if (!same) ok = false;
  lines.push(`${same ? 'ok  ' : 'FAIL'} /package-id.json → ${res.status}, sha256 ${servedHash ?? '(none)'}`);
  return { ok, lines, servedHash };
}

/**
 * Сторінка країни для перевірки: перша `/country/…` з `sitemap.xml` пакета (вона точно є в пакеті).
 * @param {string} dir
 */
export function countryPathOf(dir) {
  const p = join(dir, 'sitemap.xml');
  const xml = existsSync(p) ? readFileSync(p, 'utf8') : '';
  const m = /<loc>https?:\/\/[^/<]+(\/country\/[^<]+\/)<\/loc>/.exec(xml);
  return m?.[1] ?? '/country/japan/';
}

/**
 * @param {string[]} argv
 * @param {{
 *   run?: Runner,
 *   fetch?: typeof globalThis.fetch,
 *   env?: NodeJS.ProcessEnv,
 *   log?: (s: string) => void,
 *   err?: (s: string) => void,
 *   sleep?: (ms: number) => Promise<unknown>,
 *   checkDomainHolders?: (o: any) => Promise<{ ok: true, taken: string[] } | { ok: false, message: string }>,
 *   root?: string,
 *   moratorium?: string,
 *   attempts?: number,
 * }} [deps]
 * @returns {Promise<number>} код виходу: 0 — усе, 1 — крок не вдався, 2 — відмова до будь-якої зміни
 */
export async function deploySite(argv, deps = {}) {
  const run = deps.run ?? realRun;
  const fetch = deps.fetch ?? globalThis.fetch;
  const env = deps.env ?? process.env;
  const log = deps.log ?? ((s) => console.log(s));
  const err = deps.err ?? ((s) => console.error(s));
  const wait = deps.sleep ?? sleep;
  const root = deps.root ?? ROOT;
  const moratorium = deps.moratorium ?? MORATORIUM;
  const attempts = deps.attempts ?? SMOKE_ATTEMPTS;

  /** @type {Args} */
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    err(`deploy:site — ${e instanceof Error ? e.message : e}`);
    return 2;
  }
  const git = async (/** @type {string[]} */ a) => run('git', a, { cwd: root, env, capture: true });
  const node = (/** @type {string[]} */ a, /** @type {string} */ cwd) => run(process.execPath, a, { cwd, env });

  // ---- 1. коміт ----
  const head = (await git(['rev-parse', 'HEAD'])).stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(head)) {
    err('deploy:site — git rev-parse HEAD failed');
    return 2;
  }
  const dirty = (await git(['status', '--porcelain', '--untracked-files=no'])).stdout.trim() !== '';
  if (!args.dryRun) await git(['fetch', '--quiet', 'origin', 'master']);
  const onMaster = (await git(['merge-base', '--is-ancestor', head, 'origin/master'])).code === 0;
  const plan = [
    `commit ${head}${dirty ? ' (uncommitted changes in tracked files)' : ''}, ${onMaster ? 'on origin/master' : 'NOT on origin/master'}`,
    args.packageDir ? `package: ${args.packageDir} (as given)` : `package: build once → ${DEFAULT_PACKAGE} (node scripts/site/build-package.mjs)`,
    'rehearsal: wrangler deploy --env rehearsal --assets <package>',
    `smoke ${REHEARSAL_ORIGIN}: /, /uk/, a country page, /pass/, /api/state, /package-id.json = local sha256`,
    args.rehearsalOnly
      ? 'production: skipped (--rehearsal-only)'
      : `production (only after the smoke passed): guard, wrangler deploy --env production --assets <package> --tag ${FULL_SITE_TAG}; then ${PRODUCTION_ORIGIN}/package-id.json`,
    'KV SITE_STATE: not touched',
  ];
  if (args.dryRun) {
    log('deploy:site — --dry-run, plan:');
    for (const l of plan) log(`  - ${l}`);
  }
  if (!onMaster && !args.allowBranch) {
    err(`deploy:site — refused: ${head.slice(0, 12)} is not on origin/master (--allow-branch only for --rehearsal-only trials)`);
    return 2;
  }
  if (!args.rehearsalOnly && dirty) {
    err('deploy:site — refused: tracked files have uncommitted changes; the Worker code would not match the commit');
    return 2;
  }
  if (!args.dryRun) {
    const missing = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', ...(args.rehearsalOnly ? [] : ['CLOUDFLARE_ZONE_ID'])].filter((n) => !env[n]);
    if (missing.length) {
      err(`deploy:site — missing: ${missing.join(', ')}`);
      return 2;
    }
  }

  // ---- 2. пакет ----
  const dir = resolve(root, args.packageDir ?? DEFAULT_PACKAGE);
  if (!args.packageDir && !args.dryRun) {
    log(`\ndeploy:site — build the package once (catalog: ${env.T2F_CATALOG_URL ? 'T2F_CATALOG_URL' : 'data/'})`);
    const b = await node([join(root, 'scripts', 'site', 'build-package.mjs')], root);
    if (b.code !== 0) {
      err(`deploy:site — build failed (exit ${b.code}); nothing deployed`);
      return 1;
    }
  }
  if (args.dryRun && !existsSync(dir)) {
    log(`deploy:site — --dry-run: ${dir} does not exist yet; stop here`);
    return 0;
  }
  const verified = verifyPackageId(dir);
  if (!verified.ok) {
    err(`deploy:site — refused: ${dir}: ${verified.reason}`);
    return 2;
  }
  const id = verified.id;
  if (id.commit !== head) {
    err(`deploy:site — refused: the package is from ${id.commit.slice(0, 12)}, the checkout is ${head.slice(0, 12)} (Worker and package must be one commit)`);
    return 2;
  }
  if (!existsSync(join(dir, '__fest', 'index.html')) || !existsSync(join(dir, 'index.html'))) {
    err('deploy:site — refused: not a two-state package (no index.html or __fest/index.html)');
    return 2;
  }
  log(`deploy:site — package ${dir}: commit ${id.commit}, ${id.files} files, sha256 ${id.sha256}`);
  if (args.dryRun) return 0;

  // Повтор (2026-12-22): wrangler інколи падає на «fetch failed» одразу після хешування файлів, а повтор проходить.
  // Невдале `wrangler deploy` нічого не змінює на краю (версія стає живою лише в кінці), тож повтор безпечний.
  const deployEnv = async (/** @type {'rehearsal' | 'production'} */ target) => {
    let code = 1;
    for (let i = 1; i <= DEPLOY_ATTEMPTS; i += 1) {
      log(`\ndeploy:site — wrangler deploy --env ${target}${i > 1 ? ` (attempt ${i}/${DEPLOY_ATTEMPTS})` : ''}`);
      const r = await node(
        [WRANGLER_JS, 'deploy', '--env', target, '--assets', dir, '--tag', FULL_SITE_TAG, '--message', `site package ${id.sha256.slice(0, 16)} @ ${id.commit.slice(0, 12)}`],
        EDGE_DIR,
      );
      code = r.code;
      if (code === 0) break;
      if (i < DEPLOY_ATTEMPTS) {
        err(`deploy:site — wrangler deploy --env ${target} failed (exit ${code}); retrying in ${DEPLOY_RETRY_MS / 1000} s`);
        await wait(DEPLOY_RETRY_MS);
      }
    }
    return code;
  };
  const smoke = async (/** @type {string} */ origin, /** @type {'rehearsal' | 'production'} */ hostClass, /** @type {boolean} */ full) => {
    const countryPath = countryPathOf(dir);
    /** @type {{ ok: boolean, lines: string[], servedHash: string | null }} */
    let last = { ok: false, lines: [], servedHash: null };
    for (let i = 0; i < attempts; i += 1) {
      last = await smokeOnce(fetch, origin, { hash: id.sha256, hostClass, countryPath, full });
      if (last.ok) break;
      if (i < attempts - 1) await wait(SMOKE_DELAY_MS);
    }
    log(`deploy:site — smoke ${origin}:`);
    for (const l of last.lines) log(`  ${l}`);
    return last;
  };

  // ---- 3–4. дзеркало ----
  if ((await deployEnv('rehearsal')) !== 0) {
    err('deploy:site — rehearsal deploy failed; production untouched');
    return 1;
  }
  const r = await smoke(REHEARSAL_ORIGIN, 'rehearsal', true);
  if (!r.ok) {
    err('deploy:site — rehearsal smoke failed; production untouched');
    return 1;
  }
  if (args.rehearsalOnly) {
    log(`\ndeploy:site — commit ${id.commit}\n  ${REHEARSAL_ORIGIN}: sha256 ${r.servedHash}\n  ${PRODUCTION_ORIGIN}: not deployed (--rehearsal-only)`);
    return 0;
  }

  // ---- 5. запобіжник production ----
  const again = packageHash(dir);
  if (again.hash !== id.sha256 || again.hash !== r.servedHash) {
    err('deploy:site — refused: the package changed after the rehearsal deploy, or the mirror serves another hash; production untouched');
    return 2;
  }
  if (id.dirty) {
    err('deploy:site — refused: the package was built from a tree with uncommitted changes; production untouched');
    return 2;
  }
  if (existsSync(moratorium) && env.T2F_MORATORIUM_OVERRIDE !== '1') {
    err(`deploy:site — refused: deploy moratorium for time2fest.com (${moratorium}); production untouched`);
    return 2;
  }
  const holders = deps.checkDomainHolders ?? (await import('../../workers/edge/scripts/deploy.mjs')).checkDomainHolders;
  const held = await holders({
    fetch,
    token: String(env.CLOUDFLARE_API_TOKEN),
    account: String(env.CLOUDFLARE_ACCOUNT_ID),
    zone: env.CLOUDFLARE_ZONE_ID,
    hosts: ['time2fest.com'],
    worker: PRODUCTION_WORKER,
    takeFrom: args.takeFrom,
  });
  if (!held.ok) {
    err(`deploy:site — refused: ${held.message}; production untouched`);
    return 2;
  }
  if ((await deployEnv('production')) !== 0) {
    err('deploy:site — production deploy failed; roll back with `npx wrangler rollback --env production` (workers/edge) if the site is broken');
    return 1;
  }
  const p = await smoke(PRODUCTION_ORIGIN, 'production', false);

  // ---- 6. підсумок ----
  log(`\ndeploy:site — commit ${id.commit}\n  ${REHEARSAL_ORIGIN}: sha256 ${r.servedHash}\n  ${PRODUCTION_ORIGIN}: sha256 ${p.servedHash ?? '(none)'}`);
  if (!p.ok) {
    err('deploy:site — production check failed after the deploy; look at the site, roll back with `npx wrangler rollback --env production` if needed');
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(await deploySite(process.argv.slice(2)));
}
