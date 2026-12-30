#!/usr/bin/env node
// @ts-check
// Викладання сайту (2026-12-22): ОДИН пакет (`out-package`, обидва стани) — спершу на дзеркало rehearsal.time2fest.com,
// коротка перевірка, і лише тоді ТІ САМІ байти — на time2fest.com. Правило власника: дзеркало й домен отримують один
// коміт, одну збірку, однакові хеші файлів; різниця — лише поза пакетом (KV, vars Worker-а, сервер, noindex, годинник,
// Access). Стан сайту (KV `SITE_STATE`) команда НЕ чіпає. Документація — infra/cloudflare/site-state.md, «Викладання».
//
//   pnpm deploy:site [--package <dir>] [--rehearsal-only] [--allow-branch] [--dry-run] [--take-domain-from <holder>]
//                    [--previous-rehearsal <dir>] [--previous-production <dir> [--previous-worker-commit <sha>]] [--single-step]
//                    [--tooling-ahead]   (пакет з коміту-предка HEAD; між ними — лише інструменти викладання)
// Лише з ноутбука: запис живої збірки (`out-deploy/`) живе тут; у CI (GITHUB_ACTIONS/CI) — відмова.
// Крок 1 іде на ЖИВОМУ коді Worker-а (`workerCommit` запису): однаковий з HEAD — з робочої копії, інакше — `git archive`.
//
// Кожен хост — ДВОМА версіями (2026-12-23, `deploy-steps.mjs`): крок 1 — жива збірка + нові файли `/_next/static`,
// очікування 200 на нових шматках; крок 2 — нова збірка + `/_next/static` попередньої. Жива збірка хоста —
// `out-deploy/<env>/live` і `record.json`; першого разу — `--previous-<env> <тека>` (звіряється з тим, що віддає хост).
// `--single-step` — давнє викладання одним кроком (розбіжність версій на хвилину), лише свідомо.
//
// 1. коміт — на origin/master (`--allow-branch` — лише з `--rehearsal-only`, для пробних запусків);
// 2. пакет збирається ОДИН раз (`build-package.mjs`) або береться готовий (`--package`, наприклад артефакт CI);
//    `/package-id.json` перераховується й має збігтися з байтами теки;
// 3. `wrangler deploy --env rehearsal --assets <крок 1>`, очікування нових шматків, `--assets <крок 2>`;
// 4. перевірка дзеркала: `/`, `/uk/`, сторінка країни, `/pass/`, `/api/state`, `/package-id.json` = локальний хеш;
// 5. лише якщо 4 пройшов: запобіжник (той самий хеш, чисте дерево, мораторій, тримач домену) і
//    `wrangler deploy --env production --assets <пакет> --tag full-site`; далі `https://time2fest.com/package-id.json`;
// 6. друкує коміт і хеш на обох адресах.
// Режиму «лише production» немає; аварійний відкат — `wrangler rollback` (site-state.md, «Відкат»).
// Ключ — лише зі змінної `CLOUDFLARE_API_TOKEN`; у вивід і аргументи не потрапляє.
//
// `--dry-run` (2026-12-23, після run 51443869889): нічого не викладає й не змінює `out-deploy/`, але проходить ту саму
// підготовку, що й справжній запуск, — код Worker-а кожного кроку (git archive), теки обох кроків (жорсткі посилання,
// жива тека з запису, перенесені байти з хоста лише GET-ом), перевірку файлів, які wrangler читає сам
// (`wranglerReadsProblems`), і `wrangler deploy --dry-run` на кожну теку з тим самим кодом, конфігом і хуком хешів, без
// ключа Cloudflare. Усе це — у тимчасовій теці `out-dry-run-*` у корені (той самий диск: посилання, а не копії), яка
// прибирається наприкінці.
import { spawn as nodeSpawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSET_LIMITS,
  SETTLE_MS,
  STATE_DIR,
  carriedFileBody,
  checkLimits,
  composeStep1,
  composeStep2,
  envDir,
  fetchLiveBytes,
  planWorkerCode,
  prepareWorkerArchive,
  readRecord as readLiveRecord,
  restoreFromRecord,
  isStatic,
  isToolingPath,
  liveDir,
  materialize,
  pickSample,
  promote,
  readRecord,
  recordLive,
  relinkIdentical,
  servedFiles,
  sizesOf,
  staticRefs,
  verifyAgainstLive,
  verifyComposite,
  waitFor200,
  wranglerReadsProblems,
} from './deploy-steps.mjs';
import { filesOf, hashDir, hashStats, isPlaceholder, saveStore, openHashStore, wranglerEnv } from './hash-store.mjs';
import { CARRIED_FILE, PACKAGE_ID_FILE, packageHash, readPackageId, verifyPackageId } from './package-id.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EDGE_DIR = join(ROOT, 'workers', 'edge');
const WRANGLER_JS = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const MORATORIUM = join(ROOT, 'workers', 'prelaunch', 'MORATORIUM');
const PRELAUNCH_DIR = join(ROOT, 'workers', 'prelaunch');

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
 *   previous: { rehearsal?: string, production?: string },
 *   previousRecord: { rehearsal?: string, production?: string },
 *   productionOnly: boolean,
 *   skipMirror: boolean,
 *   singleStep: boolean,
 *   previousWorkerCommit: string | undefined,
 *   toolingAhead: boolean,
 * }} Args
 * @typedef {import('./deploy-steps.mjs').LiveRecord} LiveRecord
 * @typedef {import('./deploy-steps.mjs').Carried} Carried
 * @typedef {import('./package-id.mjs').PackageId} PackageId
 */

