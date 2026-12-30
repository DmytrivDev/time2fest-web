// `pnpm deploy:site`: порядок кроків із підставними командами. Невдача на дзеркалі (викладання чи перевірка) — production
// не чіпається; production — лише після перевірки дзеркала й запобіжника; KV не чіпається ніколи. Кожен хост — двома
// версіями (крок 1: жива збірка + нові /_next/static, очікування 200; крок 2: нова збірка + /_next/static попередньої).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deploySite, parseArgs, PRODUCTION_ORIGIN, REHEARSAL_ORIGIN } from '../../../scripts/site/deploy-site.mjs';
import { readRecord, recordLive } from '../../../scripts/site/deploy-steps.mjs';
import { packageHash, writePackageId } from '../../../scripts/site/package-id.mjs';
import { assetHash, filesOf, isPlaceholder } from '../../../scripts/site/hash-store.mjs';

// stat крізь підміну: повторний номер inode (ext4 одразу віддає звільнений номер новому файлу) — відтворюється і на Windows.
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

const HEAD = 'a'.repeat(40);
const OLD_COMMIT = 'c'.repeat(40);
const ENV = { CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_ZONE_ID: 'zone' } as unknown as NodeJS.ProcessEnv;
const roots: string[] = [];
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const NEW_FILES = {
  'index.html': '<html><head><script src="/_next/static/chunks/new.js"></script></head></html>',
  '__fest/index.html': '<html><head></head>fest</html>',
  'sitemap.xml': '<urlset><url><loc>https://time2fest.com/country/japan/</loc></url></urlset>',
  '_next/static/chunks/new.js': 'NEW',
  '_next/static/chunks/shared.js': 'SHARED',
};
const OLD_FILES = {
  'index.html': '<html><head><script src="/_next/static/chunks/old.js"></script></head>old</html>',
  '__fest/index.html': '<html><head></head>old fest</html>',
  '_next/static/chunks/old.js': 'OLD',
  '_next/static/chunks/shared.js': 'SHARED',
};

function writeTree(dir: string, files: Record<string, string>) {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
}

/** Корінь із пакетом `pkg` (нова збірка) і, якщо `seed`, записами живої збірки обох хостів у `out-deploy`. */
function makeRoot(commit = HEAD, o: { seed?: boolean; files?: Record<string, string>; old?: Record<string, string> } = {}): { root: string; hash: string; oldHash: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-deploy-'));
  roots.push(root);
  const pkg = path.join(root, 'pkg');
  writeTree(pkg, o.files ?? NEW_FILES);
  const hash = writePackageId(pkg, { commit }).sha256;
  const prev = path.join(root, 'prev');
  writeTree(prev, o.old ?? OLD_FILES);
  const oldId = writePackageId(prev, { commit: OLD_COMMIT });
  if (o.seed !== false) {
    const files = new Map<string, string>();
    packageHash(prev, { fileHashes: files });
    for (const env of ['rehearsal', 'production']) {
      recordLive(path.join(root, 'out-deploy'), { env, worker: 'edge', workerCommit: OLD_COMMIT, step: 2, dir: prev, packageId: oldId, files });
    }
  }
  lastOldHash = oldId.sha256;
  return { root, hash, oldHash: oldId.sha256 };
}
/** Що віддає хост у /package-id.json до викладання: жива збірка останнього makeRoot. */
let lastOldHash = '';
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

interface Opts {
  onMaster?: boolean;
  dirty?: boolean;
  rehearsalDeploy?: number | (() => number);
  productionDeploy?: number;
  servedHash?: (origin: string) => string;
  holders?: { ok: true; taken: string[] } | { ok: false; message: string };
  /** Що `git diff --name-only <живий коміт> HEAD -- <код Worker-а>` повертає (порожньо — код той самий). */
  workerDiff?: string;
  /** Що хост віддає в /package-id.json до викладання (типово — жива збірка останнього makeRoot). */
  liveHash?: string;
  /** `git merge-base --is-ancestor <коміт пакета> HEAD`. */
  ancestor?: boolean;
  /** `git diff --name-only <коміт пакета> HEAD`. */
  toolingDiff?: string;
  /** Код `wrangler deploy --dry-run`. */
  dryRunCode?: number;
  /** Відповідь на адресу (перекриває типові). */
  serve?: (origin: string, pathname: string, events: string[]) => Response | undefined;
}

