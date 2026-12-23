#!/usr/bin/env node
// @ts-check
// Пакет сайту з артефактів CI на ноутбук, де мало місця (2026-12-23). verify.yml кладе пакет чотирма артефактами:
// site-shared (media/, scenes/, emoji/), site-en (решта кореня), site-uk (uk/, __fest/uk/), site-es-fr (es/, fr/,
// __fest/es/, __fest/fr/). Тут вони завантажуються ПО ОДНОМУ: zip → розпакування в нову теку пакета → кожен файл, що за
// sha256 однаковий з тим самим шляхом старої збірки, замінюється жорстким посиланням НА файл старої збірки → zip видаляється.
// Стару збірку не змінюємо (лише читаємо і додаємо їй імен-посилань); видаляємо лише те, що створили самі.
//   node scripts/site/fetch-package.mjs --run <id> --out out-package-<x> [--dedupe-against <стара збірка>]
//                                       [--repo DmytrivDev/time2fest-web] [--dry-run]
// Місце: перед стартом і перед кожною частиною — вільне ≥ (розпакована частина + її zip + 2 ГБ запасу); розмір частини —
// за старою збіркою (ті самі шляхи), інакше zip × 4. Токен — з `gh auth token`, у вивід не потрапляє.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, linkSync, mkdirSync, rmSync, statSync, statfsSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { isSafeOutDir } from './assemble.mjs';
import { hashFiles, hashStats, saveStore, openHashStore } from './hash-store.mjs';
import { fileSha256, verifyPackageId, walk } from './package-id.mjs';

export const DEFAULT_REPO = 'DmytrivDev/time2fest-web';
export const MARGIN_BYTES = 2 * 2 ** 30;
/** Коли старої збірки немає: розпакований розмір ≈ zip × 4. */
export const UNZIP_RATIO = 4;

