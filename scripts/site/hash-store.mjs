// @ts-check
// Сховище хешів файлів (2026-12-23): кожен файл пакета читається з диска ОДИН раз на машині. З одного читання — два хеші:
// sha256 (посвідчення пакета, `package-id.mjs`) і хеш ассета wrangler (blake3 над base64 вмісту + розширення, перші 32
// hex — як `hashFile` у wrangler-dist/cli.js). Ключ — (том, file id) файлу з перевіркою розміру й mtime: жорсткі
// посилання (пакет з `fetch-package.mjs`, жива тека, теки кроків `deploy-steps.mjs`) — один файл, одне читання. Зміна
// файлу на місці змінює mtime — запис не збігається, файл читається знову.
//
// Сховище на диску — `T2F_HASH_STORE` або `~/.t2f/asset-hashes.json`; пишуть `fetch-package.mjs` і `deploy-site.mjs`
// (`openHashStore`). Без `openHashStore` (бібліотека, тести) — лише пам'ять процесу. Wrangler отримує готові хеші через
// `wrangler-hash-hook.cjs` (`wranglerEnv`).
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STORE_ENV = 'T2F_HASH_STORE';
const STORE_VERSION = 1;
/** Скільки файлів читається одночасно. */
export const HASH_CONCURRENCY = 16;
/** Найбільше записів у сховищі (старші за останнім використанням відкидаються при записі). */
const MAX_ENTRIES = 400_000;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** Передзавантаження для wrangler: відповідає на `hashFile` з готової мапи. */
export const WRANGLER_HOOK = join(ROOT, 'scripts', 'site', 'wrangler-hash-hook.cjs');

/** blake3 з тієї самої копії, що в wrangler. @type {{ hash: (s: string) => Buffer } | null} */
let blake = null;
const blake3 = () => {
  if (!blake) {
    const req = createRequire(createRequire(join(ROOT, 'package.json')).resolve('wrangler/package.json'));
    blake = /** @type {{ hash: (s: string) => Buffer }} */ (req('blake3-wasm'));
  }
  return blake;
};

/**
 * Хеш ассета так, як його рахує wrangler (`hashFile`): blake3(base64(вміст) + розширення без крапки), 32 hex.
 * @param {Buffer} buf @param {string} file
 */
export const assetHash = (buf, file) => blake3().hash(buf.toString('base64') + extname(file).substring(1)).toString('hex').slice(0, 32);

/**
 * @typedef {{ size: string, mtimeNs: string, sha256: string, asset: string, used: number }} Entry
 * @typedef {{ sha256: string, asset: string }} Hashes
 */

/** @type {Map<string, Entry>} */
const mem = new Map();
/**
 * Файли-заглушки живої збірки (`registerPlaceholder`): розмір справжній, байтів немає, хеші — з запису. Лише в пам'яті
 * процесу; у сховище не пишуться. Ключ — dev:ino, значення — час створення файлу (`birthtimeNs`).
 *
 * Самого dev:ino замало (2026-12-23, run 51386388922): ext4 одразу віддає звільнений номер inode новому файлу. Заглушки
 * живої теки, перев'язані на файли пакета (`relinkIdentical`), звільнили свої inode, а 19 файлів, щойно завантажених
 * з хоста для кроку 2, отримали ті самі номери — і вважалися заглушками. Тому заглушка — це ключ **і** ознака, якої
 * справжній файл випадково не має (`placeholderStat`): поза Windows — права 000 (їх ставить лише `registerPlaceholder`;
 * запис у заглушку їх не знімає), на Windows — той самий час створення (NTFS не віддає ідентифікатор файлу повторно
 * одразу, а час створення не змінюється від запису й спільний для жорстких посилань).
 * @type {Map<string, { birthtimeNs: bigint, size: bigint, mtimeNs: bigint }>}
 */
const placeholders = new Map();
/** @type {string | null} */
let storePath = null;
let dirty = false;
let readOnly = false;
let reads = 0;
let readBytes = 0;
let hits = 0;

/** @param {import('node:fs').BigIntStats} st */
const keyOf = (st) => (st.ino ? `${st.dev}:${st.ino}` : null);

/**
 * Чи цей stat — заглушка (або жорстке посилання на неї). Єдина ознака для `isPlaceholder`, `hashesOf`, мапи wrangler
 * (`p: 1`) і через неї `wrangler-hash-hook.cjs`.
 * @param {import('node:fs').BigIntStats} st
 */
function placeholderStat(st) {
  const k = keyOf(st);
  const rec = k ? placeholders.get(k) : undefined;
  if (!rec) return false;
  if (process.platform !== 'win32') return (st.mode & 0o777n) === 0n;
  // без часу створення (файлова система його не дає) — ще й той самий розмір і mtime
  return st.birthtimeNs === rec.birthtimeNs && (rec.birthtimeNs !== 0n || (st.size === rec.size && st.mtimeNs === rec.mtimeNs));
}

