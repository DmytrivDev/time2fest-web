// @ts-check
// Двокрокове викладання (2026-12-23): поки нова версія Worker-а розходиться по вузлах краю, HTML і файли `/_next/static`
// приходять з різних збірок в обидва боки (14:04, дзеркало: 404 на 4 старих і 1 новий шматок, сторінка без стилів).
// Тож кожен хост отримує дві версії:
//   крок 1 — ЖИВА збірка (те, що зараз віддає хост) + НОВІ файли `/_next/static` нової збірки (лише нові імена);
//            HTML лишається старим; далі чекаємо, поки край стабільно віддає нові шматки з 200;
//   крок 2 — НОВА збірка + файли `/_next/static` попередньої збірки (лише її власні, не ті, що вона сама переносила).
// `package-id.json` описує лише власну збірку; перенесені файли — окремим списком `carried` (запис хоста й
// `/package-carried.json` у теці викладання), обидва в хеш не входять і перевіряються кожен проти свого списку.
//
// Попередня збірка береться з теки `out-deploy/<env>/live/` — це тека, яку востаннє виклали на хост (жорсткі посилання на
// файли пакета, тож поки пакет той самий, місця вона не займає), і запис `out-deploy/<env>/record.json`. Перед кожним
// використанням тека перераховується й звіряється із записом. Першого разу (записів ще немає) живу збірку дає
// `--previous-<env> <тека>`: вона має збігтися з тим, що хост віддає зараз (`verifyAgainstLive`).
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { assetHash, forgetPlaceholder, hashesOf, isPlaceholder, registerPlaceholder } from './hash-store.mjs';
import { META_FILES, PACKAGE_ID_FILE, cmp, fileSha256, packageHash, walk } from './package-id.mjs';

/** Тека стану викладання (під `out-*`, тож поза git). */
export const STATE_DIR = 'out-deploy';
export const RECORD_VERSION = 1;
/** Ліміти Workers Static Assets, Workers Paid (developers.cloudflare.com/workers/platform/limits/#static-assets). */
export const ASSET_LIMITS = { files: 100_000, fileBytes: 25 * 2 ** 20 };
/** Очікування нових шматків після кроку 1: усі зразки 200 стільки разів поспіль, з паузою, не довше за тайм-аут. */
export const WAIT_ROUNDS = 3;
export const WAIT_INTERVAL_MS = 5_000;
export const WAIT_TIMEOUT_MS = 180_000;
/** Після успіху — ще пауза: ми бачимо лише свій вузол краю, інші можуть відставати на секунди. */
export const SETTLE_MS = 60_000;
/** Скільки файлів кроку 1 перевіряти (усі `.css` + рівномірна вибірка решти). */
export const SAMPLE_SIZE = 40;
/** Скільки кроків тримати в `history` запису. */
export const HISTORY = 20;

const STATIC_RE = /(^|\/)_next\/static\//;

/**
 * Файли теки ассетів, які wrangler 4.149 читає САМ, повз `hashFile` (і повз `wrangler-hash-hook.cjs`), ще до хешування,
 * і в `wrangler deploy --dry-run` теж (`_redirects`, `_headers`): node_modules/wrangler/wrangler-dist/cli.js —
 * `resolveAssetOptions` (рядки 167426–167427, `maybeGetFile(<тека>/_redirects | _headers)`: вміст іде в метадані
 * версії Worker-а, а не як ассет) і `createAssetsIgnoreFunction` (рядки 167160–167170, `.assetsignore`; лише в
 * `buildAssetManifest`, тобто не в --dry-run). `maybeGetFile` мовчить лише про відсутній файл; заглушка з правами 000
 * дає EACCES (run 51443869889), а на Windows — нулі замість правил. Тож ці файли в теці кроку — завжди справжні байти.
 */
export const WRANGLER_READS = ['_redirects', '_headers', '.assetsignore'];

/**
 * Чи wrangler зможе прочитати свої файли теки (`WRANGLER_READS`): кожен наявний — справжні байти, що читаються.
 * @param {string} dir тека ассетів кроку
 * @returns {string[]} проблеми (порожньо — гаразд)
 */