/** Частини пакета в порядку завантаження і правило «чий шлях». */
export const PARTS = [
  { name: 'site-shared', owns: (/** @type {string} */ rel) => /^(media|scenes|emoji)\//.test(rel) },
  { name: 'site-en', owns: (/** @type {string} */ rel) => !/^(media|scenes|emoji|uk|es|fr)\//.test(rel) && !/^__fest\/(uk|es|fr)\//.test(rel) },
  { name: 'site-uk', owns: (/** @type {string} */ rel) => /^(uk|__fest\/uk)\//.test(rel) },
  { name: 'site-es-fr', owns: (/** @type {string} */ rel) => /^(es|fr|__fest\/es|__fest\/fr)\//.test(rel) },
];

/**
 * @typedef {{ run: string, out: string, dedupeAgainst: string | null, repo: string, dryRun: boolean }} FetchArgs
 * @typedef {{ name: string, id: number, size: number, expired: boolean }} Artifact
 * @typedef {(cmd: string, args: string[], opts?: { cwd?: string }) => Promise<{ code: number, stdout: string }>} Runner
 */

/** @param {string[]} argv @returns {FetchArgs} */
export function parseArgs(argv) {
  const valued = ['--run', '--out', '--dedupe-against', '--repo'];
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (a === '--dry-run') continue;
    if (!valued.includes(a)) throw new Error(`unknown argument: ${a}`);
    if (!argv[i + 1] || String(argv[i + 1]).startsWith('--')) throw new Error(`${a} needs a value`);
    i += 1;
  }
  const val = (/** @type {string} */ n) => (argv.includes(n) ? String(argv[argv.indexOf(n) + 1]) : undefined);
  const run = val('--run');
  const out = val('--out');
  if (!run || !/^\d+$/.test(run)) throw new Error('--run <GitHub Actions run id> is required');
  if (!out) throw new Error('--out out-<name> is required');
  return { run, out, dedupeAgainst: val('--dedupe-against') ?? null, repo: val('--repo') ?? DEFAULT_REPO, dryRun: argv.includes('--dry-run') };
}

/** Чия частина шлях. @param {string} rel */
export const partOf = (rel) => PARTS.find((p) => p.owns(rel))?.name ?? null;

/**
 * Розпакований розмір кожної частини за старою збіркою (ті самі шляхи).
 * @param {string} dir
 * @returns {Record<string, number>}
 */
export function partSizes(dir) {
  /** @type {Record<string, number>} */
  const out = Object.fromEntries(PARTS.map((p) => [p.name, 0]));
  for (const rel of walk(dir)) {
    const p = partOf(rel);
    if (p) out[p] += statSync(join(dir, rel)).size;
  }
  return out;
}

/**
 * План місця: для кожної частини — оцінка розпакованого розміру і потреба «частина + zip + запас».
 * @param {Artifact[]} artifacts
 * @param {Record<string, number> | null} oldSizes
 * @param {number} margin
 */
export function spacePlan(artifacts, oldSizes, margin = MARGIN_BYTES) {
  const rows = PARTS.map((p) => {
    const a = artifacts.find((x) => x.name === p.name);
    if (!a) throw new Error(`artifact ${p.name} is missing in the run`);
    if (a.expired) throw new Error(`artifact ${p.name} has expired`);
    const unpacked = oldSizes ? oldSizes[p.name] : a.size * UNZIP_RATIO;
    return { name: p.name, id: a.id, zip: a.size, unpacked, need: unpacked + a.size + margin };
  });
  return { rows, worstTotal: rows.reduce((s, r) => s + r.unpacked, 0) + Math.max(...rows.map((r) => r.zip)) };
}

/** @param {string} file */
const sha256Of = (file) => fileSha256(file);

/**
 * Файли частини, однакові з тим самим шляхом старої збірки, стають жорсткими посиланнями НА файл старої збірки.
 * Стара збірка не змінюється: файл нової теки видаляється й створюється знову як посилання.
 * @param {string} outDir
 * @param {string[]} rels шляхи частини в `outDir`
 * @param {string} oldDir
 * @returns {{ linked: number, linkedBytes: number, newBytes: number }}
 */
export function dedupeAgainst(outDir, rels, oldDir) {
  let linked = 0;
  let linkedBytes = 0;
  let newBytes = 0;
  for (const rel of rels) {
    const n = join(outDir, rel);
    const o = join(oldDir, rel);
    const size = statSync(n).size;
    if (existsSync(o) && statSync(o).size === size && sha256Of(o) === sha256Of(n)) {
      unlinkSync(n);
      linkSync(o, n);
      linked += 1;
      linkedBytes += size;
    } else newBytes += size;
  }
  return { linked, linkedBytes, newBytes };
}

/** Вільне місце диска, де лежить `p` (або найближча наявна тека вгору). @param {string} p */
export function freeBytes(p) {
  let d = p;
  while (!existsSync(d)) d = dirname(d);
  const s = statfsSync(d);
  return s.bavail * s.bsize;
}

/** @type {Runner} */
function realRun(cmd, args, opts = {}) {
  return new Promise((done) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, shell: false, stdio: ['ignore', 'pipe', 'inherit'] });
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += String(d)));
    child.on('error', () => done({ code: 1, stdout }));
    child.on('close', (code) => done({ code: code ?? 1, stdout }));
  });
}

const GiB = (/** @type {number} */ b) => `${(b / 2 ** 30).toFixed(2)} GiB`;

/**
 * @param {string[]} argv
 * @param {{ run?: Runner, fetch?: typeof globalThis.fetch, log?: (s: string) => void, root?: string, env?: Record<string, string | undefined>, free?: (p: string) => number,
 *   tar?: string, margin?: number }} [deps]
 */
