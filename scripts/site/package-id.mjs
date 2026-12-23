// @ts-check
// Посвідчення пакета (2026-12-22): дзеркало й time2fest.com мають отримати ТОЙ САМИЙ пакет — один коміт, одна збірка,
// однакові байти. `/package-id.json` у корені пакета: коміт, час збірки і sha256 над відсортованим списком
// (шлях, sha256 файлу). Сам `package-id.json` у хеш не входить; хеш залежить лише від байтів файлів і їхніх шляхів,
// тож та сама тека дає той самий хеш на будь-якій машині. Worker віддає файл як звичайний, з `no-store`.
//   node scripts/site/package-id.mjs <dir> [--commit <sha>]   — записати
//   node scripts/site/package-id.mjs <dir> --verify           — перерахувати й порівняти із записаним (код 1 — різниця)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ID_FILE = 'package-id.json';
/** Список файлів, перенесених з іншої збірки на час двокрокового викладання (`deploy-steps.mjs`); у хеш не входить. */
export const CARRIED_FILE = 'package-carried.json';
/** Службові файли кореня пакета, що не входять у хеш. */
export const META_FILES = [PACKAGE_ID_FILE, CARRIED_FILE];

/** @param {string} dir @param {string} [prefix] @returns {string[]} posix-шляхи всіх файлів */
export function walk(dir, prefix = '') {
  /** @type {string[]} */
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(join(dir, e.name), rel));
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

/** Порівняння за кодовими одиницями (не за локаллю): той самий порядок на будь-якій машині. @param {string} a @param {string} b */
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * sha256 файлу з кешем на час процесу за (пристрій, inode, розмір, mtime): жорсткі посилання (жива тека, теки кроків
 * `deploy-steps.mjs`, пакет з `fetch-package.mjs`) і та сама тека двічі читаються з диска один раз. Зміна файлу на місці
 * змінює mtime — кеш промахується.
 * @type {Map<string, string>}
 */
const shaCache = new Map();
/** @param {string} file */
export function fileSha256(file) {
  const st = statSync(file, { bigint: true });
  const key = `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}`;
  const hit = st.ino ? shaCache.get(key) : undefined;
  if (hit) return hit;
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (st.ino) shaCache.set(key, sha);
  return sha;
}

/**
 * Хеш пакета: sha256 над рядками `<шлях>\t<sha256 файлу>\n` у порядку шляхів. Службові файли (`META_FILES`)
 * пропускаються; `o.skip` — ще шляхи поза збіркою (перенесені файли іншої збірки, `deploy-steps.mjs`).
 * @param {string} dir
 * @param {{ skip?: Set<string>, fileHashes?: Map<string, string> }} [o] `fileHashes` — куди скласти sha256 кожного файлу
 * @returns {{ hash: string, files: number }}
 */
export function packageHash(dir, o = {}) {
  const files = walk(dir)
    .filter((f) => !META_FILES.includes(f) && !o.skip?.has(f))
    .sort(cmp);
  const h = createHash('sha256');
  for (const rel of files) {
    const fileHash = fileSha256(join(dir, rel));
    o.fileHashes?.set(rel, fileHash);
    h.update(`${rel}\t${fileHash}\n`);
  }
  return { hash: h.digest('hex'), files: files.length };
}

/**
 * @typedef {{ commit: string, dirty: boolean, builtAt: string, files: number, sha256: string }} PackageId
 */

/**
 * Пише `package-id.json` у корінь пакета й повертає його вміст.
 * @param {string} dir
 * @param {{ commit: string, dirty?: boolean, builtAt?: string }} o
 * @returns {PackageId}
 */
export function writePackageId(dir, o) {
  const { hash, files } = packageHash(dir);
  /** @type {PackageId} */
  const id = { commit: o.commit, dirty: Boolean(o.dirty), builtAt: o.builtAt ?? new Date().toISOString(), files, sha256: hash };
  writeFileSync(join(dir, PACKAGE_ID_FILE), `${JSON.stringify(id, null, 2)}\n`);
  return id;
}

/** @param {string} dir @returns {PackageId | null} */
export function readPackageId(dir) {
  const p = join(dir, PACKAGE_ID_FILE);
  if (!existsSync(p)) return null;
  try {
    const v = JSON.parse(readFileSync(p, 'utf8'));
    return v && typeof v.sha256 === 'string' && typeof v.commit === 'string' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Перевірка: записане посвідчення відповідає байтам теки.
 * @param {string} dir
 * @param {{ skip?: Set<string>, fileHashes?: Map<string, string> }} [o] як у `packageHash`
 * @returns {{ ok: true, id: PackageId } | { ok: false, reason: string }}
 */
export function verifyPackageId(dir, o = {}) {
  const id = readPackageId(dir);
  if (!id) return { ok: false, reason: `${PACKAGE_ID_FILE} is missing or unreadable` };
  const { hash, files } = packageHash(dir, o);
  if (hash !== id.sha256) return { ok: false, reason: `files changed since packaging: recorded ${id.sha256.slice(0, 12)}, now ${hash.slice(0, 12)}` };
  if (files !== id.files) return { ok: false, reason: `file count changed: recorded ${id.files}, now ${files}` };
  return { ok: true, id };
}

/** Коміт і чи є незакомічені зміни. @param {string} cwd @returns {{ commit: string, dirty: boolean }} */
export function gitState(cwd) {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd, encoding: 'utf8' }).trim();
  return { commit, dirty: status.length > 0 };
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** @param {string[]} argv */
function main(argv) {
  const dirArg = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--commit');
  if (!dirArg) {
    console.error('usage: node scripts/site/package-id.mjs <dir> [--commit <sha>] [--verify]');
    return 2;
  }
  const dir = resolve(ROOT, dirArg);
  if (!existsSync(dir)) {
    console.error(`[package-id] missing: ${dir}`);
    return 2;
  }
  if (argv.includes('--verify')) {
    const r = verifyPackageId(dir);
    if (!r.ok) {
      console.error(`[package-id] ${r.reason}`);
      return 1;
    }
    console.log(`[package-id] ok: commit ${r.id.commit}, sha256 ${r.id.sha256}`);
    return 0;
  }
  const i = argv.indexOf('--commit');
  const git = i >= 0 ? { commit: String(argv[i + 1]), dirty: false } : gitState(ROOT);
  const id = writePackageId(dir, git);
  console.log(`[package-id] commit ${id.commit}${id.dirty ? ' (dirty)' : ''}, ${id.files} files, sha256 ${id.sha256}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(main(process.argv.slice(2)));
}
