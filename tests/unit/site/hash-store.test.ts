// Сховище хешів (scripts/site/hash-store.mjs) і хук wrangler (scripts/site/wrangler-hash-hook.cjs): кожен файл читається
// один раз — і для посвідчення пакета, і для wrangler.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assetHash,
  filesOf,
  hashesOf,
  hashFiles,
  hashStats,
  isPlaceholder,
  openHashStore,
  registerPlaceholder,
  resetStoreForTests,
  saveStore,
  wranglerEnv,
} from '../../../scripts/site/hash-store.mjs';
import { packageHash } from '../../../scripts/site/package-id.mjs';

// stat крізь підміну: тест повторного номера inode (ext4 одразу віддає звільнений номер новому файлу) — і на Windows.
const statHook = vi.hoisted(() => ({ fn: null as null | ((file: string, st: fs.Stats | fs.BigIntStats) => fs.Stats | fs.BigIntStats) }));
vi.mock('node:fs', async (orig) => {
  const real = await orig<typeof import('node:fs')>();
  const wrap =
    <F extends (...a: never[]) => unknown>(f: F) =>
    (...a: Parameters<F>) => {
      const st = f(...a) as fs.Stats | fs.BigIntStats | undefined;
      return statHook.fn && st ? statHook.fn(String(a[0]), st) : st;
    };
  const statSync = wrap(real.statSync);
  const lstatSync = wrap(real.lstatSync);
  return { ...real, default: { ...real, statSync, lstatSync }, statSync, lstatSync };
});
/** Той самий stat з іншими полями. */
const withFields = <T extends object>(st: T, over: Partial<Record<keyof T, unknown>>): T => Object.assign(Object.create(Object.getPrototypeOf(st)), st, over);