/**
 * Файл зникає (його місце займе інший): заглушка забувається, якщо це було останнє посилання на неї — щоб звільнений
 * номер inode не лишався в списку. Викликати перед видаленням. @param {string} file
 */
export function forgetPlaceholder(file) {
  let st;
  try {
    st = lstatSync(file, { bigint: true });
  } catch {
    return;
  }
  const k = keyOf(st);
  if (k && Number(st.nlink) <= 1 && placeholders.has(k)) {
    placeholders.delete(k);
    mem.delete(k);
  }
}

/**
 * Підключає сховище на диску (і записує його при виході процесу).
 * @param {string} [p]
 * @param {{ readOnly?: boolean }} [o] `readOnly` — лише читати (--dry-run)
 * @returns {string} шлях сховища
 */
export function openHashStore(p = process.env[STORE_ENV] ?? join(homedir(), '.t2f', 'asset-hashes.json'), o = {}) {
  storePath = resolve(p);
  readOnly = Boolean(o.readOnly);
  if (existsSync(storePath)) {
    try {
      const v = JSON.parse(readFileSync(storePath, 'utf8'));
      if (v?.version === STORE_VERSION && v.entries && typeof v.entries === 'object') {
        for (const [k, e] of Object.entries(v.entries)) if (!mem.has(k)) mem.set(k, /** @type {Entry} */ (e));
      }
    } catch {
      // зіпсоване сховище — як порожнє: файли просто прочитаються знову
    }
  }
  process.once('exit', () => saveStore());
  return storePath;
}