export function wranglerReadsProblems(dir) {
  const out = [];
  for (const name of WRANGLER_READS) {
    const f = join(dir, name);
    if (!existsSync(f)) continue;
    if (isPlaceholder(f)) {
      out.push(`${f}: wrangler reads ${name} itself, but here it is a placeholder of the live build (no bytes: the record has no copy and the new build's ${name} differs)`);
      continue;
    }
    try {
      readFileSync(f);
    } catch (e) {
      out.push(`${f}: wrangler reads ${name} itself and cannot: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (existsSync(join(dir, '_worker.js')) && !existsSync(join(dir, '.assetsignore'))) out.push(`${dir}: _worker.js without .assetsignore (wrangler refuses it)`);
  return out;
}

/**
 * Справжні байти файлів `WRANGLER_READS` теки (для запису), без заглушок.
 * @param {string} dir @param {Iterable<string>} paths шляхи, що віддає хост
 * @returns {Record<string, string>} шлях → base64
 */
export function wranglerReadsOf(dir, paths) {
  /** @type {Record<string, string>} */
  const out = {};
  const want = new Set(paths);
  for (const name of WRANGLER_READS) {
    const f = join(dir, name);
    if (!want.has(name) || !existsSync(f) || isPlaceholder(f)) continue;
    out[name] = readFileSync(f).toString('base64');
  }
  return out;
}
/** @param {string} rel posix-шлях у пакеті */
export const isStatic = (rel) => STATIC_RE.test(rel);

/**
 * @typedef {import('./package-id.mjs').PackageId} PackageId
 * @typedef {{ path: string, sha256: string, fromPackageId: string }} Carried
 * @typedef {'edge' | 'prelaunch'} WorkerKind
 * @typedef {{
 *   version: number,
 *   env: string,
 *   worker: WorkerKind,
 *   step: 0 | 1 | 2,
 *   deployedAt: string,
 *   packageId: PackageId,
 *   files: Record<string, string>,
 *   carried: Carried[],
 *   workerCommit: string,
 *   history?: StepLog[],
 *   assets?: Record<string, [string, number]>,
 *   wranglerReads?: Record<string, string>,
 * }} LiveRecord
 *   `workerCommit` — коміт коду Worker-а, що зараз живий на хості (для `prelaunch` — коміт викладення t2f-prelaunch);
 *   `history` — останні кроки: який код Worker-а й якого коміту їх викладав;
 *   `wranglerReads` — справжні байти (base64) файлів, які wrangler читає сам (`WRANGLER_READS`): у теці з запису вони не
 *   можуть бути заглушками.
 * @typedef {{ at: string, step: 0 | 1 | 2, worker: WorkerKind, workerCommit: string, workerSource: 'checkout' | 'archive' | 'previous',
 *   packageId: string, carried: number }} StepLog
 *   `files` — власні файли збірки (шлях → sha256, без службових); `carried` — перенесені з інших збірок;
 *   `step` — 0: запис з `--previous-*`, 1: після кроку 1, 2: після кроку 2 (чи `--single-step`).
 * @typedef {{ id: PackageId, files: Map<string, string>, dir: string }} Build
 */

// ---------------- запис хоста ----------------

/** @param {string} stateDir @param {string} env */
export const envDir = (stateDir, env) => join(stateDir, env);
/** @param {string} stateDir @param {string} env */
export const liveDir = (stateDir, env) => join(stateDir, env, 'live');
/** @param {string} stateDir @param {string} env */
const recordPath = (stateDir, env) => join(stateDir, env, 'record.json');

/** @param {string} stateDir @param {string} env @returns {LiveRecord | null} */
export function readRecord(stateDir, env) {
  const p = recordPath(stateDir, env);
  if (!existsSync(p)) return null;
  const r = JSON.parse(readFileSync(p, 'utf8'));
  if (r?.version !== RECORD_VERSION || typeof r.packageId?.sha256 !== 'string' || !r.files || !Array.isArray(r.carried) || typeof r.workerCommit !== 'string') {
    throw new Error(`${p}: not a deploy record v${RECORD_VERSION}`);
  }
  return r;
}

/** @param {string} stateDir @param {LiveRecord} rec */
export function writeRecord(stateDir, rec) {
  mkdirSync(envDir(stateDir, rec.env), { recursive: true });
  writeFileSync(recordPath(stateDir, rec.env), `${JSON.stringify(rec, null, 1)}\n`);
}

/** Усе, що віддає хост за записом: власні файли + перенесені. @param {LiveRecord} rec @returns {Map<string, string>} */
export function servedFiles(rec) {
  const m = new Map(Object.entries(rec.files));
  for (const c of rec.carried) m.set(c.path, c.sha256);
  return m;
}

// ---------------- складання наборів ----------------

/**
 * Крок 1: жива збірка (як вона є на хості, разом з її перенесеними) + файли `_next/static` нової збірки, яких там ще немає.
 * Той самий шлях з іншим вмістом — помилка; з тим самим — нічого не додається.
 * @param {LiveRecord} live
 * @param {{ id: PackageId, files: Map<string, string> }} next
 * @returns {{ ok: true, add: Carried[], carried: Carried[] } | { ok: false, errors: string[] }}
 */
export function composeStep1(live, next) {
  const served = servedFiles(live);
  /** @type {Carried[]} */
  const add = [];
  const errors = [];
  for (const [path, sha256] of [...next.files].sort((a, b) => cmp(a[0], b[0]))) {
    if (!isStatic(path)) continue;
    const have = served.get(path);
    if (have === undefined) add.push({ path, sha256, fromPackageId: next.id.sha256 });
    else if (have !== sha256) errors.push(`collision: ${path} differs between the live build ${live.packageId.sha256.slice(0, 12)} and the new build ${next.id.sha256.slice(0, 12)}`);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, add, carried: [...live.carried, ...add] };
}

/**
 * Крок 2: нова збірка + власні файли `_next/static` попередньої збірки, яких у новій немає. Те, що попередня збірка
 * сама переносила (`live.carried`), не береться: старі файли живуть рівно одне викладання.
 * @param {LiveRecord} live
 * @param {{ id: PackageId, files: Map<string, string> }} next
 * @returns {{ ok: true, carried: Carried[] } | { ok: false, errors: string[] }}
 */
export function composeStep2(live, next) {
  /** @type {Carried[]} */
  const carried = [];
  const errors = [];
  for (const [path, sha256] of Object.entries(live.files).sort((a, b) => cmp(a[0], b[0]))) {
    if (!isStatic(path)) continue;
    const have = next.files.get(path);
    if (have === undefined) carried.push({ path, sha256, fromPackageId: live.packageId.sha256 });
    else if (have !== sha256) errors.push(`collision: ${path} differs between the previous build ${live.packageId.sha256.slice(0, 12)} and the new build ${next.id.sha256.slice(0, 12)}`);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, carried };
}

/**
 * Перевірка лімітів Workers Static Assets для однієї версії (усі файли теки викладання, службові теж).
 * @param {{ path: string, size: number }[]} entries
 * @param {{ files: number, fileBytes: number }} [limits]
 * @returns {string[]} помилки
 */
export function checkLimits(entries, limits = ASSET_LIMITS) {
  const errors = [];
  if (entries.length > limits.files) {
    errors.push(`${entries.length} files in one Worker version, the limit is ${limits.files} (build + carried files)`);
  }
  for (const e of entries) if (e.size > limits.fileBytes) errors.push(`${e.path}: ${e.size} bytes, the per-file limit is ${limits.fileBytes}`);
  return errors;
}

// ---------------- теки ----------------

/**
 * Складає теку викладання з жорстких посилань (копія — лише якщо посилання неможливе, напр. інший диск).
 * @param {string} dir тека, що створюється заново
 * @param {Array<[string, string]>} sources [шлях у теці, абсолютний шлях джерела]
 * @param {Record<string, string>} [written] службові файли, що пишуться заново (не посиланням)
 * @returns {{ files: number, linked: number, copied: number, copiedBytes: number }}
 */
export function materialize(dir, sources, written = {}) {
  rmSync(dir, { recursive: true, force: true });
  const made = new Set();
  let linked = 0;
  let copied = 0;
  let copiedBytes = 0;
  const parent = (/** @type {string} */ p) => {
    const d = dirname(p);
    if (!made.has(d)) {
      mkdirSync(d, { recursive: true });
      made.add(d);
    }
  };
  for (const [rel, from] of sources) {
    const to = join(dir, rel);
    parent(to);
    try {
      linkSync(from, to);
      linked += 1;
    } catch {
      copyFileSync(from, to);
      copied += 1;
      copiedBytes += statSync(to).size;
    }
  }
  for (const [rel, body] of Object.entries(written)) {
    const to = join(dir, rel);
    parent(to);
    writeFileSync(to, body);
  }
  return { files: sources.length + Object.keys(written).length, linked, copied, copiedBytes };
}

/** @param {string} packageSha @param {Carried[]} carried */
export const carriedFileBody = (packageSha, carried) => `${JSON.stringify({ packageId: packageSha, carried }, null, 1)}\n`;

/** @param {string} file */
const sha256Of = (file) => fileSha256(file);

/**
 * Тека = власна збірка (хеш = `packageId.sha256`) + перенесені файли (кожен = sha256 зі списку). Інших файлів немає.
 * @param {string} dir
 * @param {{ packageId: PackageId, carried: Carried[] }} o
 * @returns {{ ok: true, files: Map<string, string> } | { ok: false, reason: string }}
 */
export function verifyComposite(dir, o) {
  const skip = new Set(o.carried.map((c) => c.path));
  /** @type {Map<string, string>} */
  const files = new Map();
  const { hash, files: n } = packageHash(dir, { skip, fileHashes: files });
  if (hash !== o.packageId.sha256 || n !== o.packageId.files) {
    return { ok: false, reason: `own files of ${dir} do not match package ${o.packageId.sha256.slice(0, 12)} (now ${hash.slice(0, 12)}, ${n} files)` };
  }
  for (const c of o.carried) {
    const p = join(dir, c.path);
    if (!existsSync(p)) return { ok: false, reason: `carried file missing: ${c.path}` };
    if (sha256Of(p) !== c.sha256) return { ok: false, reason: `carried file changed: ${c.path}` };
  }
  return { ok: true, files };
}

/**
 * Файли живої теки, однакові з новою збіркою (той самий шлях і вміст), перев'язуються на файли нової збірки:
 * після перезбирання пакета жива тека займає місце лише різницею.
 * @param {string} live
 * @param {Map<string, string>} liveFiles
 * @param {string} next
 * @param {Map<string, string>} nextFiles
 * @returns {{ relinked: number, bytes: number }}
 */
export function relinkIdentical(live, liveFiles, next, nextFiles) {
  let relinked = 0;
  let bytes = 0;
  for (const [rel, sha] of liveFiles) {
    if (nextFiles.get(rel) !== sha) continue;
    const a = join(live, rel);
    const b = join(next, rel);
    const sa = statSync(a, { bigint: true });
    const sb = statSync(b, { bigint: true });
    if (sa.ino === sb.ino && sa.dev === sb.dev) continue;
    // заглушка, що зникає, — геть зі списку: ext4 одразу віддасть її номер inode новому файлу
    forgetPlaceholder(a);
    unlinkSync(a);
    try {
      linkSync(b, a);
      relinked += 1;
      bytes += Number(sa.size);
    } catch {
      copyFileSync(b, a);
    }
  }
  return { relinked, bytes };
}

/**
 * Записує живу теку хоста з готової теки (жорсткими посиланнями) — для `--previous-<env>` і `--single-step`.
 * @param {string} stateDir
 * @param {{ env: string, worker: WorkerKind, workerCommit: string, workerSource?: StepLog['workerSource'], step: 0 | 2, dir: string,
 *   packageId: PackageId, files: Map<string, string>, now?: () => Date }} o
 * @returns {LiveRecord}
 */
export function recordLive(stateDir, o) {
  const target = liveDir(stateDir, o.env);
  const sources = /** @type {Array<[string, string]>} */ ([...o.files.keys()].map((rel) => [rel, join(o.dir, rel)]));
  if (existsSync(join(o.dir, PACKAGE_ID_FILE))) sources.push([PACKAGE_ID_FILE, join(o.dir, PACKAGE_ID_FILE)]);
  materialize(target, sources);
  const at = (o.now ?? (() => new Date()))().toISOString();
  const prev = (() => {
    try {
      return readRecord(stateDir, o.env)?.history ?? [];
    } catch {
      return [];
    }
  })();
  /** @type {LiveRecord} */
  const rec = {
    version: RECORD_VERSION,
    env: o.env,
    worker: o.worker,
    step: o.step,
    deployedAt: at,
    packageId: o.packageId,
    files: Object.fromEntries([...o.files].sort((a, b) => cmp(a[0], b[0]))),
    carried: [],
    workerCommit: o.workerCommit,
    assets: assetsOf(target, o.files.keys()),
    wranglerReads: wranglerReadsOf(target, o.files.keys()),
    history: [
      ...prev,
      { at, step: o.step, worker: o.worker, workerCommit: o.workerCommit, workerSource: o.workerSource ?? 'previous', packageId: o.packageId.sha256, carried: 0 },
    ].slice(-HISTORY),
  };
  writeRecord(stateDir, rec);
  return rec;
}

/**
 * Тека кроку стає живою текою хоста, запис оновлюється (з рядком історії: який код Worker-а викладав цей крок).
 * @param {string} stateDir
 * @param {string} stepDir
 * @param {LiveRecord} rec
 * @param {Omit<StepLog, 'at' | 'packageId' | 'carried'>} entry
 */
export function promote(stateDir, stepDir, rec, entry) {
  const target = liveDir(stateDir, rec.env);
  rmSync(target, { recursive: true, force: true });
  renameSync(stepDir, target);
  const log = { at: rec.deployedAt, ...entry, packageId: rec.packageId.sha256, carried: rec.carried.length };
  writeRecord(stateDir, {
    ...rec,
    assets: assetsOf(target, servedFiles(rec).keys()),
    wranglerReads: wranglerReadsOf(target, servedFiles(rec).keys()),
    history: [...(rec.history ?? []), log].slice(-HISTORY) });
}

/**
 * Хеш ассета wrangler і розмір кожного файлу, що віддає хост (зі сховища хешів: без читання байтів). Разом із `files`
 * це дозволяє наступному викладанню з GitHub Actions відтворити живу теку без її байтів (`restoreFromRecord`).
 * @param {string} dir @param {Iterable<string>} paths
 * @returns {Record<string, [string, number]>}
 */
export function assetsOf(dir, paths) {
  /** @type {Record<string, [string, number]>} */
  const out = {};
  for (const rel of [...paths].sort(cmp)) {
    const f = join(dir, rel);
    out[rel] = [hashesOf(f).asset, statSync(f).size];
  }
  return out;
}

/**
 * Жива тека хоста з запису, без байтів: кожен файл — заглушка справжнього розміру з хешами запису (`registerPlaceholder`),
 * `package-id.json` — справжні байти з хоста, а файли, які wrangler читає сам (`WRANGLER_READS`), — справжні байти з
 * `wranglerReads` запису (розмір, sha256 і хеш ассета — як у записі; розбіжність — відмова; копії немає — заглушка, і
 * теку кроку тоді рятує лише такий самий файл нової збірки, `relinkIdentical`, інакше відмова до wrangler). Перевірки: запис повний (`assets` на кожен файл), хеш пакета з `files`
 * збігається з `packageId`, хост віддає цей `package-id.json` (якщо коміт відомий), а його шматки `/_next/static` зі
 * сторінок — ті самі sha256 і хеш ассета, що в записі. Будь-яка розбіжність — відмова.
 * @param {{ stateDir: string, rec: LiveRecord, fetch: typeof globalThis.fetch, origin: string }} o
 * @returns {Promise<{ ok: true, checked: number, real: string[] } | { ok: false, reason: string }>}
 */
export async function restoreFromRecord(o) {
  const rec = o.rec;
  if (rec?.version !== RECORD_VERSION || typeof rec.packageId?.sha256 !== 'string' || !rec.files || !Array.isArray(rec.carried) || typeof rec.workerCommit !== 'string') {
    return { ok: false, reason: `not a deploy record v${RECORD_VERSION}` };
  }
  if (!rec.assets) return { ok: false, reason: 'the record has no asset hashes (written before 2026-12-23); give the live build folder instead' };
  const served = servedFiles(rec);
  const missing = [...served.keys()].filter((p) => !rec.assets?.[p]);
  if (missing.length) return { ok: false, reason: `the record has no asset hash for ${missing.length} files, e.g. ${missing[0]}` };
  const h = createHash('sha256');
  const own = Object.keys(rec.files).sort(cmp);
  for (const rel of own) h.update(`${rel}\t${rec.files[rel]}\n`);
  if (h.digest('hex') !== rec.packageId.sha256 || own.length !== rec.packageId.files) {
    return { ok: false, reason: `the record's file list does not hash to its package ${rec.packageId.sha256.slice(0, 12)}` };
  }
  const headers = { 'user-agent': 't2f-deploy-site', 'cache-control': 'no-cache' };
  /** @type {Buffer | null} */
  let pidBytes = null;
  if (rec.packageId.commit !== 'unknown') {
    const r = await o.fetch(`${o.origin}/${PACKAGE_ID_FILE}`, { headers });
    pidBytes = r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null;
    const sha = (() => {
      try {
        return pidBytes ? JSON.parse(pidBytes.toString('utf8')).sha256 : null;
      } catch {
        return null;
      }
    })();
    if (sha !== rec.packageId.sha256) return { ok: false, reason: `${o.origin} serves package ${String(sha).slice(0, 12)}, the record is ${rec.packageId.sha256.slice(0, 12)}` };
  }
  /** @type {Map<string, Buffer>} */
  const real = new Map();
  for (const [rel, b64] of Object.entries(rec.wranglerReads ?? {})) {
    const sha256 = served.get(rel);
    const a = rec.assets[rel];
    if (!WRANGLER_READS.includes(rel) || sha256 === undefined || !a) return { ok: false, reason: `the record carries bytes of ${rel}, which it does not serve` };
    const buf = Buffer.from(String(b64), 'base64');
    if (buf.length !== a[1]) return { ok: false, reason: `${rel}: the record's bytes are ${buf.length} bytes, its size is ${a[1]}` };
    if (createHash('sha256').update(buf).digest('hex') !== sha256) return { ok: false, reason: `${rel}: the record's bytes do not match its sha256` };
    if (assetHash(buf, rel) !== a[0]) return { ok: false, reason: `${rel}: the record's bytes do not match its asset hash` };
    real.set(rel, buf);
  }
  const dir = liveDir(o.stateDir, rec.env);
  rmSync(dir, { recursive: true, force: true });
  for (const [rel, sha256] of served) {
    const bytes = real.get(rel);
    if (bytes) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), bytes);
      continue;
    }
    const [asset, size] = /** @type {[string, number]} */ (rec.assets[rel]);
    registerPlaceholder(join(dir, rel), { size, sha256, asset });
  }
  if (pidBytes) writeFileSync(join(dir, PACKAGE_ID_FILE), pidBytes);
  const proof = await verifyAgainstLive({ fetch: o.fetch, origin: o.origin, dir });
  if (!proof.ok) return proof;
  writeRecord(o.stateDir, rec);
  return { ...proof, real: [...real.keys()] };
}