const require = createRequire(import.meta.url);
const hook = require('../../../scripts/site/wrangler-hash-hook.cjs') as {
  patchSource: (src: string) => string | null;
  patchUpload: (src: string) => string | null;
  makeUploadCheck: (map: Record<string, { h: string; s: number; m: number; p?: 1 }>, askedFile?: string) => ((dir: string, rel: string) => void) & { done: () => void };
  makeLookup: (map: Record<string, { h: string; s: number; m: number }>, compute: (p: string) => string) => { lookup: (p: string) => string | null; state: { hit: number; miss: number; verified: number } };
  VERIFY: number;
};
const HOOK = path.resolve('scripts/site/wrangler-hash-hook.cjs');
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

  it('заглушка живої збірки: хеші з запису без читання; у мапі wrangler — p: 1; у сховище не пишеться', async () => {
    const f = path.join(tmp, 'live', 'uk', 'index.html');
    registerPlaceholder(f, { size: 12345, sha256: 'a'.repeat(64), asset: 'b'.repeat(32) });
    expect(fs.statSync(f).size).toBe(12345);
    expect(hashesOf(f)).toEqual({ sha256: 'a'.repeat(64), asset: 'b'.repeat(32) });
    const link = path.join(tmp, 'step1-index.html');
    fs.linkSync(f, link);
    expect(isPlaceholder(link)).toBe(true);
    expect(hashStats().reads).toBe(0);
    put('live/real.js', 'x');
    const env = await wranglerEnv(path.join(tmp, 'live'), path.join(tmp, 'map.json'), {});
    const map = JSON.parse(fs.readFileSync(env.T2F_ASSET_HASHES!, 'utf8'));
    expect(map[path.resolve(f)]).toMatchObject({ h: 'b'.repeat(32), s: 12345, p: 1 });
    expect(map[path.resolve(tmp, 'live', 'real.js')].p).toBeUndefined();
    const store = path.join(tmp, 'store.json');
    openHashStore(store);
    saveStore();
    expect(Object.values(JSON.parse(fs.readFileSync(store, 'utf8')).entries).map((e) => (e as { sha256: string }).sha256)).not.toContain('a'.repeat(64));
  });

  // Поза Windows заглушка має права 000: другий запис у неї давав EACCES (verify на Linux, 45f10daf). На Windows chmod
  // пропускається, тож права 000 тут перевіряються лише поза win32 — саме там, де помилка була.
  it('заглушка вдруге на тому самому місці: старий файл прибирається, не переписується; посилання на стару лишаються', () => {
    const f = path.join(tmp, 'live', 'a.js');
    registerPlaceholder(f, { size: 10, sha256: '1'.repeat(64), asset: '2'.repeat(32) });
    if (process.platform !== 'win32') {
      expect(fs.statSync(f).mode & 0o777).toBe(0);
      if (process.getuid?.() !== 0) expect(() => fs.writeFileSync(f, '')).toThrow(/EACCES/);
    }
    const link = path.join(tmp, 'step1-a.js');
    fs.linkSync(f, link);
    registerPlaceholder(f, { size: 20, sha256: '3'.repeat(64), asset: '4'.repeat(32) });
    expect(fs.statSync(f).size).toBe(20);
    if (process.platform !== 'win32') expect(fs.statSync(f).mode & 0o777).toBe(0);
    expect(hashesOf(f)).toEqual({ sha256: '3'.repeat(64), asset: '4'.repeat(32) });
    expect(isPlaceholder(link)).toBe(true);
    expect(fs.statSync(link).size).toBe(10);
    expect(hashesOf(link)).toEqual({ sha256: '1'.repeat(64), asset: '2'.repeat(32) });
    registerPlaceholder(f, { size: 5, sha256: '5'.repeat(64), asset: '6'.repeat(32) });
    expect(hashesOf(f)).toEqual({ sha256: '5'.repeat(64), asset: '6'.repeat(32) });
    expect(hashStats().reads).toBe(0);
  });

  // run 51386388922: 19 файлів, щойно завантажених з хоста, дістали номери inode звільнених заглушок і вважалися заглушками.
  // Тут заглушку видалено без відома сховища (як rmSync теки), а новий справжній файл бачить її номер inode — він не
  // заглушка ні для isPlaceholder, ні для hashesOf, ні для мапи wrangler; інша, жива заглушка й посилання на неї — так.
  // Обидві гілки ознаки (поза Windows — права 000, на Windows — час створення).
  for (const platform of ['win32', 'linux'] as const) {
    it(`номер inode заглушки в справжнього файлу — не заглушка; заглушка й посилання на неї — так (${platform})`, async () => {
      const was = Object.getOwnPropertyDescriptor(process, 'platform')!;
      Object.defineProperty(process, 'platform', { value: platform });
      try {
        const ph = path.join(tmp, 'live', 'a.js');
        registerPlaceholder(ph, { size: 3, sha256: 'a'.repeat(64), asset: 'b'.repeat(32) });
        const phSt = fs.statSync(ph, { bigint: true });
        const gone = path.join(tmp, 'live', 'gone.js');
        registerPlaceholder(gone, { size: 3, sha256: 'c'.repeat(64), asset: 'd'.repeat(32) });
        const goneSt = fs.statSync(gone, { bigint: true });
        fs.rmSync(path.join(tmp, 'live', 'gone.js'), { force: true });
        const link = path.join(tmp, 'step2', 'a-link.js');
        fs.mkdirSync(path.dirname(link), { recursive: true });
        fs.linkSync(ph, link);
        const real = put('step2/b.js', 'abc');
        const realIno = fs.statSync(real, { bigint: true }).ino;
        statHook.fn = (_file, st) => {
          const big = typeof st.ino === 'bigint';
          // справжній файл — з номером заглушки; заглушка поза Windows має права 000 (тут їх показує підміна)
          if (BigInt(st.ino) === realIno) return withFields(st, { dev: big ? goneSt.dev : Number(goneSt.dev), ino: big ? goneSt.ino : Number(goneSt.ino) });
          if (platform === 'linux' && BigInt(st.ino) === phSt.ino) return withFields(st, { mode: big ? 0o100000n : 0o100000 });
          return st;
        };
        expect(isPlaceholder(real)).toBe(false);
        expect(hashesOf(real)).toEqual({ sha256: createHash('sha256').update('abc').digest('hex'), asset: assetHash(Buffer.from('abc'), real) });
        expect(isPlaceholder(ph)).toBe(true);
        expect(isPlaceholder(link)).toBe(true);
        expect(hashesOf(link)).toEqual({ sha256: 'a'.repeat(64), asset: 'b'.repeat(32) });
        const env = await wranglerEnv(path.join(tmp, 'step2'), path.join(tmp, 'map.json'), {});
        const map = JSON.parse(fs.readFileSync(env.T2F_ASSET_HASHES!, 'utf8'));
        expect(map[path.resolve(real)].p).toBeUndefined();
        expect(map[path.resolve(real)].h).toBe(assetHash(Buffer.from('abc'), real));
        expect(map[path.resolve(link)]).toMatchObject({ h: 'b'.repeat(32), p: 1 });
      } finally {
        statHook.fn = null;
        Object.defineProperty(process, 'platform', was);
      }
    });
  }

  it('перевірка завантаження стоїть у wrangler до черги завантаження; заглушку — зупинка, справжній файл — так', () => {
    const src = fs.readFileSync(WRANGLER_CLI, 'utf8');
    const patched = hook.patchUpload(hook.patchSource(src)!)!;
    expect(patched).not.toBeNull();
    const at = patched.indexOf('globalThis.__t2fUploadCheck(assetDirectory');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(patched.indexOf('const uploadBuckets = useSingleAssetUpload', at));
    const dir = path.join(tmp, 'a');
    expect(patched.indexOf('globalThis.__t2fUploadCheck.done(); const uploadBuckets')).toBeGreaterThan(at);
    const asked = path.join(tmp, 'asked.json');
    const check = hook.makeUploadCheck({ [path.resolve(dir, 'index.html')]: { h: 'h', s: 1, m: 1, p: 1 }, [path.resolve(dir, 'x.js')]: { h: 'h', s: 1, m: 1 } }, asked);
    check(dir, '/x.js');
    expect(() => check.done()).not.toThrow();
    expect(fs.existsSync(asked)).toBe(false);
    check(dir, '/index.html');
    expect(() => check.done()).toThrow(/known only by their hash .* Nothing was uploaded/);
    // Перелік запитаного - для `deploy-site.mjs`: він бере байти з хоста й повторює.
    expect(JSON.parse(fs.readFileSync(asked, 'utf8'))).toEqual(['index.html']);
  });

  /** «wrangler» з тими самими місцями, що справжній: хешує файли, потім просить завантажити запитане Cloudflare. */
  const fakeWrangler = (body: 'full' | 'no-anchors') => {
    const cli = path.join(tmp, 'fake', 'wrangler-dist', 'cli.js');
    fs.mkdirSync(path.dirname(cli), { recursive: true });
    // blake3 тієї самої копії, що в справжньому wrangler (хук перевіряє перші готові хеші обчисленням)
    const blakeDir = path.join(tmp, 'fake', 'node_modules', 'blake3-wasm');
    fs.mkdirSync(blakeDir, { recursive: true });
    fs.writeFileSync(path.join(blakeDir, 'index.js'), `module.exports = require(${JSON.stringify(createRequire(WRANGLER_CLI).resolve('blake3-wasm'))});`);
    const hashFile =
      body === 'full'
        ? `function hashFile(filepath) {\n      const contents = fs14.readFileSync(filepath);\n      const base64Contents = contents.toString("base64");\n      return "computed-" + base64Contents.length;\n}`
        : 'function hashFile(filepath) { return "computed-" + fs14.readFileSync(filepath).length; }';
    fs.writeFileSync(
      cli,
      `const fs14 = require("fs"); const path = require("path");
${hashFile}
const assetDirectory = process.argv[2];
const requested = JSON.parse(process.argv[3]);
let assetLogCount = 0; const logAssetUpload = (m, c) => c + 1;
console.log("HASHES " + requested.map((r) => hashFile(path.join(assetDirectory, r))).join(","));
const buckets = requested.map((r) => { const manifestEntry = ["/" + r]; assetLogCount = logAssetUpload(\`+ \${manifestEntry[0]}\`, assetLogCount); return manifestEntry; });
const useSingleAssetUpload = false;
const uploadBuckets = useSingleAssetUpload ? buckets : [buckets];
for (const b of buckets) console.log("UPLOADED " + b[0]);
`,
    );
    return cli;
  };
  const runFake = async (cli: string, requested: string[]) => {
    const dir = path.join(tmp, 'step1');
    registerPlaceholder(path.join(dir, 'index.html'), { size: 10, sha256: 's'.repeat(64), asset: 'PREPARED' });
    put('step1/new.js', 'new');
    const env = await wranglerEnv(dir, path.join(tmp, 'map.json'), { ...process.env, NODE_OPTIONS: '' });
    const childEnv = { ...env, NODE_OPTIONS: `--require ${JSON.stringify(HOOK)}` } as unknown as NodeJS.ProcessEnv;
    return spawnSync(process.execPath, [cli, dir, JSON.stringify(requested)], { env: childEnv, encoding: 'utf8' });
  };

  it('доказ: Cloudflare просить заглушку — wrangler зупиняється до першого завантаження; просить лише нове — завантажує', async () => {
    const cli = fakeWrangler('full');
    const bad = await runFake(cli, ['index.html', 'new.js']);
    expect(bad.status).not.toBe(0);
    expect(bad.stdout).toMatch(/^HASHES PREPARED,/m);
    expect(bad.stdout).not.toMatch(/UPLOADED/);
    expect(bad.stderr).toMatch(/Cloudflare asks to upload 1 file\(s\).*e\.g\. \/index\.html.*Nothing was uploaded/);
    resetStoreForTests();
    const good = await runFake(cli, ['new.js']);
    expect(good.status).toBe(0);
    expect(good.stdout).toMatch(/UPLOADED \/new\.js/);
    expect(good.stdout).toMatch(/1 prepared hashes used \(1 verified by reading\)/);
  });

  it('доказ: wrangler без відомих місць вставки і є заглушки — зупинка ще до хешування', async () => {
    const r = await runFake(fakeWrangler('no-anchors'), ['new.js']);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/HASHES|UPLOADED/);
    expect(r.stderr).toMatch(/placeholders cannot be deployed safely/);
  });
});