/** @param {string[]} argv @returns {Args} */
export function parseArgs(argv) {
  const valued = [
    '--package',
    '--take-domain-from',
    '--previous-rehearsal',
    '--previous-production',
    '--previous-rehearsal-record',
    '--previous-production-record',
    '--previous-worker-commit',
  ];
  const known = [...valued, '--rehearsal-only', '--production-only', '--skip-mirror', '--allow-branch', '--dry-run', '--single-step', '--tooling-ahead'];
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (!known.includes(a)) throw new Error(`unknown argument: ${a}`);
    if (valued.includes(a)) {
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
    previous: { rehearsal: val('--previous-rehearsal'), production: val('--previous-production') },
    previousRecord: { rehearsal: val('--previous-rehearsal-record'), production: val('--previous-production-record') },
    productionOnly: argv.includes('--production-only'),
    skipMirror: argv.includes('--skip-mirror'),
    singleStep: argv.includes('--single-step'),
    previousWorkerCommit: val('--previous-worker-commit'),
    toolingAhead: argv.includes('--tooling-ahead'),
  };
  if (args.allowBranch && !args.rehearsalOnly) throw new Error('--allow-branch only with --rehearsal-only: a branch commit never goes to time2fest.com');
  if (args.rehearsalOnly && (args.previous.production || args.previousRecord.production)) throw new Error('--previous-production with --rehearsal-only: production is not deployed');
  if (args.skipMirror && !args.productionOnly) throw new Error('--skip-mirror only with --production-only');
  if (args.rehearsalOnly && args.productionOnly) throw new Error('--rehearsal-only and --production-only together');
  if (args.productionOnly && (args.previous.rehearsal || args.previousRecord.rehearsal)) throw new Error('--previous-rehearsal with --production-only: the mirror is not deployed');
  for (const t of /** @type {const} */ (['rehearsal', 'production'])) {
    if (args.previous[t] && args.previousRecord[t]) throw new Error(`--previous-${t} and --previous-${t}-record together`);
  }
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
 *   stateDir?: string,
 *   now?: () => number,
 * }} [deps]
 * @returns {Promise<number>} код виходу: 0 — усе, 1 — крок не вдався, 2 — відмова до будь-якої зміни
 */
export async function deploySite(argv, deps = {}) {
  /** @type {string[]} */
  const scratch = [];
  try {
    return await deploySiteIn(argv, deps, scratch);
  } finally {
    for (const d of scratch) rmSync(d, { recursive: true, force: true });
  }
}

/**
 * @param {string[]} argv
 * @param {Parameters<typeof deploySite>[1]} deps
 * @param {string[]} scratch тимчасові теки (--dry-run), що прибираються після запуску
 * @returns {Promise<number>}
 */