/** Розміри файлів теки (для лімітів). @param {string} dir @returns {{ path: string, size: number }[]} */
export function sizesOf(dir) {
  return walk(dir).map((path) => ({ path, size: statSync(join(dir, path)).size }));
}

/** Файли пакета без службових. @param {string} dir */
export const ownFilesOf = (dir) => walk(dir).filter((f) => !META_FILES.includes(f));

// ---------------- мережа ----------------

/**
 * Адреси `/_next/static/…` у HTML (script src, link href) і CSS (`url(…)`), без query й hash, без повторів.
 * @param {string} text
 * @returns {string[]}
 */
export function staticRefs(text) {
  const out = new Set();
  const re = /(?:src|href)\s*=\s*["']([^"']*\/_next\/static\/[^"']+)["']|url\(\s*["']?([^"')]*\/_next\/static\/[^"')]+)["']?\s*\)/g;
  for (const m of text.matchAll(re)) {
    let u = (m[1] ?? m[2] ?? '').replace(/&amp;/g, '&');
    if (/^https?:\/\//.test(u)) u = new URL(u).pathname;
    if (!u.startsWith('/')) continue;
    out.add(u.split(/[?#]/)[0]);
  }
  return [...out];
}

/**
 * Вибірка шляхів для перевірки: усі `.css` (без них сторінка лишається без стилів) + рівномірно з решти.
 * @param {string[]} paths
 * @param {number} [n]
 */
export function pickSample(paths, n = SAMPLE_SIZE) {
  const sorted = [...paths].sort(cmp);
  const css = sorted.filter((p) => p.endsWith('.css'));
  const rest = sorted.filter((p) => !p.endsWith('.css'));
  const room = Math.max(0, n - css.length);
  if (rest.length <= room) return [...css, ...rest];
  const picked = [];
  for (let i = 0; i < room; i += 1) picked.push(rest[Math.floor((i * rest.length) / room)]);
  return [...css, ...picked];
}

/**
 * @param {typeof globalThis.fetch} fetch
 * @param {string} url
 */
async function status(fetch, url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 't2f-deploy-site', 'cache-control': 'no-cache' }, redirect: 'manual' });
    try {
      await r.arrayBuffer();
    } catch {
      /* тіло не потрібне */
    }
    return r.status;
  } catch {
    return 0;
  }
}