/** Записує сховище (атомарно, через тимчасовий файл). */
export function saveStore() {
  if (!storePath || !dirty || readOnly) return;
  let entries = [...mem].filter(([k]) => !placeholders.has(k));
  if (entries.length > MAX_ENTRIES) entries = entries.sort((a, b) => b[1].used - a[1].used).slice(0, MAX_ENTRIES);
  mkdirSync(dirname(storePath), { recursive: true });
  const tmp = `${storePath}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: STORE_VERSION, entries: Object.fromEntries(entries) }));
  renameSync(tmp, storePath);
  dirty = false;
}

/** Лічильники процесу: скільки файлів і байтів прочитано, скільки взято зі сховища. */
export const hashStats = () => ({ reads, readBytes, hits, entries: mem.size, store: storePath });

/** @param {import('node:fs').BigIntStats} st @returns {Hashes | null} */
function lookup(st) {
  const k = keyOf(st);
  const e = k ? mem.get(k) : undefined;
  // запис заглушки, чий номер inode вже в іншого (справжнього) файлу, — не його хеші
  if (k && placeholders.has(k) && !placeholderStat(st)) return null;
  if (!e || e.size !== String(st.size) || e.mtimeNs !== String(st.mtimeNs)) return null;
  e.used = Date.now();
  hits += 1;
  return { sha256: e.sha256, asset: e.asset };
}

/** @param {string} file @param {import('node:fs').BigIntStats} st @param {Buffer} buf @returns {Hashes} */
function remember(file, st, buf) {
  const h = { sha256: createHash('sha256').update(buf).digest('hex'), asset: assetHash(buf, file) };
  reads += 1;
  readBytes += buf.length;
  const k = keyOf(st);
  if (k) {
    mem.set(k, { size: String(st.size), mtimeNs: String(st.mtimeNs), ...h, used: Date.now() });
    dirty = true;
  }
  return h;
}

/** Хеші файлу: зі сховища, інакше одне читання. @param {string} file @returns {Hashes} */
export function hashesOf(file) {
  const st = statSync(file, { bigint: true });
  const hit = lookup(st);
  if (hit) return hit;
  if (placeholderStat(st)) throw new Error(`${file}: a placeholder of the live build changed; its bytes are not here`);
  return remember(file, st, readFileSync(file));
}

/**
 * Створює файл-заглушку живої збірки: справжній розмір (розріджений файл, без даних), хеші — з запису. Для wrangler
 * заглушка — звичайний файл зі своїм хешем (`wranglerMap` позначає її `p: 1`), а `wrangler-hash-hook.cjs` зупиняє
 * викладання, якщо Cloudflare попросить її байти. Поза Windows файл ще й без прав читання: wrangler без хука впав би на
 * читанні, а не надіслав нулі.
 * @param {string} file
 * @param {{ size: number, sha256: string, asset: string }} h
 */
export function registerPlaceholder(file, h) {
  mkdirSync(dirname(file), { recursive: true });
  // Наявний файл (зокрема заглушка з правами 000 поза Windows: писати в неї — EACCES) прибирається, а не
  // переписується: видалення потребує лише права запису в теку, а жорсткі посилання на старий файл не змінюються.
  const old = (() => {
    try {
      return lstatSync(file, { bigint: true });
    } catch {
      return null;
    }
  })();
  if (old) {
    forgetPlaceholder(file);
    const k0 = keyOf(old);
    if (k0 && Number(old.nlink) <= 1) mem.delete(k0);
    rmSync(file, { force: true });
  }
  writeFileSync(file, '', { flag: 'wx' });
  truncateSync(file, h.size);
  if (process.platform !== 'win32') chmodSync(file, 0o000);
  const st = statSync(file, { bigint: true });
  const k = keyOf(st);
  if (!k) throw new Error(`${file}: no file id on this filesystem; placeholders need one`);
  mem.set(k, { size: String(st.size), mtimeNs: String(st.mtimeNs), sha256: h.sha256, asset: h.asset, used: Date.now() });
  placeholders.set(k, { birthtimeNs: st.birthtimeNs, size: st.size, mtimeNs: st.mtimeNs });
}

/** Чи це заглушка (або жорстке посилання на неї); ознака — `placeholderStat`. @param {string} file */
export function isPlaceholder(file) {
  return placeholderStat(statSync(file, { bigint: true }));
}

/**
 * Хешує файли, яких ще немає у сховищі, паралельно (`HASH_CONCURRENCY` читань одночасно). Після цього `hashesOf`
 * для них не читає диск.
 * @param {string[]} files абсолютні шляхи
 * @param {{ concurrency?: number }} [o]
 * @returns {Promise<{ read: number, bytes: number }>}
 */
export async function hashFiles(files, o = {}) {
  let i = 0;
  let read = 0;
  let bytes = 0;
  const worker = async () => {
    while (i < files.length) {
      const f = files[i++];
      const st = statSync(f, { bigint: true });
      if (lookup(st)) continue;
      const buf = await readFile(f);
      remember(f, st, buf);
      read += 1;
      bytes += buf.length;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency ?? HASH_CONCURRENCY) }, worker));
  return { read, bytes };
}

/** @param {string} dir @returns {string[]} абсолютні шляхи всіх файлів теки */
export function filesOf(dir) {
  /** @type {string[]} */
  const out = [];
  const go = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) go(p);
      else if (e.isFile()) out.push(p);
    }
  };
  go(dir);
  return out;
}

/** Хешує всю теку паралельно (те, що вже у сховищі, не читається). @param {string} dir */
export const hashDir = (dir) => hashFiles(filesOf(dir));

/**
 * Мапа для `wrangler-hash-hook.cjs`: абсолютний шлях → { h: хеш ассета, s: розмір, m: mtimeMs } для кожного файлу теки.
 * Файли поза сховищем спершу хешуються (паралельно).
 * @param {string} dir
 * @returns {Promise<Record<string, { h: string, s: number, m: number, p?: 1 }>>}
 */
export async function wranglerMap(dir) {
  const files = filesOf(dir);
  await hashFiles(files);
  /** @type {Record<string, { h: string, s: number, m: number, p?: 1 }>} */
  const map = {};
  for (const f of files) {
    // mtimeMs — з числового stat (дробовий), як його бачить хук; bigint-stat дає ціле й ніколи б не збігся
    const st = statSync(f);
    map[resolve(f)] = isPlaceholder(f) ? { h: hashesOf(f).asset, s: st.size, m: st.mtimeMs, p: 1 } : { h: hashesOf(f).asset, s: st.size, m: st.mtimeMs };
  }
  return map;
}

/**
 * Пише мапу для теки й повертає змінні середовища для wrangler: `T2F_ASSET_HASHES` і `NODE_OPTIONS --require <hook>`.
 * @param {string} dir тека ассетів
 * @param {string} mapFile куди записати мапу
 * @param {NodeJS.ProcessEnv} env
 * @returns {Promise<NodeJS.ProcessEnv>}
 */
export async function wranglerEnv(dir, mapFile, env) {
  const map = await wranglerMap(dir);
  mkdirSync(dirname(mapFile), { recursive: true });
  writeFileSync(mapFile, JSON.stringify(map));
  saveStore();
  const opts = `${env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(WRANGLER_HOOK)}`.trim();
  return { ...env, T2F_ASSET_HASHES: mapFile, T2F_ASKED_FILE: `${mapFile}.asked`, NODE_OPTIONS: opts };
}

/** Лише для тестів: забути все в пам'яті. */
export function resetStoreForTests() {
  mem.clear();
  placeholders.clear();
  storePath = null;
  dirty = false;
  reads = 0;
  readBytes = 0;
  hits = 0;
}
