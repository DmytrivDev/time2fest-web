// Двокрокове викладання (deploy-steps.mjs): склад наборів кроку 1 і 2, колізії, ліміти, посвідчення збірки окремо від
// перенесених файлів, очікування 200.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ASSET_LIMITS,
  bareImports,
  carriedFileBody,
  isToolingPath,
  checkLimits,
  composeStep1,
  composeStep2,
  materialize,
  pickSample,
  planWorkerCode,
  prepareWorkerArchive,
  readRecord,
  recordLive,
  relinkIdentical,
  staticRefs,
  verifyAgainstLive,
  verifyComposite,
  waitFor200,
  type LiveRecord,
} from '../../../scripts/site/deploy-steps.mjs';
import { CARRIED_FILE, packageHash, writePackageId, type PackageId } from '../../../scripts/site/package-id.mjs';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const id = (c: string): PackageId => ({ commit: c.repeat(40), dirty: false, builtAt: '', files: 0, sha256: c.repeat(64) });
const live = (files: Record<string, string>, carried: LiveRecord['carried'] = []): LiveRecord => ({
  version: 1,
  env: 'rehearsal',
  worker: 'edge',
  step: 2,
  deployedAt: '',
  packageId: id('a'),
  files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)])),
  carried,
  workerCommit: 'a'.repeat(40),
});
const next = (files: Record<string, string>) => ({ id: id('b'), files: new Map(Object.entries(files).map(([k, v]) => [k, sha(v)])) });

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-steps-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function writeTree(dir: string, files: Record<string, string>) {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
}

describe('composeStep1', () => {
  it('додає лише нові файли /_next/static нової збірки; HTML і решта лишаються живими', () => {
    const l = live({ 'index.html': 'old', '_next/static/chunks/a.js': 'A', '_next/static/media/f.woff2': 'F' });
    const n = next({ 'index.html': 'new', 'data.json': 'x', '_next/static/chunks/b.js': 'B', 'uk/_next/static/chunks/c.css': 'C', '_next/static/media/f.woff2': 'F' });
    const r = composeStep1(l, n);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.add.map((c) => c.path)).toEqual(['_next/static/chunks/b.js', 'uk/_next/static/chunks/c.css']);
    expect(r.add.every((c) => c.fromPackageId === 'b'.repeat(64))).toBe(true);
  });

  it('той самий шлях з іншим вмістом — помилка; з тим самим — нічого не додається', () => {
    const l = live({ '_next/static/x/_buildManifest.js': 'one' });
    expect(composeStep1(l, next({ '_next/static/x/_buildManifest.js': 'one' }))).toEqual({ ok: true, add: [], carried: [] });
    const bad = composeStep1(l, next({ '_next/static/x/_buildManifest.js': 'two' }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/collision: _next\/static\/x\/_buildManifest\.js/);
  });

  it('колізія і з перенесеним файлом живої версії', () => {
    const l = live({}, [{ path: '_next/static/chunks/z.js', sha256: sha('Z'), fromPackageId: '9'.repeat(64) }]);
    expect(composeStep1(l, next({ '_next/static/chunks/z.js': 'other' })).ok).toBe(false);
  });
});