/**
 * Чекає, поки хост віддає всі адреси з 200 `rounds` разів поспіль. Тайм-аут — помилка (крок 2 не робиться).
 * @param {{
 *   fetch: typeof globalThis.fetch, origin: string, paths: string[],
 *   rounds?: number, intervalMs?: number, timeoutMs?: number,
 *   sleep: (ms: number) => Promise<unknown>, now?: () => number, concurrency?: number,
 * }} o
 * @returns {Promise<{ ok: boolean, rounds: number, checks: number, failures: string[], elapsedMs: number }>}
 */
export async function waitFor200(o) {
  const need = o.rounds ?? WAIT_ROUNDS;
  const interval = o.intervalMs ?? WAIT_INTERVAL_MS;
  const timeout = o.timeoutMs ?? WAIT_TIMEOUT_MS;
  const now = o.now ?? Date.now;
  const conc = o.concurrency ?? 8;
  const start = now();
  let streak = 0;
  let checks = 0;
  /** @type {string[]} */
  let failures = [];
  if (!o.paths.length) return { ok: true, rounds: 0, checks: 0, failures: [], elapsedMs: 0 };
  for (;;) {
    failures = [];
    const queue = [...o.paths];
    await Promise.all(
      Array.from({ length: Math.min(conc, queue.length) }, async () => {
        for (let p = queue.shift(); p !== undefined; p = queue.shift()) {
          const s = await status(o.fetch, `${o.origin}${p}`);
          checks += 1;
          if (s !== 200) failures.push(`${p} → ${s}`);
        }
      }),
    );
    streak = failures.length ? 0 : streak + 1;
    if (streak >= need) return { ok: true, rounds: streak, checks, failures: [], elapsedMs: now() - start };
    if (now() - start + interval > timeout) return { ok: false, rounds: streak, checks, failures: failures.sort(cmp), elapsedMs: now() - start };
    await o.sleep(interval);
  }
}

