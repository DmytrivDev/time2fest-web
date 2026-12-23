// @ts-check
// Передзавантаження для wrangler (`NODE_OPTIONS=--require <цей файл>`, `T2F_ASSET_HASHES=<мапа>`), 2026-12-23.
// `hashFile` у wrangler-dist/cli.js читає кожен ассет, щоб порахувати blake3; ми вже маємо ці хеші (`hash-store.mjs`).
// Хук вставляє на початок `hashFile` відповідь з мапи — лише коли розмір і mtime файлу ті самі, інакше wrangler рахує сам.
// Перші VERIFY відповідей перевіряються справжнім обчисленням: розбіжність формули — помилка, а не тихо хибний маніфест.
// Якщо місце вставки не знайдене (інша версія wrangler) — попередження, і wrangler хешує сам (повільно, але правильно).
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const VERIFY = 3;
const ANCHOR = /const contents = (fs\d*)\.readFileSync\(filepath\);\s*const base64Contents = contents\.toString\("base64"\);/g;

/**
 * Вставляє відповідь з мапи на початок `hashFile`.
 * @param {string} src текст cli.js
 * @returns {string | null} змінений текст або null, якщо місце не одне
 */
function patchSource(src) {
  const found = src.match(ANCHOR);
  if (!found || found.length !== 1) return null;
  return src.replace(ANCHOR, (m) => `{ const __t2f = globalThis.__t2fHash(filepath); if (__t2f) return __t2f; } ${m}`);
}

/**
 * @param {Record<string, { h: string, s: number, m: number }>} map
 * @param {(file: string) => string} compute справжній хеш (для перевірки перших відповідей)
 */
function makeLookup(map, compute) {
  const state = { hit: 0, miss: 0, verified: 0 };
  /** @param {string} p */
  const lookup = (p) => {
    const e = map[path.resolve(p)];
    if (!e) {
      state.miss += 1;
      return null;
    }
    const st = fs.statSync(p);
    if (st.size !== e.s || st.mtimeMs !== e.m) {
      state.miss += 1;
      return null;
    }
    if (state.verified < VERIFY) {
      const real = compute(p);
      if (real !== e.h) throw new Error(`t2f hash hook: prepared hash of ${p} is ${e.h}, wrangler computes ${real}`);
      state.verified += 1;
    }
    state.hit += 1;
    return e.h;
  };
  return { lookup, state };
}

module.exports = { patchSource, makeLookup, VERIFY };

if (process.env.T2F_ASSET_HASHES) {
  const map = JSON.parse(fs.readFileSync(process.env.T2F_ASSET_HASHES, 'utf8'));
  /** @type {((p: string) => string) | null} */
  let compute = null;
  const { lookup, state } = makeLookup(map, (p) => {
    if (!compute) throw new Error('t2f hash hook: blake3 not loaded');
    return compute(p);
  });
  /** @type {any} */ (globalThis).__t2fHash = lookup;
  let patched = false;
  const proto = /** @type {any} */ (Module.prototype);
  const orig = proto._compile;
  proto._compile = function (/** @type {string} */ src, /** @type {string} */ file) {
    if (!patched && /wrangler-dist[\\/]cli\.js$/.test(file)) {
      const next = patchSource(src);
      if (next) {
        patched = true;
        const blake = Module.createRequire(file)('blake3-wasm');
        compute = (p) => blake.hash(fs.readFileSync(p).toString('base64') + path.extname(p).substring(1)).toString('hex').slice(0, 32);
        src = next;
      } else {
        console.warn('t2f hash hook: hashFile not found in this wrangler; wrangler hashes the assets itself');
      }
    }
    return orig.call(this, src, file);
  };
  process.on('exit', () => {
    if (patched) console.log(`t2f hash hook: ${state.hit} prepared hashes used (${state.verified} verified by reading), ${state.miss} computed by wrangler`);
  });
}