function harness(hash: string, o: Opts = {}) {
  const events: string[] = [];
  /** Скільки заглушок у теці кожного виклику wrangler. */
  const placeholders: string[] = [];
  /** Хости, куди вже викладено нову збірку (крок 2 чи одним кроком). */
  const deployedTo = new Set<string>();
  let t = 0;
  const run = async (cmd: string, args: string[], opts?: { cwd: string; env?: Record<string, string | undefined> }) => {
    if (cmd === 'git') {
      events.push(`git ${args[0]}`);
      if (args[0] === 'rev-parse') return { code: 0, stdout: `${HEAD}\n` };
      if (args[0] === 'diff') return { code: 0, stdout: args.includes('--') ? (o.workerDiff ?? '') : (o.toolingDiff ?? '') };
      if (args[0] === 'archive') {
        events.push(`archive ${args[args.indexOf('--') - 1]}`);
        return { code: 0, stdout: '' };
      }
      if (args[0] === 'status') return { code: 0, stdout: o.dirty ? ' M x.ts\n' : '' };
      if (args[0] === 'merge-base') return { code: (args[3] === 'origin/master' ? o.onMaster : o.ancestor) === false ? 1 : 0, stdout: '' };
      return { code: 0, stdout: '' };
    }
    if (args.some((a) => a.endsWith('wrangler.js'))) {
      const target = args.includes('--env') ? args[args.indexOf('--env') + 1] : 'prelaunch';
      const assets = path.basename(args[args.indexOf('--assets') + 1] ?? '');
      const dry = args.includes('--dry-run');
      // `wrangler deploy --dry-run` (сухий прогін deploy-site): нічого не викладає і не бачить ключа Cloudflare
      if (dry && (opts?.env?.CLOUDFLARE_API_TOKEN || opts?.env?.CLOUDFLARE_ACCOUNT_ID)) throw new Error('wrangler --dry-run with a Cloudflare key');
      if (!dry && (assets === 'step2' || !assets.startsWith('step'))) deployedTo.add(target ?? '');
      events.push(`${dry ? 'dry-run' : 'deploy'} ${target} ${assets}${opts?.cwd.includes('worker-code') ? ' @archive' : ''}${args.includes('kv') ? ' KV!' : ''}`);
      // файли, які wrangler читає сам, — справжні байти (у справжньому wrangler заглушка — EACCES)
      const readsDir = args[args.indexOf('--assets') + 1] ?? '';
      for (const n of ['_redirects', '_headers', '.assetsignore']) {
        const f = path.join(readsDir, n);
        if (fs.existsSync(f) && isPlaceholder(f)) throw new Error(`wrangler would read the placeholder ${f}`);
      }
      // wrangler отримує готові хеші кожного файлу теки (і хук), а не рахує їх сам
      const assetsDir = args[args.indexOf('--assets') + 1] ?? '';
      const mapFile = opts?.env?.T2F_ASSET_HASHES;
      if (!mapFile || !String(opts?.env?.NODE_OPTIONS).includes('wrangler-hash-hook.cjs')) throw new Error('wrangler without prepared hashes');
      const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
      // скільки заглушок у теці, яку бачить wrangler (крок 2 — завжди 0)
      placeholders.push(`${assets} ${filesOf(assetsDir).filter((f) => isPlaceholder(f)).length}`);
      for (const f of filesOf(assetsDir)) {
        const e = map[path.resolve(f)];
        // заглушки живої збірки (запис): хеш з запису, байтів немає — їх і не читаємо
        if (!e || (!e.p && e.h !== assetHash(fs.readFileSync(f), f))) throw new Error(`no prepared hash for ${f}`);
      }
      if (dry) return { code: o.dryRunCode ?? 0, stdout: '' };
      const code = target === 'rehearsal' ? (typeof o.rehearsalDeploy === 'function' ? o.rehearsalDeploy() : (o.rehearsalDeploy ?? 0)) : (o.productionDeploy ?? 0);
      return { code, stdout: '' };
    }
    if (/tar(\.exe)?$/.test(cmd)) {
      // «розпакування» коду Worker-а: мінімальний вхід обох видів
      const dir = args[args.indexOf('-C') + 1]!;
      for (const kind of ['edge', 'prelaunch']) writeTree(path.join(dir, 'workers', kind), { 'wrangler.json': '{"main":"src/index.ts"}', 'src/index.ts': 'export default {};' });
      return { code: 0, stdout: '' };
    }
    events.push(`node ${args.join(' ')}`);
    return { code: 0, stdout: '' };
  };
  const fetch = (async (url: string) => {
    const u = new URL(url);
    const origin = u.origin;
    events.push(`GET ${origin === REHEARSAL_ORIGIN ? 'rehearsal' : 'production'}${u.pathname}`);
    const over = o.serve?.(origin, u.pathname, events);
    if (over) return over;
    const cls = origin === REHEARSAL_ORIGIN ? 'rehearsal' : 'production';
    if (u.pathname === '/package-id.json') {
      const after = deployedTo.has(cls);
      return Response.json({ commit: HEAD, sha256: after ? (o.servedHash ? o.servedHash(origin) : hash) : (o.liveHash ?? lastOldHash) });
    }
    if (u.pathname === '/api/state') return Response.json({ state: 'prefest' });
    if (u.pathname.includes('/_next/static/')) return new Response('js');
    return new Response(`<html><head><script>window.__T2F_HOST__={"class":"${cls}","realtimeUrl":null,"indexable":false}</script></head></html>`, {
      headers: { 'content-type': 'text/html' },
    });
  }) as unknown as typeof globalThis.fetch;
  const checkDomainHolders = async (args: { worker: string; hosts: string[] }) => {
    events.push(`holders ${args.worker} ${args.hosts.join(',')}`);
    return o.holders ?? { ok: true as const, taken: [] };
  };
  const logs: string[] = [];
  return {
    events,
    placeholders,
    logs,
    deps: {
      run,
      fetch,
      env: ENV,
      log: (s: string) => logs.push(s),
      err: (s: string) => logs.push(s),
      sleep: async (ms: number) => void (t += ms),
      now: () => t,
      checkDomainHolders,
      attempts: 2,
    },
  };
}

/** Той самий stat з іншими полями. */
const withFields = <T extends object>(st: T, over: Record<string, unknown>): T => Object.assign(Object.create(Object.getPrototypeOf(st)), st, over);

const deploys = (events: string[]) => events.filter((e) => e.startsWith('deploy') || e.startsWith('holders'));
const noStatic = (events: string[]) => events.filter((e) => !e.startsWith('git') && !e.includes('/_next/static/'));