/**
 * Доказ, що тека — саме та збірка, яку хост віддає зараз: усі `/_next/static` зі сторінок `pages` хоста є в теці з тим самим
 * sha256 (байти завантажуються з хоста). Якщо хост віддає `/package-id.json`, а тека має своє — хеші мають збігтися.
 * @param {{ fetch: typeof globalThis.fetch, origin: string, dir: string, pages?: string[] }} o
 * @returns {Promise<{ ok: true, checked: number } | { ok: false, reason: string }>}
 */
export async function verifyAgainstLive(o) {
  const pages = o.pages ?? ['/', '/uk/'];
  const headers = { 'user-agent': 't2f-deploy-site', 'cache-control': 'no-cache' };
  const local = (() => {
    try {
      return JSON.parse(readFileSync(join(o.dir, PACKAGE_ID_FILE), 'utf8'));
    } catch {
      return null;
    }
  })();
  if (local?.sha256) {
    const r = await o.fetch(`${o.origin}/${PACKAGE_ID_FILE}`, { headers });
    /** @type {any} */
    const served = r.status === 200 ? await r.json().catch(() => null) : null;
    if (served?.sha256 && served.sha256 !== local.sha256) {
      return { ok: false, reason: `${o.origin} serves package ${String(served.sha256).slice(0, 12)}, the folder is ${String(local.sha256).slice(0, 12)}` };
    }
  }
  const refs = new Set();
  for (const p of pages) {
    const r = await o.fetch(`${o.origin}${p}`, { headers });
    if (r.status !== 200) return { ok: false, reason: `${o.origin}${p} → ${r.status}` };
    for (const u of staticRefs(await r.text())) refs.add(u);
  }
  if (!refs.size) return { ok: false, reason: `no /_next/static references on ${pages.join(', ')}` };
  for (const u of [...refs].sort(cmp)) {
    const file = join(o.dir, u.slice(1));
    if (!existsSync(file)) return { ok: false, reason: `${u} is live but missing in ${o.dir}` };
    const r = await o.fetch(`${o.origin}${u}`, { headers });
    if (r.status !== 200) return { ok: false, reason: `${o.origin}${u} → ${r.status}` };
    const bytes = Buffer.from(await r.arrayBuffer());
    const got = createHash('sha256').update(bytes).digest('hex');
    const mine = hashesOf(file);
    if (got !== mine.sha256) return { ok: false, reason: `${u}: live bytes differ from ${o.dir}` };
    // для заглушки запису — і хеш ассета, який отримає wrangler
    if (assetHash(bytes, file) !== mine.asset) return { ok: false, reason: `${u}: asset hash differs from ${o.dir}` };
  }
  return { ok: true, checked: refs.size };
}