describe('composeStep2', () => {
  it('переносить рівно власні /_next/static попередньої збірки, яких немає в новій, — не старші', () => {
    const older = { path: '_next/static/chunks/older.js', sha256: sha('O'), fromPackageId: '9'.repeat(64) };
    const l = live({ 'index.html': 'old', '_next/static/chunks/a.js': 'A', '_next/static/chunks/shared.js': 'S', 'uk/_next/static/m/x.css': 'X' }, [older]);
    const r = composeStep2(l, next({ 'index.html': 'new', '_next/static/chunks/b.js': 'B', '_next/static/chunks/shared.js': 'S' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.carried).toEqual([
      { path: '_next/static/chunks/a.js', sha256: sha('A'), fromPackageId: 'a'.repeat(64) },
      { path: 'uk/_next/static/m/x.css', sha256: sha('X'), fromPackageId: 'a'.repeat(64) },
    ]);
  });

  it('той самий шлях з іншим вмістом — помилка', () => {
    const r = composeStep2(live({ '_next/static/chunks/a.js': 'A' }), next({ '_next/static/chunks/a.js': 'A2' }));
    expect(r.ok).toBe(false);
  });
});

describe('checkLimits', () => {
  it('файлів більше за ліміт версії чи файл понад 25 MiB — помилка з числами', () => {
    expect(ASSET_LIMITS).toEqual({ files: 100_000, fileBytes: 25 * 2 ** 20 });
    expect(checkLimits([{ path: 'a', size: 1 }])).toEqual([]);
    const many = Array.from({ length: 4 }, (_, i) => ({ path: `f${i}`, size: 1 }));
    expect(checkLimits(many, { files: 3, fileBytes: 10 })[0]).toMatch(/4 files in one Worker version, the limit is 3/);
    expect(checkLimits([{ path: 'big.mp4', size: 11 }], { files: 3, fileBytes: 10 })[0]).toMatch(/big\.mp4: 11 bytes/);
  });
});

describe('посвідчення збірки й перенесені файли', () => {
  it('у теці кроку package-id лишається власним, перенесені перевіряються за своїм списком', () => {
    const root = tmp();
    const pkg = path.join(root, 'pkg');
    writeTree(pkg, { 'index.html': 'new', '_next/static/chunks/b.js': 'B' });
    const pid = writePackageId(pkg, { commit: 'b'.repeat(40) });
    const prev = path.join(root, 'prev');
    writeTree(prev, { '_next/static/chunks/a.js': 'A' });
    const carried = [{ path: '_next/static/chunks/a.js', sha256: sha('A'), fromPackageId: 'a'.repeat(64) }];
    const step = path.join(root, 'step2');
    const m = materialize(
      step,
      [
        ['index.html', path.join(pkg, 'index.html')],
        ['_next/static/chunks/b.js', path.join(pkg, '_next/static/chunks/b.js')],
        ['package-id.json', path.join(pkg, 'package-id.json')],
        ['_next/static/chunks/a.js', path.join(prev, '_next/static/chunks/a.js')],
      ],
      { [CARRIED_FILE]: carriedFileBody(pid.sha256, carried) },
    );
    expect(m.linked + m.copied).toBe(4);
    // Хеш теки без перенесених = хеш самої збірки; службові файли в хеш не входять.
    expect(packageHash(step, { skip: new Set(carried.map((c) => c.path)) }).hash).toBe(pid.sha256);
    expect(verifyComposite(step, { packageId: pid, carried }).ok).toBe(true);
    // Без списку перенесених тека — не ця збірка.
    expect(verifyComposite(step, { packageId: pid, carried: [] }).ok).toBe(false);
    // Перенесений файл змінено — відмова.
    fs.rmSync(path.join(step, '_next/static/chunks/a.js'));
    fs.writeFileSync(path.join(step, '_next/static/chunks/a.js'), 'tampered');
    const bad = verifyComposite(step, { packageId: pid, carried });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toMatch(/carried file changed/);
  });

  it('recordLive пише живу теку й запис; relinkIdentical ділить однакові файли з новим пакетом', () => {
    const root = tmp();
    const pkg = path.join(root, 'pkg');
    writeTree(pkg, { 'index.html': 'old', '_next/static/chunks/a.js': 'A' });
    const pid = writePackageId(pkg, { commit: 'a'.repeat(40) });
    const files = new Map<string, string>();
    packageHash(pkg, { fileHashes: files });
    const state = path.join(root, 'out-deploy');
    recordLive(state, { env: 'rehearsal', worker: 'edge', workerCommit: 'a'.repeat(40), step: 0, dir: pkg, packageId: pid, files });
    const rec = readRecord(state, 'rehearsal');
    expect(rec?.packageId.sha256).toBe(pid.sha256);
    expect(rec?.files).toEqual(Object.fromEntries(files));
    const liveDir = path.join(state, 'rehearsal', 'live');
    expect(verifyComposite(liveDir, { packageId: pid, carried: [] }).ok).toBe(true);
    // новий пакет: той самий a.js окремою копією
    const pkg2 = path.join(root, 'pkg2');
    writeTree(pkg2, { 'index.html': 'new', '_next/static/chunks/a.js': 'A' });
    const files2 = new Map<string, string>();
    packageHash(pkg2, { fileHashes: files2 });
    const r = relinkIdentical(liveDir, files, pkg2, files2);
    expect(r.relinked).toBe(1);
    const ino = (p: string) => fs.statSync(p, { bigint: true }).ino;
    expect(ino(path.join(liveDir, '_next/static/chunks/a.js'))).toBe(ino(path.join(pkg2, '_next/static/chunks/a.js')));
    expect(verifyComposite(liveDir, { packageId: pid, carried: [] }).ok).toBe(true);
  });
});

describe('мережа', () => {
  it('staticRefs: script/link з HTML і url() з CSS, без query й повторів', () => {
    const html =
      '<link rel="stylesheet" href="/_next/static/chunks/a.css"/><script src="/uk/_next/static/chunks/b.js?dpl=1" async></script>' +
      '<link rel="preload" href="https://x.com/_next/static/media/f.woff2"/><script src="/_next/static/chunks/b2.js"></script><a href="/about/">x</a>';
    expect(staticRefs(html)).toEqual(['/_next/static/chunks/a.css', '/uk/_next/static/chunks/b.js', '/_next/static/media/f.woff2', '/_next/static/chunks/b2.js']);
    expect(staticRefs('@font-face{src:url(/_next/static/media/g.woff2) format("woff2")} .x{background:url("/_next/static/media/i.png")}')).toEqual([
      '/_next/static/media/g.woff2',
      '/_next/static/media/i.png',
    ]);
  });

  it('pickSample: усі .css + рівномірна вибірка решти', () => {
    const paths = ['/a.css', ...Array.from({ length: 100 }, (_, i) => `/c${String(i).padStart(3, '0')}.js`), '/b.css'];
    const s = pickSample(paths, 12);
    expect(s).toHaveLength(12);
    expect(s.slice(0, 2)).toEqual(['/a.css', '/b.css']);
    expect(new Set(s).size).toBe(12);
    expect(pickSample(['/x.js'], 12)).toEqual(['/x.js']);
  });

  const clock = () => {
    let t = 0;
    return { now: () => t, sleep: async (ms: number) => void (t += ms) };
  };

  it('waitFor200: успіх лише після кількох обходів поспіль з усіма 200', async () => {
    let round = 0;
    const seen: string[] = [];
    const fetch = (async (url: string) => {
      seen.push(url);
      // перший обхід: один 404 (вузол ще старий), далі — 200
      return new Response('x', { status: url.endsWith('/b.js') && round++ === 0 ? 404 : 200 });
    }) as unknown as typeof globalThis.fetch;
    const c = clock();
    const r = await waitFor200({ fetch, origin: 'https://h', paths: ['/a.js', '/b.js'], rounds: 3, intervalMs: 5000, timeoutMs: 60_000, ...c });
    expect(r.ok).toBe(true);
    expect(r.rounds).toBe(3);
    expect(seen).toHaveLength(8); // 1 невдалий + 3 вдалі обходи по 2 адреси
    expect(seen[0]).toBe('https://h/a.js');
  });

  it('waitFor200: тайм-аут — помилка зі списком адрес не-200', async () => {
    const fetch = (async (url: string) => new Response('x', { status: url.endsWith('/b.js') ? 404 : 200 })) as unknown as typeof globalThis.fetch;
    const c = clock();
    const r = await waitFor200({ fetch, origin: 'https://h', paths: ['/a.js', '/b.js'], rounds: 3, intervalMs: 5000, timeoutMs: 30_000, ...c });
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['/b.js → 404']);
    expect(r.elapsedMs).toBeLessThanOrEqual(30_000);
  });

  it('verifyAgainstLive: шматки сторінок хоста мають бути в теці з тими самими байтами', async () => {
    const dir = tmp();
    writeTree(dir, { 'index.html': 'x', '_next/static/chunks/a.js': 'A', 'uk/_next/static/chunks/u.css': 'U' });
    const live: Record<string, string> = {
      '/': '<script src="/_next/static/chunks/a.js"></script>',
      '/uk/': '<link rel="stylesheet" href="/uk/_next/static/chunks/u.css">',
      '/_next/static/chunks/a.js': 'A',
      '/uk/_next/static/chunks/u.css': 'U',
    };
    const make = (over: Record<string, string> = {}) =>
      (async (url: string) => {
        const p = new URL(url).pathname;
        const body = { ...live, ...over }[p];
        return body === undefined ? new Response('', { status: 404 }) : new Response(body);
      }) as unknown as typeof globalThis.fetch;
    expect(await verifyAgainstLive({ fetch: make(), origin: 'https://h', dir })).toEqual({ ok: true, checked: 2 });
    const changed = await verifyAgainstLive({ fetch: make({ '/_next/static/chunks/a.js': 'A2' }), origin: 'https://h', dir });
    expect(changed.ok).toBe(false);
    const missing = await verifyAgainstLive({ fetch: make({ '/': '<script src="/_next/static/chunks/zz.js"></script>' }), origin: 'https://h', dir });
    expect(missing.ok).toBe(false);
  });
});

describe('код Worker-а кроку 1', () => {
  const git = (diff: string, exists = true) => async (args: string[]) => {
    if (args[0] === 'cat-file') return { code: exists ? 0 : 1, stdout: '' };
    if (args[0] === 'diff') return { code: 0, stdout: diff };
    return { code: 1, stdout: '' };
  };
  const head = 'b'.repeat(40);

  it('planWorkerCode: той самий коміт чи той самий код — робоча копія; різниця — архів живого коміту; невідомий — помилка', async () => {
    expect(await planWorkerCode({ git: git(''), kind: 'edge', liveCommit: head, head })).toEqual({ source: 'checkout', commit: head });
    expect(await planWorkerCode({ git: git(''), kind: 'edge', liveCommit: 'c'.repeat(40), head })).toEqual({ source: 'checkout', commit: 'c'.repeat(40) });
    expect(await planWorkerCode({ git: git('workers/edge/src/a.ts\nlib/x.ts\n'), kind: 'prelaunch', liveCommit: 'c'.repeat(40), head })).toEqual({
      source: 'archive',
      commit: 'c'.repeat(40),
      changed: ['workers/edge/src/a.ts', 'lib/x.ts'],
    });
    expect((await planWorkerCode({ git: git(''), kind: 'prelaunch', liveCommit: 'unknown', head })).source).toBe('error');
    expect((await planWorkerCode({ git: git('', false), kind: 'edge', liveCommit: 'c'.repeat(40), head })).source).toBe('error');
  });

  it('bareImports: лише голі пакети з інструкцій import/export, не з рядків коду', () => {
    const src = "const t = copy('from ');\nimport { z } from 'zod';\nimport x from './x';\nimport y from '../../lib/y';\nimport { a } from '@scope/pkg/sub';\nimport 'node:fs';\nconst m = await import('cloudflare:workers');\nimport t from 'zod/v4';";
    expect(bareImports(src)).toEqual(['@scope/pkg', 'zod']);
  });

  it('prepareWorkerArchive: код коміту в окрему теку без посилань; голі залежності скопійовано', async () => {
    const root = path.resolve(__dirname, '../../..');
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const stateDir = tmp();
    const run = async (cmd: string, args: string[], opts: { cwd: string }) => {
      try {
        return { code: 0, stdout: execFileSync(cmd, args, { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }) };
      } catch {
        return { code: 1, stdout: '' };
      }
    };
    const r = await prepareWorkerArchive({ run, env: process.env, root, stateDir, kind: 'edge', commit });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(fs.existsSync(path.join(r.codeRoot, 'workers/edge/wrangler.json'))).toBe(true);
    expect(fs.existsSync(path.join(r.codeRoot, 'workers/prelaunch'))).toBe(false);
    // кожен відносний імпорт коду краю є в архіві (2026-12-30: без `workers/stats` викладка не зібралась)
    const src = path.join(r.codeRoot, 'workers/edge/src');
    const lost = fs.readdirSync(src).filter((f) => f.endsWith('.ts')).flatMap((f) =>
      [...fs.readFileSync(path.join(src, f), 'utf8').matchAll(/^\s*(?:import|export)\b[^'";]*?\bfrom\s*'(\.[^']+)'/gm)]
        .map((m) => path.resolve(src, m[1]!))
        .filter((p) => !['', '.ts', '.tsx', '.json', '/index.ts'].some((e) => fs.existsSync(p + e))),
    );
    expect(lost).toEqual([]);
    // залежності — копії (жодного посилання в теці коду)
    for (const d of r.deps) expect(fs.existsSync(path.join(r.codeRoot, 'node_modules', d, 'package.json'))).toBe(true);
    const links = fs.readdirSync(r.codeRoot, { recursive: true }).map(String).filter((f) => fs.lstatSync(path.join(r.codeRoot, f)).isSymbolicLink());
    expect(links).toEqual([]);
    expect(fs.existsSync(`${r.codeRoot}.tar`)).toBe(false);
  }, 60_000);
});

describe('isToolingPath', () => {
  it('інструменти викладання — так; сайт, Worker, сервер, залежності — ні', () => {
    for (const f of ['scripts/site/deploy-site.mjs', 'tests/unit/site/x.ts', '.github/workflows/deploy-site.yml', 'docs/a.md', 'infra/cloudflare/site-state.md']) expect(isToolingPath(f)).toBe(true);
    for (const f of ['workers/edge/src/handler.ts', 'workers/edge/wrangler.json', 'lib/site/chunkReload.ts', 'app/page.tsx', 'server/src/x.ts', 'package.json', 'pnpm-lock.yaml', 'scripts/prelaunch/build.mjs', 'packages/contracts/src/site.ts'])
      expect(isToolingPath(f)).toBe(false);
  });
});