describe('deploy:site', () => {
  it('успіх: дзеркало (крок 1 → очікування → крок 2 → перевірка) → запобіжник → production (те саме)', async () => {
    const { root, hash, oldHash } = makeRoot();
    const h = harness(hash);
    const code = await deploySite(['--package', 'pkg'], { ...h.deps, root, moratorium: path.join(root, 'none') });
    expect(code).toBe(0);
    expect(noStatic(h.events)).toEqual([
      'GET rehearsal/package-id.json',
      'GET production/package-id.json',
      'deploy rehearsal step1',
      'deploy rehearsal step2',
      'GET rehearsal/',
      'GET rehearsal/uk/',
      'GET rehearsal/country/japan/',
      'GET rehearsal/pass/',
      'GET rehearsal/api/state',
      'GET rehearsal/package-id.json',
      'holders t2f-prelaunch time2fest.com',
      'deploy production step1',
      'deploy production step2',
      'GET production/',
      'GET production/package-id.json',
    ]);
    // між кроками — очікування нового шматка; після кроку 2 — старий шматок ще віддається
    const i1 = h.events.indexOf('deploy rehearsal step1');
    const i2 = h.events.indexOf('deploy rehearsal step2');
    expect(h.events.slice(i1, i2).filter((e) => e === 'GET rehearsal/_next/static/chunks/new.js')).toHaveLength(3);
    expect(h.events.slice(i2)).toContain('GET rehearsal/_next/static/chunks/old.js');
    expect(h.events.some((e) => e.includes('KV'))).toBe(false);
    const summary = h.logs.join('\n');
    expect(summary).toContain(`commit ${HEAD}`);
    expect(summary).toContain(`${REHEARSAL_ORIGIN}: sha256 ${hash}`);
    expect(summary).toContain(`${PRODUCTION_ORIGIN}: sha256 ${hash}`);
    // запис хоста: власна збірка — нова, перенесені — лише власні /_next/static попередньої
    for (const env of ['rehearsal', 'production']) {
      const rec = readRecord(path.join(root, 'out-deploy'), env);
      expect(rec?.step).toBe(2);
      expect(rec?.packageId.sha256).toBe(hash);
      expect(rec?.carried).toEqual([{ path: '_next/static/chunks/old.js', sha256: sha('OLD'), fromPackageId: oldHash }]);
      const liveDir = path.join(root, 'out-deploy', env, 'live');
      expect(fs.readFileSync(path.join(liveDir, '_next/static/chunks/old.js'), 'utf8')).toBe('OLD');
      expect(JSON.parse(fs.readFileSync(path.join(liveDir, 'package-id.json'), 'utf8')).sha256).toBe(hash);
      expect(JSON.parse(fs.readFileSync(path.join(liveDir, 'package-carried.json'), 'utf8')).carried).toHaveLength(1);
    }
  });

  it('нові шматки не відповідають 200 до тайм-ауту — крок 2 не робиться, production не чіпається', async () => {
    const { root, hash, oldHash } = makeRoot();
    const h = harness(hash, { serve: (o, p) => (o === REHEARSAL_ORIGIN && p === '/_next/static/chunks/new.js' ? new Response('', { status: 404 }) : undefined) });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(1);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1']);
    expect(h.logs.join('\n')).toMatch(/step 2 NOT done/);
    // хост віддає живу збірку + нові файли: запис це знає (крок 1), власна збірка — ще стара
    const rec = readRecord(path.join(root, 'out-deploy'), 'rehearsal');
    expect(rec?.step).toBe(1);
    expect(rec?.packageId.sha256).toBe(oldHash);
    expect(rec?.carried.map((c) => c.path)).toEqual(['_next/static/chunks/new.js']);
  });

  it('без запису живої збірки — відмова до будь-якого викладання; --single-step — давнє викладання одним кроком', async () => {
    const { root, hash } = makeRoot(HEAD, { seed: false });
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
    expect(h.logs.join('\n')).toMatch(/--previous-rehearsal <dir>.*--single-step/);
    const s = harness(hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--single-step'], { ...s.deps, root })).toBe(0);
    expect(deploys(s.events)).toEqual(['deploy rehearsal pkg']);
    expect(readRecord(path.join(root, 'out-deploy'), 'rehearsal')?.packageId.sha256).toBe(hash);
  });

  it('колізія: той самий шлях /_next/static з іншим вмістом — відмова до будь-якого викладання', async () => {
    const { root, hash } = makeRoot(HEAD, { old: { ...OLD_FILES, '_next/static/chunks/shared.js': 'DIFFERENT' } });
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
    expect(h.logs.join('\n')).toMatch(/collision: _next\/static\/chunks\/shared\.js/);
  });

  it('жива тека змінилася після запису — відмова', async () => {
    const { root, hash } = makeRoot();
    fs.appendFileSync(path.join(root, 'out-deploy', 'rehearsal', 'live', 'index.html'), 'x');
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
  });

  /** time2fest.com до кроку 2 віддає передстартову збірку `out-prelaunch` кореня. */
  const prelaunchRoot = () => {
    const made = makeRoot();
    fs.rmSync(path.join(made.root, 'out-deploy', 'production'), { recursive: true });
    writeTree(path.join(made.root, 'out-prelaunch'), { 'index.html': '<script src="/_next/static/chunks/pre.js"></script>', '_next/static/chunks/pre.js': 'PRE' });
    const serve = (o: string, p: string, events: string[]) => {
      if (o !== PRODUCTION_ORIGIN || events.includes('deploy production step2')) return undefined;
      if (p === '/' || p === '/uk/') return new Response('<script src="/_next/static/chunks/pre.js"></script>');
      if (p === '/_next/static/chunks/pre.js') return new Response('PRE');
      return undefined;
    };
    return { ...made, serve };
  };
  const PRE_COMMIT = 'd'.repeat(40);

  it('перший реліз на time2fest.com: крок 1 — Worker t2f-prelaunch на коді живого коміту (git archive), крок 2 — край на HEAD', async () => {
    const { root, hash, serve } = prelaunchRoot();
    const h = harness(hash, { serve, workerDiff: 'workers/prelaunch/wrangler.json\n' });
    const argv = ['--package', 'pkg', '--previous-production', 'out-prelaunch', '--previous-worker-commit', PRE_COMMIT];
    expect(await deploySite(argv, { ...h.deps, root, moratorium: path.join(root, 'none') })).toBe(0);
    expect(deploys(h.events)).toEqual([
      'deploy rehearsal step1 @archive',
      'deploy rehearsal step2',
      'holders t2f-prelaunch time2fest.com',
      'deploy prelaunch step1 @archive',
      'deploy production step2',
    ]);
    // код кроку 1 кожного хоста — з його живого коміту (тут diff непорожній для обох)
    expect(h.events.filter((e) => e.startsWith('archive'))).toEqual([`archive ${OLD_COMMIT}`, `archive ${PRE_COMMIT}`]);
    const rec = readRecord(path.join(root, 'out-deploy'), 'production');
    expect(rec?.carried).toEqual([{ path: '_next/static/chunks/pre.js', sha256: sha('PRE'), fromPackageId: rec?.carried[0]?.fromPackageId }]);
    expect(rec?.packageId.sha256).toBe(hash);
    expect(rec?.workerCommit).toBe(HEAD);
    expect(rec?.history?.map((x) => [x.step, x.worker, x.workerCommit, x.workerSource])).toEqual([
      [0, 'prelaunch', PRE_COMMIT, 'previous'],
      [1, 'prelaunch', PRE_COMMIT, 'archive'],
      [2, 'edge', HEAD, 'checkout'],
    ]);
  });

  it('передстартова збірка без --previous-worker-commit — відмова: невідомо, який код живий', async () => {
    const { root, hash, serve } = prelaunchRoot();
    const h = harness(hash, { serve });
    expect(await deploySite(['--package', 'pkg', '--previous-production', 'out-prelaunch'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
    expect(h.logs.join('\n')).toMatch(/--previous-worker-commit/);
  });

  it('код Worker-а між живим комітом і HEAD однаковий — крок 1 з робочої копії; інакше — з архіву живого коміту', async () => {
    const same = makeRoot();
    const a = harness(same.hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...a.deps, root: same.root })).toBe(0);
    expect(deploys(a.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
    expect(a.events.some((e) => e.startsWith('archive'))).toBe(false);
    const diff = makeRoot();
    const b = harness(diff.hash, { workerDiff: 'workers/edge/src/handler.ts\n' });
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...b.deps, root: diff.root })).toBe(0);
    expect(deploys(b.events)).toEqual(['deploy rehearsal step1 @archive', 'deploy rehearsal step2']);
    const rec = readRecord(path.join(diff.root, 'out-deploy'), 'rehearsal');
    expect(rec?.history?.slice(-2).map((x) => [x.step, x.workerCommit, x.workerSource])).toEqual([
      [1, OLD_COMMIT, 'archive'],
      [2, HEAD, 'checkout'],
    ]);
  });

  it('у CI: production — відмова; без --previous-rehearsal чи з --single-step — відмова (запису на раннері немає)', async () => {
    const { root, hash } = makeRoot();
    const cases: Array<[string[], RegExp]> = [
      [['--package', 'pkg'], /one host per run: --rehearsal-only or --production-only/],
      [['--package', 'pkg', '--rehearsal-only'], /give the live build with --previous-rehearsal <dir> or --previous-rehearsal-record/],
      [['--package', 'pkg', '--production-only'], /give the live build with --previous-production <dir> or --previous-production-record/],
      [['--package', 'pkg', '--rehearsal-only', '--single-step', '--previous-rehearsal', 'prev'], /No blind deploy, no --single-step/],
    ];
    for (const [argv, msg] of cases) {
      const h = harness(hash);
      expect(await deploySite(argv, { ...h.deps, env: { ...ENV, GITHUB_ACTIONS: 'true' }, root })).toBe(2);
      expect(h.events).toEqual([]);
      expect(h.logs.join('\n')).toMatch(msg);
    }
  });

  it('у CI: пакет з іншого коміту — код Worker-а кожного кроку з коміту його збірки, без --tooling-ahead; запис оновлено', async () => {
    const PKG = 'e'.repeat(40);
    const { root, hash, oldHash } = makeRoot(PKG, { seed: false });
    const serve = (o: string, p: string, events: string[]) => {
      if (o !== REHEARSAL_ORIGIN || events.includes('deploy rehearsal step2 @archive')) return undefined;
      if (p === '/' || p === '/uk/') return new Response('<script src="/_next/static/chunks/old.js"></script>');
      if (p === '/_next/static/chunks/old.js') return new Response(OLD_FILES['_next/static/chunks/old.js']);
      return undefined;
    };
    const h = harness(hash, { serve, toolingDiff: 'server/data/creem.json\n', workerDiff: 'workers/edge/src/handler.ts\n' });
    const ci = { ...h.deps, env: { ...ENV, GITHUB_ACTIONS: 'true' }, root };
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal', 'prev'], ci)).toBe(0);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1 @archive', 'deploy rehearsal step2 @archive']);
    expect(h.events.filter((e) => e.startsWith('archive '))).toEqual([`archive ${PKG}`, `archive ${OLD_COMMIT}`]);
    const rec = readRecord(path.join(root, 'out-deploy'), 'rehearsal');
    expect(rec?.packageId.sha256).toBe(hash);
    expect(rec?.history?.map((x) => [x.step, x.workerCommit, x.workerSource])).toEqual([
      [0, OLD_COMMIT, 'previous'],
      [1, OLD_COMMIT, 'archive'],
      [2, PKG, 'archive'],
    ]);
    expect(oldHash).not.toBe(hash);
  });

  it('ноутбук: хост віддає іншу збірку, ніж у записі (викладено з GitHub) — відмова з підказкою, як синхронізувати', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { liveHash: 'b'.repeat(64) });
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
    expect(h.logs.join('\n')).toMatch(/serves package bbbbbbbbbbbb, the record says .*Re-sync: --previous-rehearsal/);
  });

  it('--dry-run плану production з передстартовою збіркою: лише GET, теки кроків і wrangler --dry-run на кожен крок, жодного файлу після', async () => {
    const { root, hash, serve } = prelaunchRoot();
    const h = harness(hash, { serve, workerDiff: 'workers/prelaunch/wrangler.json\n' });
    const methods: string[] = [];
    const fetch = (async (url: string, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET');
      return h.deps.fetch(url);
    }) as unknown as typeof globalThis.fetch;
    const run = async (cmd: string, args: string[], opts?: { cwd: string; env?: Record<string, string | undefined> }) => {
      if (args.some((x) => x.endsWith('wrangler.js')) && !args.includes('--dry-run')) throw new Error('wrangler deploy in --dry-run');
      if (cmd === 'git' && !['rev-parse', 'status', 'merge-base', 'cat-file', 'diff', 'archive', 'ls-tree'].includes(args[0]!)) throw new Error(`git ${args[0]} in --dry-run`);
      if (cmd !== 'git' && !/tar(\.exe)?$/.test(cmd) && !args.some((x) => x.endsWith('wrangler.js'))) throw new Error(`${cmd} in --dry-run`);
      return h.deps.run(cmd, args, opts);
    };
    const listing = (d: string) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).map(String).sort() : []);
    const before = listing(root);
    const argv = ['--dry-run', '--package', 'pkg', '--previous-production', 'out-prelaunch', '--previous-worker-commit', PRE_COMMIT];
    expect(await deploySite(argv, { ...h.deps, run, fetch, root })).toBe(0);
    expect(listing(root)).toEqual(before);
    expect(new Set(methods)).toEqual(new Set(['GET']));
    expect(deploys(h.events)).toEqual([]);
    const plan = h.logs.join('\n');
    expect(plan).toMatch(/production: .*matches https:\/\/time2fest\.com/);
    expect(plan).toMatch(/step 1 Worker: t2f-prelaunch .* code @ dddddddddddd: 1 files differ from HEAD → git archive/);
    expect(plan).toMatch(/step 2 Worker: edge \(--env production/);
    // обидва кроки — wrangler deploy --dry-run з тим самим кодом (крок 1 — з архіву живого коміту), що й справжній запуск
    expect(h.events.filter((e) => e.startsWith('dry-run'))).toEqual(['dry-run rehearsal step1 @archive', 'dry-run rehearsal step2', 'dry-run prelaunch step1 @archive', 'dry-run production step2']);
    expect(plan).toMatch(/production step 1: wrangler deploy --dry-run passed/);
    expect(plan).toMatch(/--dry-run: nothing deployed, out-deploy\/ untouched/);
    expect(plan).toMatch(/dry run status: PLAN OK/);
  });

  it('--dry-run: wrangler deploy --dry-run кроку падає — WOULD REFUSE, код 2', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { dryRunCode: 1 });
    expect(await deploySite(['--dry-run', '--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(2);
    const out = h.logs.join('\n');
    expect(out).toMatch(/rehearsal step 1: wrangler deploy --dry-run failed \(exit 1\)/);
    expect(out).toMatch(/rehearsal step 2: wrangler deploy --dry-run failed/);
    expect(out).toMatch(/dry run status: WOULD REFUSE \(2 problems above\)$/);
    expect(deploys(h.events)).toEqual([]);
    expect(fs.readdirSync(root).filter((n) => n.startsWith('out-dry-run-'))).toEqual([]);
  });

  it('--previous-production, якого хост не віддає, — відмова до будь-якого викладання', async () => {
    const { root, hash } = makeRoot();
    const pre = path.join(root, 'out-prelaunch');
    writeTree(pre, { 'index.html': 'x', '_next/static/chunks/pre.js': 'PRE' });
    const h = harness(hash, { serve: (o, p) => (o === PRODUCTION_ORIGIN && p === '/' ? new Response('<script src="/_next/static/chunks/other.js"></script>') : undefined) });
    expect(await deploySite(['--package', 'pkg', '--previous-production', 'out-prelaunch'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
  });

  it('невдале викладання дзеркала — production не чіпається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { rehearsalDeploy: 1 });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(1);
    // три спроби (повтор після «fetch failed»), production не чіпається
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step1', 'deploy rehearsal step1']);
  });

  it('збій wrangler на першій спробі — повтор проходить, викладання триває', async () => {
    const { root, hash } = makeRoot();
    let n = 0;
    const h = harness(hash, { rehearsalDeploy: () => (++n === 1 ? 1 : 0) });
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(0);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step1', 'deploy rehearsal step2']);
  });

  it('дзеркало віддає інший хеш — перевірка не пройшла, production не чіпається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { servedHash: () => 'f'.repeat(64) });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(1);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
  });

  it('тримач домену чужий — відмова, production не чіпається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { holders: { ok: false, message: 'time2fest.com is held by dns' } });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root, moratorium: path.join(root, 'none') })).toBe(2);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2', 'holders t2f-prelaunch time2fest.com']);
  });

  it('мораторій — відмова до production', async () => {
    const { root, hash } = makeRoot();
    fs.writeFileSync(path.join(root, 'MORATORIUM'), 'stop');
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root, moratorium: path.join(root, 'MORATORIUM') })).toBe(2);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
  });

  it('--rehearsal-only: лише дзеркало', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(0);
    expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
    expect(() => parseArgs(['--rehearsal-only', '--previous-production', 'x'])).toThrow(/rehearsal-only/);
  });

  it('той самий пакет удруге — нових шматків немає, крок 1 пропускається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(0);
    const again = harness(hash, { liveHash: hash });
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...again.deps, root })).toBe(0);
    expect(deploys(again.events)).toEqual(['deploy rehearsal step2']);
    // переносити більше нічого: старі файли жили рівно одне викладання
    expect(readRecord(path.join(root, 'out-deploy'), 'rehearsal')?.carried).toEqual([]);
  });

  it('коміт не на origin/master — відмова; --allow-branch лише з --rehearsal-only', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { onMaster: false });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
    expect(() => parseArgs(['--allow-branch'])).toThrow(/rehearsal-only/);
    const t = harness(hash, { onMaster: false });
    expect(await deploySite(['--package', 'pkg', '--allow-branch', '--rehearsal-only'], { ...t.deps, root })).toBe(0);
    expect(deploys(t.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
  });

  it('пакет з іншого коміту чи змінений після пакування — відмова до будь-якого викладання', async () => {
    const other = makeRoot('b'.repeat(40));
    const h = harness(other.hash);
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root: other.root })).toBe(2);
    const { root, hash } = makeRoot();
    fs.writeFileSync(path.join(root, 'pkg', 'index.html'), 'changed');
    const t = harness(hash);
    expect(await deploySite(['--package', 'pkg'], { ...t.deps, root })).toBe(2);
    expect(deploys([...h.events, ...t.events])).toEqual([]);
  });

  it('без --package пакет збирається один раз до викладання; --dry-run нічого не запускає', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash);
    // Збірка «пише» в out-package: тут — уже готова тека під цим ім'ям.
    fs.renameSync(path.join(root, 'pkg'), path.join(root, 'out-package'));
    expect(await deploySite(['--rehearsal-only'], { ...h.deps, root })).toBe(0);
    const builds = h.events.filter((e) => e.startsWith('node') && e.includes('build-package'));
    expect(builds).toHaveLength(1);
    expect(h.events.indexOf(builds[0]!)).toBeLessThan(h.events.indexOf('deploy rehearsal step2'));
    const d = harness(hash, { liveHash: hash });
    expect(await deploySite(['--dry-run', '--rehearsal-only'], { ...d.deps, root })).toBe(0);
    expect(d.events.filter((e) => !e.startsWith('git') && !e.startsWith('GET'))).toEqual(['dry-run rehearsal step2']);
    expect(d.logs.join('\n')).toContain('KV SITE_STATE: not touched');
    expect(d.logs.join('\n')).toMatch(/step 2: \d+ package \+ \d+ carried/);
  });

  describe('--tooling-ahead: пакет з коміту-предка HEAD', () => {
    const PKG = 'e'.repeat(40);
    const TOOLING = 'scripts/site/deploy-site.mjs\ntests/unit/site/deploy-site.test.ts\n.github/workflows/deploy-site.yml\ninfra/cloudflare/site-state.md\n';

    it('між пакетом і HEAD — лише інструменти викладання: план друкує список, крок 2 — на коді коміту пакета', async () => {
      const { root, hash } = makeRoot(PKG);
      const h = harness(hash, { toolingDiff: TOOLING });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--tooling-ahead'], { ...h.deps, root })).toBe(0);
      expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
      const out = h.logs.join('\n');
      expect(out).toMatch(/--tooling-ahead: package commit eeeeeeeeeeee → HEAD aaaaaaaaaaaa, 4 files differ/);
      expect(out).toContain('    scripts/site/deploy-site.mjs');
      const rec = readRecord(path.join(root, 'out-deploy'), 'rehearsal');
      expect(rec?.workerCommit).toBe(PKG);
      expect(rec?.history?.at(-1)).toMatchObject({ step: 2, workerCommit: PKG, workerSource: 'checkout' });
    });

    it('HEAD змінює код сайту чи Worker-а — відмова до будь-якого викладання', async () => {
      const { root, hash } = makeRoot(PKG);
      const h = harness(hash, { toolingDiff: `${TOOLING}workers/edge/src/handler.ts\n` });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--tooling-ahead'], { ...h.deps, root })).toBe(2);
      expect(deploys(h.events)).toEqual([]);
      expect(h.logs.join('\n')).toMatch(/NOT workers\/edge\/src\/handler\.ts[\s\S]*more than deploy tooling \(1 files/);
    });

    it('пакет не предок HEAD, чи без прапорця — відмова', async () => {
      const { root, hash } = makeRoot(PKG);
      const a = harness(hash, { toolingDiff: TOOLING, ancestor: false });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--tooling-ahead'], { ...a.deps, root })).toBe(2);
      expect(a.logs.join('\n')).toMatch(/not an ancestor of HEAD/);
      const b = harness(hash, { toolingDiff: TOOLING });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch'], { ...b.deps, root })).toBe(2);
      expect(deploys([...a.events, ...b.events])).toEqual([]);
    });
  });

  describe('жива збірка з запису (GitHub Actions)', () => {
    /** Запис дзеркала з assets, як його лишає викладання; хост віддає стару збірку. */
    const withRecord = (o: { old?: Record<string, string>; files?: Record<string, string> } = {}) => {
      const made = makeRoot(HEAD, { seed: false, ...o });
      const rec = (() => {
        const tmpState = path.join(made.root, 'tmp-state');
        const files = new Map<string, string>();
        packageHash(path.join(made.root, 'prev'), { fileHashes: files });
        const oldId = JSON.parse(fs.readFileSync(path.join(made.root, 'prev', 'package-id.json'), 'utf8'));
        return recordLive(tmpState, { env: 'rehearsal', worker: 'edge', workerCommit: OLD_COMMIT, step: 2, dir: path.join(made.root, 'prev'), packageId: oldId, files });
      })();
      fs.writeFileSync(path.join(made.root, 'rec.json'), JSON.stringify(rec));
      fs.rmSync(path.join(made.root, 'prev'), { recursive: true });
      const pidBytes = JSON.stringify({ ...rec.packageId });
      const serve = (o: string, p: string, events: string[]) => {
        if (o !== REHEARSAL_ORIGIN || events.includes('deploy rehearsal step2')) return undefined;
        if (p === '/package-id.json') return new Response(pidBytes);
        if (p === '/' || p === '/uk/') return new Response('<script src="/_next/static/chunks/old.js"></script>');
        if (p === '/_next/static/chunks/old.js') return new Response(OLD_FILES['_next/static/chunks/old.js']);
        return undefined;
      };
      return { ...made, rec, serve };
    };

    it('у CI: запис замість теки — кроки йдуть, байтів живої збірки на раннері немає, новий запис має assets', async () => {
      const { root, hash, serve } = withRecord();
      const h = harness(hash, { serve });
      const ci = { ...h.deps, env: { ...ENV, GITHUB_ACTIONS: 'true' }, root };
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'], ci)).toBe(0);
      expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
      const rec = readRecord(path.join(root, 'out-deploy'), 'rehearsal');
      expect(rec?.packageId.sha256).toBe(hash);
      expect(Object.keys(rec?.assets ?? {}).sort()).toEqual([...Object.keys(rec?.files ?? {}), ...(rec?.carried ?? []).map((c) => c.path)].sort());
      expect(h.logs.join('\n')).toMatch(/live build from its record \(package [0-9a-f]{12}, \d+ files as hash-only placeholders; 1 \/_next\/static files checked/);
      // крок 1 іде на заглушках, крок 2 — лише справжні байти: перенесений old.js завантажено з хоста й звірено з записом
      expect(h.placeholders).toEqual([expect.stringMatching(/^step1 [1-9]\d*$/), 'step2 0']);
      expect(h.logs.join('\n')).toMatch(/rehearsal: 1 carried files of the live build fetched from https:\/\/rehearsal\.time2fest\.com and checked against the record/);
    });

    // run 51443869889: у кроці 1 `_redirects` живої збірки був заглушкою з правами 000, а wrangler читає його сам
    // (resolveAssetOptions) — EACCES тричі. Тепер запис несе справжні байти файлів, які wrangler читає сам.
    describe('файли, які wrangler читає сам (_redirects, _headers)', () => {
      const OLD_RULES = { ...OLD_FILES, _redirects: '/old/ /new/ 301\n', _headers: '/*\n  X-Old: 1\n' };
      const NEW_RULES = { ...NEW_FILES, _redirects: '/other/ /new/ 301\n', _headers: '/*\n  X-New: 1\n' };
      const argv = ['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'];
      const env = { ...ENV, GITHUB_ACTIONS: 'true' };

      it('запис несе їхні байти: у теці кроку 1 — справжні байти живої збірки (сухий і справжній прогін)', async () => {
        const a = withRecord({ old: OLD_RULES, files: NEW_RULES });
        expect(Object.keys(a.rec.wranglerReads ?? {}).sort()).toEqual(['_headers', '_redirects']);
        const dry = harness(a.hash, { serve: a.serve });
        expect(await deploySite([...argv, '--dry-run'], { ...dry.deps, env, root: a.root })).toBe(0);
        expect(dry.events.filter((e) => e.startsWith('dry-run'))).toEqual(['dry-run rehearsal step1', 'dry-run rehearsal step2']);
        expect(dry.logs.join('\n')).toMatch(/_redirects, _headers as real bytes from the record \(wrangler reads them itself\)/);
        const h = harness(a.hash, { serve: a.serve });
        expect(await deploySite(argv, { ...h.deps, env, root: a.root })).toBe(0);
        expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
        // після кроку 2 жива тека — нова збірка; її запис знову несе байти для наступного викладання
        const rec = readRecord(path.join(a.root, 'out-deploy'), 'rehearsal');
        expect(Buffer.from(rec?.wranglerReads?._redirects ?? '', 'base64').toString()).toBe(NEW_RULES._redirects);
      });

      it('запису без байтів рятує лише такий самий файл нової збірки; інший — відмова до wrangler (сухий і справжній)', async () => {
        const same = withRecord({ old: OLD_RULES, files: { ...NEW_FILES, _redirects: OLD_RULES._redirects, _headers: OLD_RULES._headers } });
        fs.writeFileSync(path.join(same.root, 'rec.json'), JSON.stringify({ ...same.rec, wranglerReads: undefined }));
        const ok = harness(same.hash, { serve: same.serve });
        expect(await deploySite(argv, { ...ok.deps, env, root: same.root })).toBe(0);
        expect(deploys(ok.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);

        const diff = withRecord({ old: OLD_RULES, files: NEW_RULES });
        fs.writeFileSync(path.join(diff.root, 'rec.json'), JSON.stringify({ ...diff.rec, wranglerReads: undefined }));
        for (const extra of [['--dry-run'], []]) {
          const h = harness(diff.hash, { serve: diff.serve });
          expect(await deploySite([...argv, ...extra], { ...h.deps, env, root: diff.root })).toBe(2);
          expect(h.logs.join('\n')).toMatch(/refused \(rehearsal\): .*step1[\\/]_redirects: wrangler reads _redirects itself, but here it is a placeholder/);
          expect(h.events.filter((e) => e.startsWith('deploy') || e.startsWith('dry-run'))).toEqual([]);
        }
      });

      it('байти запису не збігаються з його хешами — відмова до будь-якого викладання', async () => {
        const a = withRecord({ old: OLD_RULES, files: NEW_RULES });
        const bad = { ...a.rec, wranglerReads: { ...a.rec.wranglerReads, _redirects: Buffer.from('/old/ /wen/ 301\n').toString('base64') } };
        fs.writeFileSync(path.join(a.root, 'rec.json'), JSON.stringify(bad));
        const h = harness(a.hash, { serve: a.serve });
        expect(await deploySite(argv, { ...h.deps, env, root: a.root })).toBe(2);
        expect(h.logs.join('\n')).toMatch(/_redirects: the record's bytes do not match its sha256/);
        expect(deploys(h.events)).toEqual([]);
      });
    });

    it('крок 2 з запису: перенесений файл на хості інший чи не 200 — відмова до будь-якого викладання', async () => {
      const a = withRecord();
      // перший запит old.js — перевірка живої збірки (збігається), другий — байти для кроку 2
      const second = (bad: () => Response) => {
        let n = 0;
        return (o: string, p: string, e: string[]) => (p === '/_next/static/chunks/old.js' && o === REHEARSAL_ORIGIN && ++n === 2 ? bad() : a.serve(o, p, e));
      };
      const argv = ['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'];
      const env = { ...ENV, GITHUB_ACTIONS: 'true' };
      const tampered = harness(a.hash, { serve: second(() => new Response('OLx')) });
      expect(await deploySite(argv, { ...tampered.deps, env, root: a.root })).toBe(2);
      expect(tampered.logs.join('\n')).toMatch(/step 2 needs the real bytes .*old\.js: live bytes differ from the record \(sha256\)\. Nothing was uploaded/);
      const longer = harness(a.hash, { serve: second(() => new Response('OLD!')) });
      expect(await deploySite(argv, { ...longer.deps, env, root: a.root })).toBe(2);
      expect(longer.logs.join('\n')).toMatch(/old\.js: live size 4, the record says 3/);
      const gone = harness(a.hash, { serve: second(() => new Response('nope', { status: 404 })) });
      expect(await deploySite(argv, { ...gone.deps, env, root: a.root })).toBe(2);
      expect(gone.logs.join('\n')).toMatch(/old\.js → 404/);
      expect(deploys([...tampered.events, ...longer.events, ...gone.events])).toEqual([]);
      expect(fs.existsSync(path.join(a.root, 'out-deploy', 'rehearsal', 'carried-bytes'))).toBe(false);
    });

    // run 51386388922: 4001 заглушку живої теки перев'язано на файли пакета (їхні inode звільнились), а 19 файлів, щойно
    // завантажених з хоста для кроку 2, дістали на ext4 ті самі номери inode — і крок 2 відмовив: «19 placeholders».
    // Тут: сухий прогін, потім справжній у тій самій теці стану; підміна stat дає завантаженому old.js номер inode
    // заглушки shared.js, яку справжній прогін перев'язав (звільнив). Він — справжні байти, крок 2 іде.
    // Другий випадок: завантажений файл — той самий файл, що жива заглушка (як жорстке посилання на неї) — відмова.
    describe('номер inode заглушки в іншого файлу (ext4)', () => {
      const N = (p: string) => p.replace(/\\/g, '/');
      /** Підміна: завантажений old.js отримує номер inode (і, якщо `whole`, решту ознак) заглушки `target` живої теки. */
      const reuse = async (root: string, target: string, whole: boolean) => {
        const real = await vi.importActual<typeof import('node:fs')>('node:fs');
        let captured: fs.BigIntStats | null = null;
        const pkgIno = real.statSync(path.join(root, 'pkg', target), { bigint: true }).ino;
        const fetched = path.join(root, 'out-deploy', 'rehearsal', 'carried-bytes', '_next', 'static', 'chunks', 'old.js');
        statHook.fn = (file, st) => {
          const big = typeof st.ino === 'bigint';
          // заглушка цілі в живій теці (до перев'язування) — її ознаки
          if (big && N(file).endsWith(`/rehearsal/live/${target}`) && st.ino !== pkgIno) captured = st as fs.BigIntStats;
          if (!captured || !real.existsSync(fetched) || BigInt(st.ino) !== real.statSync(fetched, { bigint: true }).ino) return st;
          const c = captured;
          return withFields(st, {
            dev: big ? c.dev : Number(c.dev),
            ino: big ? c.ino : Number(c.ino),
            ...(whole ? { mode: big ? c.mode : Number(c.mode), ...(big ? { birthtimeNs: c.birthtimeNs } : {}) } : {}),
          });
        };
      };
      afterEach(() => {
        statHook.fn = null;
      });
      const argv = ['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'];
      const env = { ...ENV, GITHUB_ACTIONS: 'true' };

      it('сухий прогін, потім справжній: завантажений файл із номером звільненої заглушки — справжні байти, крок 2 іде', async () => {
        const a = withRecord();
        await reuse(a.root, '_next/static/chunks/shared.js', false);
        const dry = harness(a.hash, { serve: a.serve });
        expect(await deploySite([...argv, '--dry-run'], { ...dry.deps, env, root: a.root })).toBe(0);
        const h = harness(a.hash, { serve: a.serve });
        expect(await deploySite(argv, { ...h.deps, env, root: a.root })).toBe(0);
        expect(h.logs.join('\n')).toMatch(/rehearsal: \d+ files of the live folder now share the package's copy/);
        expect(h.logs.join('\n')).toMatch(/1 carried files of the live build fetched/);
        expect(h.logs.join('\n')).not.toMatch(/placeholders in the step 2 folder/);
        expect(deploys(h.events)).toEqual(['deploy rehearsal step1', 'deploy rehearsal step2']);
        expect(h.placeholders).toEqual([expect.stringMatching(/^step1 [1-9]\d*$/), 'step2 0']);
      });

      it('у кроці 2 — той самий файл, що жива заглушка (жорстке посилання на неї), — відмова до кроку 2', async () => {
        const a = withRecord();
        await reuse(a.root, 'index.html', true);
        const h = harness(a.hash, { serve: a.serve });
        expect(await deploySite(argv, { ...h.deps, env, root: a.root })).toBe(2);
        expect(h.logs.join('\n')).toMatch(/refused \(rehearsal\): 1 placeholders in the step 2 folder \(e\.g\. .*old\.js\); step 2 takes only real bytes/);
        expect(deploys(h.events)).toEqual([]);
      });
    });

    it('запис не збігається з хостом (інший пакет, інші байти шматка) чи без assets — відмова до викладання', async () => {
      const a = withRecord();
      const other = harness(a.hash, { serve: (o, p, e) => (p === '/package-id.json' ? Response.json({ sha256: 'c'.repeat(64) }) : a.serve(o, p, e)) });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'], { ...other.deps, root: a.root })).toBe(2);
      expect(other.logs.join('\n')).toMatch(/serves package cccccccccccc, the record is/);
      const chunk = harness(a.hash, { serve: (o, p, e) => (p === '/_next/static/chunks/old.js' ? new Response('TAMPERED') : a.serve(o, p, e)) });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'], { ...chunk.deps, root: a.root })).toBe(2);
      expect(chunk.logs.join('\n')).toMatch(/old\.js: live bytes differ/);
      fs.writeFileSync(path.join(a.root, 'rec.json'), JSON.stringify({ ...a.rec, assets: undefined }));
      const bare = harness(a.hash, { serve: a.serve });
      expect(await deploySite(['--package', 'pkg', '--rehearsal-only', '--allow-branch', '--previous-rehearsal-record', 'rec.json'], { ...bare.deps, root: a.root })).toBe(2);
      expect(bare.logs.join('\n')).toMatch(/no asset hashes/);
      expect(deploys([...other.events, ...chunk.events, ...bare.events])).toEqual([]);
    });

    it('--production-only: дзеркало має віддавати цей пакет, інакше відмова; --dry-run плану production з запису', async () => {
      const { root, hash } = makeRoot();
      const wrong = harness(hash, { servedHash: () => 'd'.repeat(64) });
      expect(await deploySite(['--package', 'pkg', '--production-only', '--dry-run'], { ...wrong.deps, root })).toBe(2);
      expect(wrong.logs.join('\n')).toMatch(/--production-only: https:\/\/rehearsal\.time2fest\.com serves [0-9a-f]{12}, not this package/);
      const ok = harness(hash, { serve: (o, p) => (o === REHEARSAL_ORIGIN && p === '/package-id.json' ? Response.json({ sha256: hash }) : undefined) });
      expect(await deploySite(['--package', 'pkg', '--production-only', '--dry-run'], { ...ok.deps, root })).toBe(0);
      expect(ok.logs.join('\n')).toMatch(/production: live/);
      expect(ok.logs.join('\n')).not.toMatch(/rehearsal: live/);
      expect(deploys([...wrong.events, ...ok.events])).toEqual([]);
    });

    it('--production-only --skip-mirror: інший пакет на дзеркалі не зупиняє; без --production-only прапорець не приймається', async () => {
      const { root, hash } = makeRoot();
      const h = harness(hash, { servedHash: () => 'd'.repeat(64) });
      expect(await deploySite(['--package', 'pkg', '--production-only', '--skip-mirror', '--dry-run'], { ...h.deps, root })).toBe(0);
      expect(h.logs.join('\n')).toMatch(/--skip-mirror: straight to production/);
      expect(h.logs.join('\n')).not.toMatch(/rehearsal: live/);
      expect(deploys(h.events)).toEqual([]);
      expect(() => parseArgs(['--rehearsal-only', '--skip-mirror'])).toThrow(/only with --production-only/);
    });

    it('сухий прогін production не вимагає master: NOT MET у плані, решта перевіряється, ясний підсумок; справжній — відмова', async () => {
      const { root, hash } = makeRoot();
      const serve = (o: string, p: string) => (o === REHEARSAL_ORIGIN && p === '/package-id.json' ? Response.json({ sha256: hash }) : undefined);
      const dry = harness(hash, { onMaster: false, serve });
      expect(await deploySite(['--package', 'pkg', '--production-only', '--dry-run'], { ...dry.deps, root })).toBe(0);
      const out = dry.logs.join('\n');
      expect(out).toMatch(/commit on origin\/master: NOT MET \(required for the real run\)/);
      expect(out).toMatch(/production: live/);
      expect(out).toMatch(/dry run status: PLAN OK; the real run still requires the commit on origin\/master \(NOT MET\)$/);
      expect(out).not.toMatch(/is not on origin\/master/);
      // інша відмова в сухому прогоні — код 2 і підсумок WOULD REFUSE, master лишається окремим рядком
      const bad = harness(hash, { onMaster: false, servedHash: () => 'd'.repeat(64) });
      expect(await deploySite(['--package', 'pkg', '--production-only', '--dry-run'], { ...bad.deps, root })).toBe(2);
      expect(bad.logs.join('\n')).toMatch(/NOT MET[\s\S]*dry run status: WOULD REFUSE \(1 problem above\)$/);
      // на master — звичайний підсумок
      const master = harness(hash, { serve });
      expect(await deploySite(['--package', 'pkg', '--production-only', '--dry-run'], { ...master.deps, root })).toBe(0);
      expect(master.logs.join('\n')).toMatch(/dry run status: PLAN OK; the real run would proceed$/);
      expect(master.logs.join('\n')).not.toMatch(/NOT MET/);
      // справжній запуск не з master — жорстка відмова, жодного викладання
      const real = harness(hash, { onMaster: false, serve });
      expect(await deploySite(['--package', 'pkg', '--production-only'], { ...real.deps, root })).toBe(2);
      expect(real.logs.join('\n')).toMatch(/refused: [0-9a-f]{12} is not on origin\/master/);
      expect(deploys([...dry.events, ...bad.events, ...master.events, ...real.events])).toEqual([]);
    });
  });
});