/**
 * Справжні байти файлів живої збірки з хоста (для кроку 2 в режимі запису: там лише справжні файли, жодної заглушки).
 * Кожен файл: 200, той самий розмір, sha256 і хеш ассета, що в записі; інакше — відмова, у теці нічого не лишається.
 * Паралельно, `concurrency` запитів одночасно.
 * @param {{ fetch: typeof globalThis.fetch, origin: string, dir: string,
 *   files: { path: string, sha256: string, asset: string, size: number }[], concurrency?: number }} o
 * @returns {Promise<{ ok: true, files: Map<string, string>, bytes: number } | { ok: false, reason: string }>}
 */
export async function fetchLiveBytes(o) {
  rmSync(o.dir, { recursive: true, force: true });
  const headers = { 'user-agent': 't2f-deploy-site', 'cache-control': 'no-cache' };
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {string | null} */
  let failed = null;
  let bytes = 0;
  let i = 0;
  const worker = async () => {
    while (!failed && i < o.files.length) {
      const f = /** @type {{ path: string, sha256: string, asset: string, size: number }} */ (o.files[i++]);
      const url = `${o.origin}/${f.path}`;
      const r = await o.fetch(url, { headers }).catch((/** @type {unknown} */ e) => /** @type {const} */ ({ error: String(e) }));
      if ('error' in r) {
        failed ??= `${url}: ${r.error}`;
        return;
      }
      if (r.status !== 200) {
        failed ??= `${url} → ${r.status}`;
        return;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      const to = join(o.dir, f.path);
      if (buf.length !== f.size) failed ??= `${f.path}: live size ${buf.length}, the record says ${f.size}`;
      else if (createHash('sha256').update(buf).digest('hex') !== f.sha256) failed ??= `${f.path}: live bytes differ from the record (sha256)`;
      else if (assetHash(buf, to) !== f.asset) failed ??= `${f.path}: live bytes differ from the record (asset hash)`;
      if (failed) return;
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, buf);
      files.set(f.path, to);
      bytes += buf.length;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.concurrency ?? 16, o.files.length)) }, worker));
  if (failed) {
    rmSync(o.dir, { recursive: true, force: true });
    return { ok: false, reason: failed };
  }
  return { ok: true, files, bytes };
}