export async function fetchPackage(argv, deps = {}) {
  const run = deps.run ?? realRun;
  const fetch = deps.fetch ?? globalThis.fetch;
  const log = deps.log ?? ((s) => console.log(s));
  // З worktree (`web/.claude/worktrees/<x>`) пакет кладеться в головну копію `web/`: його бачать усі worktree,
  // і відносні --out/--dedupe-against рахуються звідти.
  const root = deps.root ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..').split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0];
  const free = deps.free ?? freeBytes;
  const margin = deps.margin ?? MARGIN_BYTES;
  const tar = deps.tar ?? (process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'bsdtar'); // bsdtar читає zip (GNU tar — ні); у workflow — libarchive-tools
  /** @type {FetchArgs} */
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    log(`fetch-package — ${e instanceof Error ? e.message : e}`);
    return 2;
  }
  if (!isSafeOutDir(args.out, root)) {
    log(`fetch-package — refused: --out ${args.out} must be a direct child of the repo root named out-<name>`);
    return 2;
  }
  const outDir = resolve(root, args.out);
  if (existsSync(outDir)) {
    log(`fetch-package — refused: ${outDir} already exists (nothing is overwritten; pick another --out)`);
    return 2;
  }
  const oldDir = args.dedupeAgainst ? resolve(root, args.dedupeAgainst) : null;
  if (oldDir && !existsSync(join(oldDir, 'index.html'))) {
    log(`fetch-package — refused: --dedupe-against ${oldDir} has no index.html`);
    return 2;
  }
  if (oldDir && oldDir.slice(0, 2).toLowerCase() !== outDir.slice(0, 2).toLowerCase()) {
    log('fetch-package — refused: the old build and --out must be on one disk (hard links)');
    return 2;
  }

  // На раннері GitHub Actions — GH_TOKEN з workflow; на ноутбуці — `gh auth token`.
  const envToken = deps.env?.GH_TOKEN ?? (deps.run ? undefined : process.env.GH_TOKEN);
  const tok = envToken ? { code: 0, stdout: envToken } : await run('gh', ['auth', 'token']);
  const token = tok.stdout.trim();
  if (tok.code !== 0 || !token) {
    log('fetch-package — refused: `gh auth token` gave no token (gh auth login)');
    return 2;
  }
  const api = async (/** @type {string} */ path) => {
    const r = await fetch(`https://api.github.com${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 't2f-fetch-package' } });
    if (r.status !== 200) throw new Error(`GitHub API ${path} → ${r.status}`);
    return /** @type {any} */ (await r.json());
  };
  /** @type {any} */
  let runInfo;
  /** @type {Artifact[]} */
  let artifacts;
  try {
    runInfo = await api(`/repos/${args.repo}/actions/runs/${args.run}`);
    const list = await api(`/repos/${args.repo}/actions/runs/${args.run}/artifacts?per_page=100`);
    artifacts = list.artifacts.map((/** @type {any} */ a) => ({ name: a.name, id: a.id, size: a.size_in_bytes, expired: a.expired }));
  } catch (e) {
    log(`fetch-package — ${e instanceof Error ? e.message : e}`);
    return 1;
  }
  const headSha = String(runInfo.head_sha ?? '');
  const oldSizes = oldDir ? partSizes(oldDir) : null;
  /** @type {ReturnType<typeof spacePlan>} */
  let plan;
  try {
    plan = spacePlan(artifacts, oldSizes, margin);
  } catch (e) {
    log(`fetch-package — refused: ${e instanceof Error ? e.message : e}`);
    return 2;
  }
  log(`fetch-package — run ${args.run} (${runInfo.name ?? '?'}, ${runInfo.conclusion ?? '?'}), commit ${headSha} → ${outDir}`);
  log(`  free now ${GiB(free(outDir))}; margin ${GiB(margin)}; old build ${oldDir ?? '(none: no hard links)'}`);
  for (const r of plan.rows) log(`  ${r.name}: zip ${GiB(r.zip)}, unpacked ≈ ${GiB(r.unpacked)}${oldSizes ? ' (old build)' : ` (zip × ${UNZIP_RATIO})`}, needs ${GiB(r.need)} free`);
  log(`  worst case without any hard link: ${GiB(plan.worstTotal)} more on disk`);
  if (free(outDir) < Math.max(...plan.rows.map((r) => r.need))) {
    log(`fetch-package — refused: ${GiB(free(outDir))} free, the largest part needs ${GiB(Math.max(...plan.rows.map((r) => r.need)))} (with the ${GiB(margin)} margin)`);
    return 2;
  }
  if (args.dryRun) {
    log('fetch-package — --dry-run: nothing downloaded');
    return 0;
  }

  // Видаляємо лише своє: теку пакета (створену тут) і zip-и.
  const created = /** @type {string[]} */ ([]);
  const cleanup = () => {
    for (const p of created.reverse()) rmSync(p, { recursive: true, force: true });
  };
  mkdirSync(outDir);
  created.push(outDir);
  let peak = 0;
  const startFree = free(outDir);
  let totalLinked = 0;
  let totalNew = 0;
  for (const r of plan.rows) {
    const part = /** @type {(typeof PARTS)[number]} */ (PARTS.find((p) => p.name === r.name));
    const have = free(outDir);
    if (have < r.need) {
      log(`fetch-package — stop before ${r.name}: ${GiB(have)} free, needs ${GiB(r.need)}; removing ${outDir} (created here)`);
      cleanup();
      return 1;
    }
    const zip = `${outDir}.${r.name}.zip`;
    created.push(zip);
    log(`\nfetch-package — ${r.name}: download ${GiB(r.zip)}`);
    try {
      const res = await fetch(`https://api.github.com/repos/${args.repo}/actions/artifacts/${r.id}/zip`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 't2f-fetch-package' },
        redirect: 'follow',
      });
      if (res.status !== 200 || !res.body) throw new Error(`download ${r.name} → ${res.status}`);
      await pipeline(Readable.fromWeb(/** @type {any} */ (res.body)), createWriteStream(zip));
    } catch (e) {
      log(`fetch-package — ${e instanceof Error ? e.message : e}; removing what was created here`);
      cleanup();
      return 1;
    }
    // Записи zip — лише шляхи цієї частини і жодного вже наявного файлу (інакше розпакування писало б крізь посилання).
    const listed = await run(tar, ['-tf', zip]);
    const entries = listed.stdout.split(/\r?\n/).map((l) => l.trim().replace(/\\/g, '/')).filter((l) => l && !l.endsWith('/'));
    const foreign = entries.filter((e) => e.includes('..') || e.startsWith('/') || !part.owns(e) || existsSync(join(outDir, e)));
    if (listed.code !== 0 || !entries.length || foreign.length) {
      log(`fetch-package — refused: ${r.name} zip ${listed.code !== 0 ? 'cannot be listed' : `has entries outside its part or already present: ${foreign.slice(0, 5).join(', ')}`}`);
      cleanup();
      return 1;
    }
    const x = await run(tar, ['-xf', zip, '-C', outDir]);
    const afterUnpack = startFree - free(outDir);
    peak = Math.max(peak, afterUnpack);
    if (x.code !== 0) {
      log(`fetch-package — unpacking ${r.name} failed (exit ${x.code}); removing what was created here`);
      cleanup();
      return 1;
    }
    // Кожен новий файл хешується зараз, одним читанням (паралельно, sha256 і хеш ассета wrangler); сховище хешів
    // запам'ятовує їх, тож перевірка пакета тут і deploy-site.mjs з wrangler-ом диск уже не читають.
    const hashed = await hashFiles(entries.map((e) => join(outDir, e)));
    const d = oldDir ? dedupeAgainst(outDir, entries, oldDir) : { linked: 0, linkedBytes: 0, newBytes: entries.reduce((s, e) => s + statSync(join(outDir, e)).size, 0) };
    rmSync(zip, { force: true });
    created.splice(created.indexOf(zip), 1);
    totalLinked += d.linkedBytes;
    totalNew += d.newBytes;
    saveStore();
    log(`  hashed ${hashed.read} files (${GiB(hashed.bytes)}) while unpacking`);
    log(`  ${entries.length} files: ${d.linked} hard-linked to the old build (${GiB(d.linkedBytes)}), ${GiB(d.newBytes)} new; zip removed; disk used so far ${GiB(startFree - free(outDir))}`);
  }
  const v = verifyPackageId(outDir);
  log(`\nfetch-package — ${outDir}: ${v.ok ? `package-id ok, commit ${v.id.commit}, ${v.id.files} files, sha256 ${v.id.sha256}` : `package-id FAILED: ${v.reason}`}`);
  log(`  new bytes ${GiB(totalNew)}, shared with the old build ${GiB(totalLinked)}, peak extra disk ${GiB(peak)}`);
  saveStore();
  const hs = hashStats();
  log(`  hashes: ${hs.store ?? 'memory only'} (${hs.entries} entries; this run read ${hs.reads} files, ${GiB(hs.readBytes)})`);
  if (!v.ok) return 1;
  if (headSha && v.id.commit !== headSha) {
    log(`fetch-package — package commit ${v.id.commit} ≠ run commit ${headSha}`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  openHashStore(undefined, { readOnly: process.argv.includes('--dry-run') });
  process.exit(await fetchPackage(process.argv.slice(2)));
}
