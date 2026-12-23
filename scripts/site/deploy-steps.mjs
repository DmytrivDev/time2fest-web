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
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { META_FILES, PACKAGE_ID_FILE, cmp, packageHash, walk } from './package-id.mjs';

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
export const SETTLE_MS = 30_000;
/** Скільки файлів кроку 1 перевіряти (усі `.css` + рівномірна вибірка решти). */
export const SAMPLE_SIZE = 40;

const STATIC_RE = /(^|\/)_next\/static\//;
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
 * }} LiveRecord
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
  if (r?.version !== RECORD_VERSION || typeof r.packageId?.sha256 !== 'string' || !r.files || !Array.isArray(r.carried)) {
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
const sha256Of = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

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
 * @param {{ env: string, worker: WorkerKind, step: 0 | 2, dir: string, packageId: PackageId, files: Map<string, string>, now?: () => Date }} o
 * @returns {LiveRecord}
 */
export function recordLive(stateDir, o) {
  const target = liveDir(stateDir, o.env);
  const sources = /** @type {Array<[string, string]>} */ ([...o.files.keys()].map((rel) => [rel, join(o.dir, rel)]));
  if (existsSync(join(o.dir, PACKAGE_ID_FILE))) sources.push([PACKAGE_ID_FILE, join(o.dir, PACKAGE_ID_FILE)]);
  materialize(target, sources);
  /** @type {LiveRecord} */
  const rec = {
    version: RECORD_VERSION,
    env: o.env,
    worker: o.worker,
    step: o.step,
    deployedAt: (o.now ?? (() => new Date()))().toISOString(),
    packageId: o.packageId,
    files: Object.fromEntries([...o.files].sort((a, b) => cmp(a[0], b[0]))),
    carried: [],
  };
  writeRecord(stateDir, rec);
  return rec;
}

/**
 * Тека кроку стає живою текою хоста, запис оновлюється.
 * @param {string} stateDir
 * @param {string} stepDir
 * @param {LiveRecord} rec
 */
export function promote(stateDir, stepDir, rec) {
  const target = liveDir(stateDir, rec.env);
  rmSync(target, { recursive: true, force: true });
  renameSync(stepDir, target);
  writeRecord(stateDir, rec);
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
    const got = createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex');
    if (got !== sha256Of(file)) return { ok: false, reason: `${u}: live bytes differ from ${o.dir}` };
  }
  return { ok: true, checked: refs.size };
}