// ---------------- код Worker-а кроку 1 ----------------
// Крок 1 іде на коді Worker-а, який зараз живий (запис `workerCommit`), а не на новому: якщо код між живим комітом і HEAD
// однаковий — з робочої копії; якщо ні — `git archive <живий коміт>` у `out-deploy/worker-code/<коміт>/` і wrangler звідти.

/**
 * Шлях — лише інструмент викладання (не сайт, не Worker, не сервер): `scripts/site/`, `tests/`, `.github/`, `docs/`, `*.md`.
 * @param {string} rel posix-шлях від кореня репозиторію
 */
export function isToolingPath(rel) {
  return /^(scripts\/site\/|tests\/|\.github\/|docs\/)/.test(rel) || /\.md$/i.test(rel);
}

/** Шляхи, з яких складається (і бандлиться) код Worker-а кожного виду. */
export const WORKER_CODE_PATHS = {
  edge: ['workers/edge/src', 'workers/stats/src', 'workers/edge/wrangler.json', 'workers/edge/tsconfig.json', 'packages/contracts/src', 'lib'],
  prelaunch: ['workers/prelaunch/src', 'workers/prelaunch/wrangler.json', 'workers/edge/src', 'workers/stats/src', 'packages/contracts/src', 'lib'],
};

/**
 * @typedef {{ cmd: string, args: string[] }} Cmd
 * @typedef {(args: string[]) => Promise<{ code: number, stdout: string }>} Git
 * @typedef {{ source: 'checkout', commit: string } | { source: 'archive', commit: string, changed: string[] } | { source: 'error', reason: string }} WorkerCodePlan
 */

/**
 * Звідки брати код Worker-а виду `kind`, щоб він був таким, як на коміті `liveCommit`.
 * @param {{ git: Git, kind: WorkerKind, liveCommit: string, head: string }} o
 * @returns {Promise<WorkerCodePlan>}
 */
export async function planWorkerCode(o) {
  if (!/^[0-9a-f]{7,40}$/.test(o.liveCommit)) {
    return { source: 'error', reason: `the live ${o.kind} Worker's commit is unknown (${o.liveCommit}); give it with --previous-worker-commit <sha>` };
  }
  if (o.head.startsWith(o.liveCommit) || o.liveCommit.startsWith(o.head)) return { source: 'checkout', commit: o.head };
  const exists = await o.git(['cat-file', '-e', `${o.liveCommit}^{commit}`]);
  if (exists.code !== 0) return { source: 'error', reason: `commit ${o.liveCommit} is not in this repository (git fetch?)` };
  const d = await o.git(['diff', '--name-only', o.liveCommit, o.head, '--', ...WORKER_CODE_PATHS[o.kind]]);
  if (d.code !== 0) return { source: 'error', reason: `git diff ${o.liveCommit} ${o.head} failed` };
  const changed = d.stdout.split(/\r?\n/).filter(Boolean);
  return changed.length ? { source: 'archive', commit: o.liveCommit, changed } : { source: 'checkout', commit: o.liveCommit };
}

/**
 * Специфікатори імпортів модуля (`import … from 'x'`, `export … from 'x'`, `import 'x'`, `import('x')`).
 * @param {string} text
 */
