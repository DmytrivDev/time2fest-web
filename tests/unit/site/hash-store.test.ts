// Сховище хешів (scripts/site/hash-store.mjs) і хук wrangler (scripts/site/wrangler-hash-hook.cjs): кожен файл читається
// один раз — і для посвідчення пакета, і для wrangler.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assetHash,
  filesOf,
  hashesOf,
  hashFiles,
  hashStats,
  openHashStore,
  resetStoreForTests,
  saveStore,
  wranglerEnv,
} from '../../../scripts/site/hash-store.mjs';
import { packageHash } from '../../../scripts/site/package-id.mjs';

const require = createRequire(import.meta.url);
const hook = require('../../../scripts/site/wrangler-hash-hook.cjs') as {
  patchSource: (src: string) => string | null;
  makeLookup: (map: Record<string, { h: string; s: number; m: number }>, compute: (p: string) => string) => { lookup: (p: string) => string | null; state: { hit: number; miss: number; verified: number } };
  VERIFY: number;
};
const WRANGLER_CLI = path.join(path.dirname(require.resolve('wrangler/package.json')), 'wrangler-dist', 'cli.js');

let tmp: string;
beforeEach(() => {
  resetStoreForTests();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-hash-'));
});
afterEach(() => {
  resetStoreForTests();
  fs.rmSync(tmp, { recursive: true, force: true });
});
const put = (rel: string, body: string) => {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('hashesOf / hashFiles', () => {
  it('файл читається один раз; жорстке посилання — той самий файл; зміна на місці — читається знову', () => {
    const a = put('pkg/a.js', 'one');
    expect(hashesOf(a).sha256).toBe(sha('one'));
    expect(hashesOf(a).sha256).toBe(sha('one'));
    expect(hashStats().reads).toBe(1);
    const link = path.join(tmp, 'live-a.js');
    fs.linkSync(a, link);
    expect(hashesOf(link)).toEqual(hashesOf(a));
    expect(hashStats().reads).toBe(1);
    fs.writeFileSync(a, 'two!');
    fs.utimesSync(a, new Date(), new Date(Date.now() + 5000));
    expect(hashesOf(link).sha256).toBe(sha('two!'));
    expect(hashStats().reads).toBe(2);
  });

  it('паралельно хешує теку; packageHash далі не читає диск', async () => {
    for (let i = 0; i < 40; i += 1) put(`pkg/f${i}.html`, `<p>${i}</p>`);
    const r = await hashFiles(filesOf(path.join(tmp, 'pkg')), { concurrency: 8 });
    expect(r.read).toBe(40);
    const before = hashStats().reads;
    packageHash(path.join(tmp, 'pkg'));
    expect(hashStats().reads).toBe(before);
    expect((await hashFiles(filesOf(path.join(tmp, 'pkg')))).read).toBe(0);
  });

  it('сховище на диску переживає процес; readOnly (--dry-run) нічого не пише', () => {
    const store = path.join(tmp, 'store.json');
    const a = put('pkg/a.css', 'body{}');
    openHashStore(store, { readOnly: true });
    hashesOf(a);
    saveStore();
    expect(fs.existsSync(store)).toBe(false);
    resetStoreForTests();
    openHashStore(store);
    hashesOf(a);
    saveStore();
    expect(fs.existsSync(store)).toBe(true);
    resetStoreForTests();
    openHashStore(store);
    expect(hashesOf(a).sha256).toBe(sha('body{}'));
    expect(hashStats().reads).toBe(0);
  });
});

describe('хеш ассета і хук wrangler', () => {
  it('формула — та сама, що в hashFile встановленого wrangler, і місце вставки там одне', () => {
    const src = fs.readFileSync(WRANGLER_CLI, 'utf8');
    expect(src).toMatch(/const contents = fs\d*\.readFileSync\(filepath\);\s*const base64Contents = contents\.toString\("base64"\);\s*const extension2 = path\d*\.extname\(filepath\)\.substring\(1\);\s*return blake3Wasm\.hash\(base64Contents \+ extension2\)\.toString\("hex"\)\.slice\(0, 32\);/);
    const patched = hook.patchSource(src);
    expect(patched).not.toBeNull();
    expect(patched!.length - src.length).toBeGreaterThan(0);
    expect(hook.patchSource('function hashFile(filepath) { return 1 }')).toBeNull();
    const blake = createRequire(WRANGLER_CLI)('blake3-wasm');
    const f = put('a/x.js', 'console.log(1)');
    expect(assetHash(fs.readFileSync(f), f)).toBe(blake.hash(Buffer.from('console.log(1)').toString('base64') + 'js').toString('hex').slice(0, 32));
  });

  it('мапа для wrangler: кожен файл теки з хешем, розміром і mtime; змінна середовища й --require хука', async () => {
    put('step/index.html', '<html>');
    put('step/_next/static/a.js', 'a');
    const env = await wranglerEnv(path.join(tmp, 'step'), path.join(tmp, 'state', 'map.json'), { NODE_OPTIONS: '--max-old-space-size=4096' });
    expect(env.NODE_OPTIONS).toMatch(/^--max-old-space-size=4096 --require ".*wrangler-hash-hook\.cjs"$/);
    const map = JSON.parse(fs.readFileSync(env.T2F_ASSET_HASHES!, 'utf8'));
    expect(Object.keys(map)).toHaveLength(2);
    for (const f of filesOf(path.join(tmp, 'step'))) {
      const st = fs.statSync(f);
      expect(map[path.resolve(f)]).toEqual({ h: assetHash(fs.readFileSync(f), f), s: st.size, m: st.mtimeMs });
    }
  });

  it('хук: відповідь з мапи лише при тих самих розмірі й mtime; перші відповіді звіряються з обчисленням', () => {
    const f = put('a.js', 'abc');
    const st = fs.statSync(f);
    const good = { [path.resolve(f)]: { h: 'H', s: st.size, m: st.mtimeMs } };
    const { lookup, state } = hook.makeLookup(good, () => 'H');
    expect(lookup(f)).toBe('H');
    expect(state.verified).toBe(1);
    expect(lookup(path.join(tmp, 'other.js'))).toBeNull();
    expect(hook.makeLookup({ [path.resolve(f)]: { h: 'H', s: st.size + 1, m: st.mtimeMs } }, () => 'H').lookup(f)).toBeNull();
    expect(() => hook.makeLookup(good, () => 'REAL').lookup(f)).toThrow(/wrangler computes REAL/);
  });
});