async function deploySiteIn(argv, deps, scratch) {
  const run = deps.run ?? realRun;
  const fetch = deps.fetch ?? globalThis.fetch;
  const env = deps.env ?? process.env;
  const log = deps.log ?? ((s) => console.log(s));
  const err = deps.err ?? ((s) => console.error(s));
  const wait = deps.sleep ?? sleep;
  const root = deps.root ?? ROOT;
  const moratorium = deps.moratorium ?? MORATORIUM;
  const attempts = deps.attempts ?? SMOKE_ATTEMPTS;
  let stateDir = deps.stateDir ?? join(root, STATE_DIR);
  /** Куди пишуться теки кроків, код Worker-а з архіву, перенесені байти: справжній запуск — тека стану; --dry-run — тимчасова. */
  let workDir = stateDir;

  /** @type {Args} */
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    err(`deploy:site — ${e instanceof Error ? e.message : e}`);
    return 2;
  }
  // GitHub Actions (рішення власника 2026-12-23, .github/workflows/deploy-site.yml): запису на раннері немає, тож жива
  // збірка дається явно (--previous-rehearsal з артефактів її прогону CI) і звіряється з хостом; лише дзеркало.
  // Production з CI — лише --production-only (дзеркало вже має цей пакет), з окремим підтвердженням у workflow.
  const inCi = env.GITHUB_ACTIONS === 'true' || env.CI === 'true';
  if (inCi && !args.rehearsalOnly && !args.productionOnly) {
    err('deploy:site — refused: on a CI runner one host per run: --rehearsal-only or --production-only');
    return 2;
  }
  const ciTarget = args.productionOnly ? 'production' : 'rehearsal';
  if (inCi && (args.singleStep || !(args.previous[ciTarget] || args.previousRecord[ciTarget]))) {
    err(
      `deploy:site — refused: on a CI runner there is no record; give the live build with --previous-${ciTarget} <dir> or --previous-${ciTarget}-record <record.json>. No blind deploy, no --single-step`,
    );
    return 2;
  }
  const git = async (/** @type {string[]} */ a) => run('git', a, { cwd: root, env, capture: true });
  /** У --dry-run відмови збираються й друкуються в кінці плану (код 2), щоб план був повним. */
  /** @type {string[]} */
  const refusals = [];
  const refuse = (/** @type {string} */ m) => {
    if (args.dryRun) refusals.push(m);
    else err(`deploy:site — refused: ${m}`);
    return !args.dryRun;
  };
  const node = (/** @type {string[]} */ a, /** @type {string} */ cwd, /** @type {NodeJS.ProcessEnv} */ e = env) => run(process.execPath, a, { cwd, env: e });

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
    args.singleStep
      ? 'rehearsal: wrangler deploy --env rehearsal --assets <package> (--single-step: HTML and chunks may mismatch for a minute)'
      : `rehearsal: step 1 = live build + new /_next/static, wait for 200 on the new chunks; step 2 = package + previous build's /_next/static (${STATE_DIR}/rehearsal)`,
    `smoke ${REHEARSAL_ORIGIN}: /, /uk/, a country page, /pass/, /api/state, /package-id.json = local sha256`,
    args.rehearsalOnly
      ? 'production: skipped (--rehearsal-only)'
      : `production (only after the smoke passed): guard, the same two steps (${STATE_DIR}/production), --tag ${FULL_SITE_TAG}; then ${PRODUCTION_ORIGIN}/package-id.json`,
    'KV SITE_STATE: not touched',
  ];
  if (args.dryRun) {
    log('deploy:site — --dry-run, plan:');
    for (const l of plan) log(`  - ${l}`);
  }
  // Сухий прогін не вимагає master: друкує невиконану умову й перевіряє решту плану; справжній запуск — відмова.
  const masterUnmet = !onMaster && !args.allowBranch;
  if (masterUnmet && args.dryRun) log('  - commit on origin/master: NOT MET (required for the real run)');
  else if (masterUnmet && refuse(`${head.slice(0, 12)} is not on origin/master (--allow-branch only for --rehearsal-only trials)`)) return 2;
  if (!args.rehearsalOnly && dirty && refuse('tracked files have uncommitted changes; the Worker code would not match the commit')) return 2;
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
  /** @type {Map<string, string>} */
  const nextFiles = new Map();
  // Кожен файл читається один раз (паралельно); далі всі перевірки беруть хеші зі сховища.
  await hashDir(dir);
  const verified = verifyPackageId(dir, { fileHashes: nextFiles });
  if (!verified.ok) {
    err(`deploy:site — refused: ${dir}: ${verified.reason}`);
    return 2;
  }
  const id = verified.id;
  // Коміт коду Worker-а кроку 2 = коміт пакета. `--tooling-ahead`: HEAD може бути нащадком коміту пакета, якщо між ними
  // змінено лише інструменти викладання (scripts/site, tests, .github, docs, *.md) — код Worker-а тоді той самий.
  const codeCommit = id.commit;
  if (id.commit !== head && inCi) {
    log(`deploy:site — package commit ${id.commit.slice(0, 12)}, checkout ${head.slice(0, 12)}: each step's Worker code comes from its build's own commit (git archive when it differs from the checkout)`);
  } else if (id.commit !== head) {
    if (!args.toolingAhead) {
      if (refuse(`the package is from ${id.commit.slice(0, 12)}, the checkout is ${head.slice(0, 12)} (Worker and package must be one commit; --tooling-ahead if HEAD only adds deploy tooling)`)) return 2;
    } else {
      const anc = await git(['merge-base', '--is-ancestor', id.commit, head]);
      const d = await git(['diff', '--name-only', id.commit, head]);
      const changed = d.stdout.split(/\r?\n/).filter(Boolean);
      const foreign = changed.filter((f) => !isToolingPath(f));
      log(`deploy:site — --tooling-ahead: package commit ${id.commit.slice(0, 12)} → HEAD ${head.slice(0, 12)}, ${changed.length} files differ:`);
      for (const f of changed) log(`  ${isToolingPath(f) ? '    ' : 'NOT '}${f}`);
      if (anc.code !== 0 && refuse(`--tooling-ahead: package commit ${id.commit.slice(0, 12)} is not an ancestor of HEAD ${head.slice(0, 12)}`)) return 2;
      if (d.code !== 0 && refuse(`--tooling-ahead: git diff ${id.commit.slice(0, 12)} ${head.slice(0, 12)} failed`)) return 2;
      if (foreign.length && refuse(`--tooling-ahead: HEAD changes more than deploy tooling (${foreign.length} files, e.g. ${foreign.slice(0, 5).join(', ')})`)) return 2;
      if (dirty && refuse('--tooling-ahead: tracked files have uncommitted changes')) return 2;
    }
  } else if (args.toolingAhead) {
    log('deploy:site — --tooling-ahead: the package is from HEAD; nothing to check');
  }
  if (!existsSync(join(dir, '__fest', 'index.html')) || !existsSync(join(dir, 'index.html'))) {
    err('deploy:site — refused: not a two-state package (no index.html or __fest/index.html)');
    return 2;
  }
  log(`deploy:site — package ${dir}: commit ${id.commit}, ${id.files} files (${[...nextFiles.keys()].filter(isStatic).length} in /_next/static), sha256 ${id.sha256}`);
  const packageLimits = checkLimits(sizesOf(dir));
  if (packageLimits.length) {
    for (const e of packageLimits) err(`deploy:site — refused: ${e}`);
    return 2;
  }

  // ---- 2b. два кроки на кожен хост: план і теки (до будь-якого викладання) ----
  /** @type {Array<'rehearsal' | 'production'>} */
  const targets = args.rehearsalOnly ? ['rehearsal'] : args.productionOnly ? ['production'] : ['rehearsal', 'production'];
  // --production-only: дзеркало вже віддає саме цей пакет (перевірене попереднім викладанням) — інакше відмова.
  // --skip-mirror - правка одразу на time2fest.com (рішення власника 2026-12-30): дзеркало не питаємо, решта перевірок та сама.
  if (args.skipMirror) log('deploy:site — --skip-mirror: straight to production, the mirror keeps its own package');
  else if (args.productionOnly) {
    const r = await fetch(`${REHEARSAL_ORIGIN}/${PACKAGE_ID_FILE}`, { headers: { 'cache-control': 'no-cache' } }).catch(() => null);
    const sha = r && r.status === 200 ? (await r.json().catch(() => null))?.sha256 : null;
    if (sha !== id.sha256 && refuse(`--production-only: ${REHEARSAL_ORIGIN} serves ${String(sha).slice(0, 12)}, not this package ${id.sha256.slice(0, 12)}; deploy the mirror first`)) return 2;
  }
  // Жива збірка з запису (GitHub Actions): тека-заглушки з хешами запису (файли, які wrangler читає сам, — справжні байти
  // з запису), звірена з хостом. У --dry-run — у тимчасовій теці `out-dry-run-*`.
  if (args.dryRun) {
    // У корені, не в системній тимчасовій теці: той самий диск, що пакет і жива тека, — жорсткі посилання, а не копії.
    workDir = mkdtempSync(join(root, 'out-dry-run-'));
    scratch.push(workDir);
  }
  if (args.previousRecord.rehearsal || args.previousRecord.production) {
    // Запис дає живу теку заново: у --dry-run і вона — у тимчасовій теці.
    stateDir = workDir;
    for (const target of targets) {
      const f = args.previousRecord[/** @type {'rehearsal' | 'production'} */ (target)];
      if (!f) continue;
      const origin = target === 'rehearsal' ? REHEARSAL_ORIGIN : PRODUCTION_ORIGIN;
      /** @type {any} */
      let rec;
      try {
        rec = JSON.parse(readFileSync(resolve(root, f), 'utf8'));
      } catch (e) {
        err(`deploy:site — refused: --previous-${target}-record ${f}: ${e instanceof Error ? e.message : e}`);
        return 2;
      }
      if (rec?.env !== target) {
        err(`deploy:site — refused: --previous-${target}-record is a record of ${rec?.env}`);
        return 2;
      }
      const v = await restoreFromRecord({ stateDir, rec, fetch, origin });
      if (!v.ok) {
        err(`deploy:site — refused: --previous-${target}-record is not what ${origin} serves: ${v.reason}`);
        return 2;
      }
      log(
        `deploy:site — ${target}: live build from its record (package ${rec.packageId.sha256.slice(0, 12)}, ${servedFiles(rec).size - v.real.length} files as hash-only placeholders` +
          `${v.real.length ? ` + ${v.real.join(', ')} as real bytes from the record (wrangler reads them itself)` : ''}; ${v.checked} /_next/static files checked against ${origin})`,
      );
    }
  }
  /**
   * @typedef {{ mode: 'single' }
   *   | { mode: 'two', live: LiveRecord, bootstrap: { dir: string, files: Map<string, string> } | null,
   *       add: Carried[], step1Carried: Carried[], step2Carried: Carried[], step1Dir: string, step2Dir: string, liveRoot: string,
   *       code: { source: 'checkout' | 'archive', commit: string, changed?: string[] }, codeRoot: string,
   *       code2: { source: 'checkout' | 'archive', commit: string, changed?: string[] }, codeRoot2: string }} Prep
   */
  /** @type {Record<string, Prep>} */
  const prep = {};
  for (const target of targets) {
    const origin = target === 'rehearsal' ? REHEARSAL_ORIGIN : PRODUCTION_ORIGIN;
    const prevArg = args.previous[target];
    if (args.singleStep && !prevArg) {
      prep[target] = { mode: 'single' };
      log(`deploy:site — ${target}: one step (--single-step)`);
      continue;
    }
    /** @type {LiveRecord | null} */
    let live;
    /** @type {{ dir: string, files: Map<string, string> } | null} */
    let bootstrap = null;
    if (prevArg) {
      // Перший раз: жива збірка хоста — тека з аргументу; звіряється з тим, що хост віддає зараз.
      const pdir = resolve(root, prevArg);
      if (!existsSync(join(pdir, 'index.html'))) {
        err(`deploy:site — refused: --previous-${target} ${pdir}: no index.html`);
        return 2;
      }
      /** @type {Map<string, string>} */
      const files = new Map();
      await hashDir(pdir);
      /** @type {PackageId} */
      let pid;
      if (readPackageId(pdir)) {
        const v = verifyPackageId(pdir, { fileHashes: files });
        if (!v.ok) {
          err(`deploy:site — refused: --previous-${target} ${pdir}: ${v.reason}`);
          return 2;
        }
        pid = v.id;
      } else {
        // Передстартова збірка (`out-prelaunch`) посвідчення не має: хеш рахується тут, коміт невідомий.
        const h = packageHash(pdir, { fileHashes: files });
        pid = { commit: 'unknown', dirty: false, builtAt: '', files: h.files, sha256: h.hash };
      }
      const worker = existsSync(join(pdir, '__fest', 'index.html')) ? 'edge' : 'prelaunch';
      if (worker === 'prelaunch' && target !== 'production') {
        err(`deploy:site — refused: --previous-${target} is a prelaunch build (no __fest/); only time2fest.com runs the prelaunch Worker`);
        return 2;
      }
      if (worker === 'prelaunch') {
        const hf = join(pdir, '_headers');
        if (!existsSync(hf) || !readFileSync(hf, 'utf8').includes('t2f-prelaunch.:subdomain.workers.dev')) {
          log(`deploy:site — note: ${pdir}/_headers has no workers.dev noindex rule (workers/prelaunch/scripts/deploy.mjs adds it); step 1 uploads it as is`);
        }
      }
      {
        // Лише GET; і в --dry-run (план має показати, чи тека справді жива).
        const proof = await verifyAgainstLive({ fetch, origin, dir: pdir });
        if (!proof.ok) {
          err(`deploy:site — refused: --previous-${target} is not what ${origin} serves now: ${proof.reason}`);
          return 2;
        }
        log(`deploy:site — ${target}: ${pdir} matches ${origin} (${proof.checked} /_next/static files compared by sha256)`);
      }
      const workerCommit = pid.commit !== 'unknown' ? pid.commit : (args.previousWorkerCommit ?? 'unknown');
      live = { version: 1, env: target, worker, step: 0, deployedAt: '', packageId: pid, files: Object.fromEntries(files), carried: [], workerCommit };
      bootstrap = { dir: pdir, files };
    } else {
      try {
        live = readRecord(stateDir, target);
      } catch (e) {
        err(`deploy:site — refused: ${e instanceof Error ? e.message : e}`);
        return 2;
      }
      if (!live) {
        err(
          `deploy:site — refused: no record of what ${origin} serves (${join(stateDir, target, 'record.json')}). ` +
            `Give the live build with --previous-${target} <dir>, or deploy once with --single-step (HTML and chunks may mismatch for a minute)`,
        );
        return 2;
      }
      // Хост міг отримати іншу збірку не з цього ноутбука (GitHub Actions deploy-site.yml): тоді запис застарів.
      if (live.packageId.commit !== 'unknown') {
        const r = await fetch(`${origin}/${PACKAGE_ID_FILE}`, { headers: { 'cache-control': 'no-cache' } }).catch(() => null);
        const served = r && r.status === 200 ? await r.json().catch(() => null) : null;
        if (
          served?.sha256 !== live.packageId.sha256 &&
          refuse(
            `${origin} serves package ${String(served?.sha256 ?? '?').slice(0, 12)}, the record says ${live.packageId.sha256.slice(0, 12)} ` +
              `(deployed elsewhere, e.g. GitHub Actions). Re-sync: --previous-${target} <folder of the served build>`,
          )
        ) {
          return 2;
        }
      }
      const v = verifyComposite(liveDir(stateDir, target), live);
      if (!v.ok) {
        err(`deploy:site — refused: ${target} live folder does not match its record: ${v.reason}`);
        return 2;
      }
      // Жива тека з запису — тимчасова і в --dry-run: перев'язування й там (теки кроків — як у справжньому запуску).
      if (!args.dryRun || stateDir === workDir) {
        const r = relinkIdentical(liveDir(stateDir, target), v.files, dir, nextFiles);
        if (r.relinked) log(`deploy:site — ${target}: ${r.relinked} files of the live folder now share the package's copy (${Math.round(r.bytes / 2 ** 20)} MiB freed)`);
      }
    }
    if (live.worker === 'prelaunch' && target !== 'production') {
      err(`deploy:site — refused: ${target} record says the prelaunch Worker; only time2fest.com runs it`);
      return 2;
    }
    const s1 = composeStep1(live, { id, files: nextFiles });
    const s2 = composeStep2(live, { id, files: nextFiles });
    const errors = [...(s1.ok ? [] : s1.errors), ...(s2.ok ? [] : s2.errors)];
    if (!s1.ok || !s2.ok) {
      for (const e of errors) err(`deploy:site — refused (${target}): ${e}`);
      return 2;
    }
    // Код Worker-а кроку 1 — той, що живий зараз.
    const code = s1.add.length ? await planWorkerCode({ git, kind: live.worker, liveCommit: live.workerCommit, head: codeCommit }) : { source: /** @type {const} */ ('checkout'), commit: codeCommit };
    if (code.source === 'error') {
      if (refuse(`${target} step 1: ${code.reason}`)) return 2;
    }
    // Код Worker-а кроку 2 — коміту пакета.
    const code2 = codeCommit === head ? { source: /** @type {const} */ ('checkout'), commit: head } : await planWorkerCode({ git, kind: 'edge', liveCommit: codeCommit, head });
    if (code2.source === 'error') {
      if (refuse(`${target} step 2: ${code2.reason}`)) return 2;
    }
    const served = servedFiles(live).size;
    const step1Count = served + s1.add.length + 2;
    const step2Count = nextFiles.size + s2.carried.length + 2;
    log(
      `deploy:site — ${target}: live ${live.packageId.sha256.slice(0, 12)} (${live.worker} Worker, ${served} files)\n` +
        `  step 1: ${served} live + ${s1.add.length} new /_next/static = ${step1Count} files${s1.add.length ? '' : ' (nothing new: step 1 skipped)'}\n` +
        (s1.add.length
          ? `  step 1 Worker: ${live.worker === 'edge' ? `edge (--env ${target}, --tag ${FULL_SITE_TAG})` : `t2f-prelaunch (workers/prelaunch/wrangler.json, its own bindings and routes)`} code @ ${live.workerCommit.slice(0, 12)}: ${
              code.source === 'checkout' ? 'same as HEAD → from this checkout' : code.source === 'archive' ? `${code.changed.length} files differ from HEAD → git archive ${code.commit.slice(0, 12)} into ${STATE_DIR}/worker-code/` : 'UNKNOWN'
            }\n`
          : '') +
        `  step 2 Worker: edge (--env ${target}, --tag ${FULL_SITE_TAG}) code @ ${codeCommit.slice(0, 12)}${codeCommit === head ? ' (HEAD)' : ' (package commit)'}: ${
          code2.source === 'checkout' ? 'same as HEAD → from this checkout' : code2.source === 'archive' ? `${code2.changed.length} files differ from HEAD → git archive ${code2.commit.slice(0, 12)} into ${STATE_DIR}/worker-code/` : 'UNKNOWN'
        }\n` +
        `  step 2: ${nextFiles.size} package + ${s2.carried.length} carried /_next/static of ${live.packageId.sha256.slice(0, 12)} = ${step2Count} files (limit ${ASSET_LIMITS.files})`,
    );
    if (Math.max(step1Count, step2Count) > ASSET_LIMITS.files) {
      err(`deploy:site — refused (${target}): ${Math.max(step1Count, step2Count)} files in one Worker version, the limit is ${ASSET_LIMITS.files} (build + carried files)`);
      return 2;
    }
    prep[target] = {
      mode: 'two',
      live,
      bootstrap,
      add: s1.add,
      step1Carried: s1.carried,
      step2Carried: s2.carried,
      step1Dir: join(envDir(workDir, target), 'step1'),
      step2Dir: join(envDir(workDir, target), 'step2'),
      // перша жива тека (`--previous-<env>`) записується в workDir; інакше — тека стану
      liveRoot: bootstrap ? workDir : stateDir,
      code: code.source === 'error' ? { source: 'checkout', commit: head } : code,
      codeRoot: root,
      code2: code2.source === 'error' ? { source: 'checkout', commit: head } : code2,
      codeRoot2: root,
    };
  }

  // Код Worker-а кроку 1 з живого коміту, якщо він відрізняється від HEAD (одна тека на вид і коміт).
  /** @type {Map<string, string>} */
  const archives = new Map();
  for (const target of targets) {
    const p = prep[target];
    if (p.mode !== 'two') continue;
    if (p.code2.source === 'archive') {
      const k2 = `edge@${p.code2.commit}`;
      if (!archives.has(k2)) {
        const a = await prepareWorkerArchive({ run, env, root, stateDir: workDir, kind: 'edge', commit: p.code2.commit });
        if (!a.ok) {
          err(`deploy:site — refused: ${a.reason}`);
          return 2;
        }
        log(`deploy:site — edge Worker code @ ${p.code2.commit.slice(0, 12)} → ${a.codeRoot} (deps copied: ${a.deps.join(', ') || 'none'})`);
        archives.set(k2, a.codeRoot);
      }
      p.codeRoot2 = /** @type {string} */ (archives.get(k2));
    }
    if (!p.add.length || p.code.source !== 'archive') continue;
    const key = `${p.live.worker}@${p.code.commit}`;
    if (!archives.has(key)) {
      const a = await prepareWorkerArchive({ run, env, root, stateDir: workDir, kind: p.live.worker, commit: p.code.commit });
      if (!a.ok) {
        err(`deploy:site — refused (${target}): ${a.reason}`);
        return 2;
      }
      log(`deploy:site — ${p.live.worker} Worker code @ ${p.code.commit.slice(0, 12)} → ${a.codeRoot} (deps copied: ${a.deps.join(', ') || 'none'})`);
      archives.set(key, a.codeRoot);
    }
    p.codeRoot = /** @type {string} */ (archives.get(key));
  }

  // Теки кроків — жорсткі посилання на файли живої теки й пакета (місця майже не займають).
  for (const target of targets) {
    const p = prep[target];
    if (p.mode !== 'two') continue;
    if (p.bootstrap) {
      recordLive(workDir, { env: target, worker: p.live.worker, workerCommit: p.live.workerCommit, step: 0, dir: p.bootstrap.dir, packageId: p.live.packageId, files: p.bootstrap.files });
    }
    const ld = liveDir(p.liveRoot, target);
    const served = servedFiles(p.live);
    /** @type {Array<[string, string]>} */
    const s1 = [...served.keys()].map((rel) => [rel, join(ld, rel)]);
    if (existsSync(join(ld, PACKAGE_ID_FILE))) s1.push([PACKAGE_ID_FILE, join(ld, PACKAGE_ID_FILE)]);
    for (const c of p.add) s1.push([c.path, join(dir, c.path)]);
    /** @type {Array<[string, string]>} */
    const s2 = [...nextFiles.keys()].map((rel) => [rel, join(dir, rel)]);
    s2.push([PACKAGE_ID_FILE, join(dir, PACKAGE_ID_FILE)]);
    // Крок 2 — лише справжні байти: перенесені файли живої збірки, відомі лише з запису (заглушки), завантажуються з хоста
    // й звіряються з записом (розмір, sha256, хеш ассета). Будь-яка розбіжність чи не 200 — відмова до будь-якого викладання.
    const fromRecord = p.step2Carried.filter((c) => isPlaceholder(join(ld, c.path)));
    /** @type {Map<string, string>} */
    let fetched = new Map();
    if (fromRecord.length) {
      const origin = target === 'rehearsal' ? REHEARSAL_ORIGIN : PRODUCTION_ORIGIN;
      const want = [];
      for (const c of fromRecord) {
        const a = p.live.assets?.[c.path];
        if (!a) {
          err(`deploy:site — refused (${target}): ${c.path} has no asset hash in the record; step 2 needs its real bytes`);
          return 2;
        }
        want.push({ path: c.path, sha256: c.sha256, asset: a[0], size: a[1] });
      }
      const t0 = Date.now();
      const got = await fetchLiveBytes({ fetch, origin, dir: join(envDir(workDir, target), 'carried-bytes'), files: want });
      if (!got.ok) {
        err(`deploy:site — refused (${target}): step 2 needs the real bytes of the live build's /_next/static: ${got.reason}. Nothing was uploaded`);
        return 2;
      }
      fetched = got.files;
      log(`deploy:site — ${target}: ${want.length} carried files of the live build fetched from ${origin} and checked against the record (${Math.round(got.bytes / 2 ** 10)} KiB, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    }
    for (const c of p.step2Carried) s2.push([c.path, fetched.get(c.path) ?? join(ld, c.path)]);
    const m1 = p.add.length ? materialize(p.step1Dir, s1, { [CARRIED_FILE]: carriedFileBody(p.live.packageId.sha256, p.step1Carried) }) : null;
    const m2 = materialize(p.step2Dir, s2, { [CARRIED_FILE]: carriedFileBody(id.sha256, p.step2Carried) });
    const inStep2 = filesOf(p.step2Dir).filter((f) => isPlaceholder(f));
    if (inStep2.length) {
      err(`deploy:site — refused (${target}): ${inStep2.length} placeholders in the step 2 folder (e.g. ${inStep2[0]}); step 2 takes only real bytes`);
      return 2;
    }
    const v1 = m1 ? verifyComposite(p.step1Dir, { packageId: p.live.packageId, carried: p.step1Carried }) : { ok: /** @type {const} */ (true) };
    const v2 = verifyComposite(p.step2Dir, { packageId: id, carried: p.step2Carried });
    const lim = [...(m1 ? checkLimits(sizesOf(p.step1Dir)) : []), ...checkLimits(sizesOf(p.step2Dir))];
    if (!v1.ok || !v2.ok || lim.length) {
      for (const e of [...(v1.ok ? [] : [v1.reason]), ...(v2.ok ? [] : [v2.reason]), ...lim]) err(`deploy:site — refused (${target}): ${e}`);
      return 2;
    }
    // Файли, які wrangler читає сам (`_redirects`, `_headers`, `.assetsignore`), — лише справжні байти (run 51443869889:
    // заглушка `_redirects` з правами 000 у кроці 1 — EACCES у wrangler). Відмова до будь-якого викладання.
    const reads = [...(m1 ? wranglerReadsProblems(p.step1Dir) : []), ...wranglerReadsProblems(p.step2Dir)];
    if (reads.length) {
      for (const e of reads) err(`deploy:site — refused (${target}): ${e}`);
      return 2;
    }
    const copied = (m1?.copiedBytes ?? 0) + m2.copiedBytes;
    log(`deploy:site — ${target}: step folders ready (${(m1?.linked ?? 0) + m2.linked} hard links, ${(m1?.copied ?? 0) + m2.copied} copies, ${Math.round(copied / 2 ** 20)} MiB copied)`);
  }

  // Повтор (2026-12-22): wrangler інколи падає на «fetch failed» одразу після хешування файлів, а повтор проходить.
  // Невдале `wrangler deploy` нічого не змінює на краю (версія стає живою лише в кінці), тож повтор безпечний.
  const deployEnv = async (
    /** @type {'rehearsal' | 'production'} */ target,
    /** @type {string} */ assets,
    /** @type {'edge' | 'prelaunch'} */ worker,
    /** @type {string} */ message,
    /** @type {string} */ codeRoot = root,
  ) => {
    const dry = args.dryRun;
    const prelaunchConfig = join(codeRoot, 'workers', 'prelaunch', 'wrangler.json');
    const wranglerArgs = [
      ...(worker === 'edge'
        ? [WRANGLER_JS, 'deploy', '--env', target, '--assets', assets, '--tag', FULL_SITE_TAG, '--message', message]
        : [WRANGLER_JS, 'deploy', '-c', prelaunchConfig, '--assets', assets, '--message', message]),
      ...(dry ? ['--dry-run'] : []),
    ];
    // Хеші ассетів — зі сховища: wrangler їх не рахує вдруге (`wrangler-hash-hook.cjs`).
    const mapFile = join(workDir, target, 'asset-hashes.json');
    let wenv = await wranglerEnv(assets, mapFile, env);
    const askedFile = /** @type {string} */ (wenv.T2F_ASKED_FILE);
    rmSync(askedFile, { force: true });
    // --dry-run: wrangler без ключа й облікового запису — нічого не може завантажити навіть помилково.
    if (dry) for (const k of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_EMAIL', 'CLOUDFLARE_ACCOUNT_ID']) delete wenv[k];
    const st = hashStats();
    log(`deploy:site — asset hashes for wrangler: ${assets} (store: ${st.store ?? 'memory'}; this run read ${st.reads} files, ${(st.readBytes / 2 ** 20).toFixed(0)} MiB)`);
    let code = 1;
    const attempts = dry ? 1 : DEPLOY_ATTEMPTS;
    for (let i = 1; i <= attempts; i += 1) {
      log(
        `\ndeploy:site — wrangler deploy${dry ? ' --dry-run' : ''} ${worker === 'edge' ? `--env ${target}` : '(prelaunch Worker t2f-prelaunch)'} --assets ${assets}${codeRoot === root ? '' : ` (code from ${codeRoot})`}${i > 1 ? ` (attempt ${i}/${attempts})` : ''}`,
      );
      const cwd = codeRoot === root ? (worker === 'edge' ? EDGE_DIR : PRELAUNCH_DIR) : join(codeRoot, 'workers', worker);
      const r = await node(wranglerArgs, cwd, wenv);
      code = r.code;
      if (code === 0) break;
      // Cloudflare просить байти файлів живої збірки, відомих лише з запису (2026-12-24: шматки, перенесені з позаминулої
      // збірки): беремо їх з хоста, звіряємо з записом (розмір, sha256, хеш ассета), кладемо замість заглушок і повторюємо.
      if (existsSync(askedFile)) {
        if (i === attempts) break;
        const p = prep[target];
        if (p.mode !== 'two') break;
        const served = servedFiles(p.live);
        const want = [];
        for (const path of /** @type {string[]} */ (JSON.parse(readFileSync(askedFile, 'utf8')))) {
          const a = p.live.assets?.[path];
          const sha256 = served.get(path);
          if (!a || !sha256) {
            err(`deploy:site — ${target}: Cloudflare asks for ${path}, which the live record does not describe; stopping`);
            return code;
          }
          want.push({ path, sha256, asset: a[0], size: a[1] });
        }
        const origin = target === 'rehearsal' ? REHEARSAL_ORIGIN : PRODUCTION_ORIGIN;
        const got = await fetchLiveBytes({ fetch, origin, dir: join(envDir(workDir, target), 'asked-bytes'), files: want });
        if (!got.ok) {
          err(`deploy:site — ${target}: Cloudflare asks for files of the live build, and their bytes can't be taken from ${origin}: ${got.reason}`);
          return code;
        }
        for (const [path, from] of got.files) {
          rmSync(join(assets, path), { force: true });
          copyFileSync(from, join(assets, path));
        }
        rmSync(askedFile, { force: true });
        wenv = await wranglerEnv(assets, mapFile, env);
        log(`deploy:site — ${target}: ${want.length} files Cloudflare asked for fetched from ${origin} and checked against the record; trying again`);
        continue;
      }
      if (i < attempts) {
        err(`deploy:site — wrangler deploy (${target}) failed (exit ${code}); retrying in ${DEPLOY_RETRY_MS / 1000} s`);
        await wait(DEPLOY_RETRY_MS);
      }
    }
    return code;
  };
  if (args.dryRun) {
    // Те, що справжній запуск передасть wrangler, — тут `wrangler deploy --dry-run`: той самий код, конфіг, теки й хук.
    // Помилка читання файлів теки (права, заглушка, каталог замість файлу), конфігу чи збирання коду — видно тут.
    for (const target of targets) {
      const p = prep[target];
      if (p.mode !== 'two') continue;
      const steps = /** @type {Array<[string, string, 'edge' | 'prelaunch', string]>} */ ([
        ...(p.add.length ? [['step 1', p.step1Dir, p.live.worker, p.codeRoot]] : []),
        ['step 2', p.step2Dir, 'edge', p.codeRoot2],
      ]);
      for (const [name, assets, worker, codeRoot] of steps) {
        const c = await deployEnv(target, assets, worker, `dry run ${name}`, codeRoot);
        if (c === 0) log(`deploy:site — ${target} ${name}: wrangler deploy --dry-run passed`);
        else refusals.push(`${target} ${name}: wrangler deploy --dry-run failed (exit ${c}); see its output above`);
      }
    }
    log(`deploy:site — --dry-run: nothing deployed, out-deploy/ untouched${refusals.length ? '; the real run would refuse:' : ''}`);
    for (const m of refusals) log(`  - ${m}`);
    if (refusals.length) log(`deploy:site — dry run status: WOULD REFUSE (${refusals.length} problem${refusals.length > 1 ? 's' : ''} above)`);
    else if (masterUnmet) log('deploy:site — dry run status: PLAN OK; the real run still requires the commit on origin/master (NOT MET)');
    else log('deploy:site — dry run status: PLAN OK; the real run would proceed');
    return refusals.length ? 2 : 0;
  }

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
  /** Шматки, на які посилаються `/` і `/uk/` нової збірки (обидва стани), — у вибірку першими. */
  const keyRefs = new Set(
    ['index.html', 'uk/index.html', '__fest/index.html', '__fest/uk/index.html']
      .filter((f) => existsSync(join(dir, f)))
      .flatMap((f) => staticRefs(readFileSync(join(dir, f), 'utf8'))),
  );

  /**
   * Викладання на один хост: крок 1, очікування, крок 2 (або один крок), перевірка.
   * @param {'rehearsal' | 'production'} target
   * @returns {Promise<{ code: number, servedHash: string | null }>}
   */
  const deployTarget = async (target) => {
    const origin = target === 'rehearsal' ? REHEARSAL_ORIGIN : PRODUCTION_ORIGIN;
    const p = prep[target];
    const label = `site package ${id.sha256.slice(0, 16)} @ ${id.commit.slice(0, 12)}`;
    if (p.mode === 'single') {
      if ((await deployEnv(target, dir, 'edge', label)) !== 0) return { code: 1, servedHash: null };
      recordLive(stateDir, { env: target, worker: 'edge', workerCommit: codeCommit, workerSource: 'checkout', step: 2, dir, packageId: id, files: nextFiles });
    } else {
      // ---- крок 1: жива збірка + нові /_next/static ----
      if (p.add.length) {
        const msg = `step 1/2: live ${p.live.packageId.sha256.slice(0, 16)} + ${p.add.length} new static of ${id.sha256.slice(0, 16)}`;
        if ((await deployEnv(target, p.step1Dir, p.live.worker, msg, p.codeRoot)) !== 0) {
          err(`deploy:site — ${target} step 1 failed; the host still serves the live build`);
          return { code: 1, servedHash: null };
        }
        promote(
          stateDir,
          p.step1Dir,
          { ...p.live, step: 1, deployedAt: new Date().toISOString(), carried: p.step1Carried, history: readLiveRecord(stateDir, target)?.history ?? [] },
          { step: 1, worker: p.live.worker, workerCommit: p.code.commit, workerSource: p.code.source },
        );
        const added = p.add.map((c) => `/${c.path}`);
        const sample = [...new Set([...added.filter((u) => keyRefs.has(u)), ...pickSample(added)])];
        log(`deploy:site — ${target}: waiting for ${sample.length} of ${added.length} new /_next/static files to answer 200`);
        const w = await waitFor200({ fetch, origin, paths: sample, sleep: wait, now: deps.now });
        if (!w.ok) {
          err(`deploy:site — ${target}: the new chunks are not served after ${Math.round(w.elapsedMs / 1000)} s; step 2 NOT done (the host serves the live build + new files):`);
          for (const f of w.failures.slice(0, 20)) err(`  ${f}`);
          return { code: 1, servedHash: null };
        }
        log(`deploy:site — ${target}: new chunks 200 in ${w.rounds} rounds (${w.checks} requests, ${Math.round(w.elapsedMs / 1000)} s); settling ${SETTLE_MS / 1000} s for other edge locations`);
        await wait(SETTLE_MS);
      } else {
        log(`deploy:site — ${target}: step 1 skipped (no new /_next/static files)`);
      }
      // ---- крок 2: нова збірка + /_next/static попередньої ----
      const msg2 = `${label} + ${p.step2Carried.length} carried static of ${p.live.packageId.sha256.slice(0, 16)}`;
      const ph = filesOf(p.step2Dir).find((f) => isPlaceholder(f));
      if (ph) {
        err(`deploy:site — ${target} step 2 refused before wrangler: ${ph} is a placeholder; step 2 takes only real bytes`);
        return { code: 1, servedHash: null };
      }
      if ((await deployEnv(target, p.step2Dir, 'edge', msg2, p.codeRoot2)) !== 0) {
        err(`deploy:site — ${target} step 2 failed; the host serves the live build${p.add.length ? ' + the new chunks (step 1)' : ''}`);
        return { code: 1, servedHash: null };
      }
      promote(
        stateDir,
        p.step2Dir,
        {
          version: 1,
          env: target,
          worker: 'edge',
          step: 2,
          deployedAt: new Date().toISOString(),
          packageId: id,
          files: Object.fromEntries(nextFiles),
          carried: p.step2Carried,
          workerCommit: codeCommit,
          history: readLiveRecord(stateDir, target)?.history ?? [],
        },
        { step: 2, worker: 'edge', workerCommit: codeCommit, workerSource: p.code2.source },
      );
    }
    const s = await smoke(origin, target, target === 'rehearsal');
    if (!s.ok) return { code: 1, servedHash: s.servedHash };
    if (p.mode === 'two' && p.step2Carried.length) {
      const old = pickSample(p.step2Carried.map((c) => `/${c.path}`));
      const w = await waitFor200({ fetch, origin, paths: old, rounds: 1, sleep: wait, now: deps.now, timeoutMs: 60_000 });
      log(`deploy:site — ${target}: previous build's chunks ${w.ok ? `200 (${old.length} checked)` : 'NOT served:'}`);
      if (!w.ok) {
        for (const f of w.failures.slice(0, 20)) err(`  ${f}`);
        return { code: 1, servedHash: s.servedHash };
      }
    }
    return { code: 0, servedHash: s.servedHash };
  };

  // ---- 3–4. дзеркало ----
  const r = args.productionOnly ? { code: 0, servedHash: id.sha256 } : await deployTarget('rehearsal');
  if (r.code !== 0) {
    err('deploy:site — rehearsal deploy or smoke failed; production untouched');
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
  const p = await deployTarget('production');

  // ---- 6. підсумок ----
  log(`\ndeploy:site — commit ${id.commit}\n  ${REHEARSAL_ORIGIN}: ${args.skipMirror ? 'not asked (--skip-mirror)' : `sha256 ${r.servedHash}`}\n  ${PRODUCTION_ORIGIN}: sha256 ${p.servedHash ?? '(none)'}`);
  if (p.code !== 0) {
    err('deploy:site — production deploy or check failed; look at the site, roll back with `npx wrangler rollback --env production` (workers/edge) if needed');
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  // --dry-run нічого не пише, і сховище хешів теж: лише читає.
  openHashStore(undefined, { readOnly: process.argv.includes('--dry-run') });
  const code = await deploySite(process.argv.slice(2));
  saveStore();
  process.exit(code);
}