export function importSpecifiers(text) {
  const out = new Set();
  const re = /^\s*(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
  for (const m of text.matchAll(re)) out.add(m[1] ?? m[2] ?? m[3]);
  return [...out];
}

/** Голий пакет специфікатора (`zod`, `@scope/pkg`) або null (відносний, `node:`, `cloudflare:`). @param {string} s */
export function bareName(s) {
  if (s.startsWith('.') || s.startsWith('/') || /^[a-z]+:/.test(s)) return null;
  const m = /^((?:@[a-z0-9~][\w.-]*\/)?[a-z0-9~][\w.-]*)(?:\/.*)?$/i.exec(s);
  return m ? m[1] : null;
}

/**
 * Голі імпорти (`zod`, `@scope/pkg`) у тексті модуля; відносні, `node:` і `cloudflare:` — ні.
 * @param {string} text
 */
export function bareImports(text) {
  const out = new Set();
  for (const s of importSpecifiers(text)) {
    const n = bareName(s);
    if (n) out.add(n);
  }
  return [...out].sort(cmp);
}

/**
 * Голі залежності того, що бандлиться від точки входу (обхід відносних імпортів, як у бандлера).
 * @param {string} entry абсолютний шлях
 */
export function bundledBareImports(entry) {
  const exts = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.js', '/index.mjs'];
  const seen = new Set();
  const bare = new Set();
  const stack = [entry];
  while (stack.length) {
    const f = /** @type {string} */ (stack.pop());
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of importSpecifiers(readFileSync(f, 'utf8'))) {
      const n = bareName(spec);
      if (n) bare.add(n);
      else if (spec.startsWith('.')) {
        const base = join(dirname(f), spec);
        const hit = exts.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
        if (hit) stack.push(hit);
      }
    }
  }
  return [...bare].sort(cmp);
}

/** @param {string} start @param {string} name */
function packageDirOf(start, name) {
  let d = dirname(start);
  for (;;) {
    const pj = join(d, 'package.json');
    if (existsSync(pj)) {
      try {
        if (JSON.parse(readFileSync(pj, 'utf8')).name === name) return d;
      } catch {
        /* далі вгору */
      }
    }
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

/**
 * Код Worker-а з коміту в окрему теку (без посилань на node_modules): `git archive` + розпакування; голі залежності
 * копіюються (без посилань) з node_modules робочої копії у `<тека>/node_modules`.
 * @param {{ run: (cmd: string, args: string[], opts: { cwd: string, env: NodeJS.ProcessEnv, capture?: boolean }) => Promise<{ code: number, stdout: string }>,
 *   env: NodeJS.ProcessEnv, root: string, stateDir: string, kind: WorkerKind, commit: string, tar?: string }} o
 * @returns {Promise<{ ok: true, codeRoot: string, deps: string[] } | { ok: false, reason: string }>}
 */
export async function prepareWorkerArchive(o) {
  const codeRoot = join(o.stateDir, 'worker-code', `${o.kind}-${o.commit.slice(0, 12)}`);
  const tarFile = `${codeRoot}.tar`;
  rmSync(codeRoot, { recursive: true, force: true });
  mkdirSync(codeRoot, { recursive: true });
  // `git archive` відмовляє, коли шляху в тому коміті ще немає (`workers/stats` з'явився 2026-12-30).
  const all = WORKER_CODE_PATHS[o.kind];
  const ls = await o.run('git', ['ls-tree', '--name-only', o.commit, '--', ...all], { cwd: o.root, env: o.env, capture: true });
  if (ls.code !== 0) return { ok: false, reason: `git ls-tree ${o.commit} failed (exit ${ls.code})` };
  const there = new Set(ls.stdout.split(/\r?\n/));
  const a = await o.run('git', ['archive', '--format=tar', '-o', tarFile, o.commit, '--', ...all.filter((p) => there.has(p))], { cwd: o.root, env: o.env, capture: true });
  if (a.code !== 0) return { ok: false, reason: `git archive ${o.commit} failed (exit ${a.code})` };
  const tar = o.tar ?? (process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'tar');
  const x = await o.run(tar, ['-xf', tarFile, '-C', codeRoot], { cwd: o.root, env: o.env, capture: true });
  rmSync(tarFile, { force: true });
  if (x.code !== 0) return { ok: false, reason: `unpacking the Worker code of ${o.commit} failed (exit ${x.code})` };
  let main = 'src/index.ts';
  try {
    main = JSON.parse(readFileSync(join(codeRoot, 'workers', o.kind, 'wrangler.json'), 'utf8')).main ?? main;
  } catch {
    return { ok: false, reason: `no workers/${o.kind}/wrangler.json at ${o.commit}` };
  }
  const entry = join(codeRoot, 'workers', o.kind, main);
  if (!existsSync(entry)) return { ok: false, reason: `entry ${main} of the ${o.kind} Worker is missing at ${o.commit}` };
  const names = bundledBareImports(entry);
  const { createRequire } = await import('node:module');
  const deps = [];
  for (const name of names) {
    let dir = null;
    for (const base of ['packages/contracts', `workers/${o.kind}`, 'workers/edge', '.']) {
      try {
        const req = createRequire(join(o.root, base, 'package.json'));
        dir = packageDirOf((await import('node:fs')).realpathSync(req.resolve(name)), name);
        if (dir) break;
      } catch {
        /* наступна база */
      }
    }
    if (!dir) return { ok: false, reason: `cannot resolve ${name} for the archived Worker code` };
    cpSync(dir, join(codeRoot, 'node_modules', name), { recursive: true, dereference: true });
    deps.push(name);
  }
  return { ok: true, codeRoot, deps };
}
