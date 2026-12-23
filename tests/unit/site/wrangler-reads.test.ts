// Справжній wrangler (node_modules, `wrangler deploy --dry-run`) і файли, які він читає сам (`WRANGLER_READS`).
// run 51443869889: у кроці 1 production `_redirects` живої передстартової збірки був заглушкою запису з правами 000 —
// wrangler тричі впав на EACCES («A permission error occurred while accessing the file system»), нічого не викладено.
// Тут: (1) відтворення на справжньому wrangler (поза Windows, де chmod не діє; на Windows — каталог замість файлу, той
// самий шлях читання), (2) сухий прогін deploy-site на справжньому wrangler для обох кроків — проходить, бо запис несе
// справжні байти, а без них — відмова до wrangler.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deploySite, PRODUCTION_ORIGIN, REHEARSAL_ORIGIN } from '../../../scripts/site/deploy-site.mjs';
import { wranglerReadsProblems } from '../../../scripts/site/deploy-steps.mjs';
import { registerPlaceholder, resetStoreForTests } from '../../../scripts/site/hash-store.mjs';
import { makeRecord } from '../../../scripts/site/live-record.mjs';
import { writePackageId } from '../../../scripts/site/package-id.mjs';

const REPO = path.resolve(__dirname, '../../..');
const WRANGLER = path.join(REPO, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const HEAD = 'a'.repeat(40);
const PRE_COMMIT = 'c'.repeat(40);
/** chmod 000 не діє на Windows; root читає й 000. */
const noPermsApply = process.platform !== 'win32' && process.getuid?.() !== 0;

/** Середовище wrangler без ключів Cloudflare і без телеметрії. */
const cleanEnv = (): NodeJS.ProcessEnv => {
  const e: NodeJS.ProcessEnv = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  for (const k of Object.keys(e)) if (k.startsWith('CLOUDFLARE_')) delete e[k];
  return e;
};

let tmp: string;
beforeEach(() => {
  resetStoreForTests();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-wrangler-reads-'));
});
afterEach(() => {
  // заглушки з правами 000: тека видаляється (потрібні лише права теки)
  fs.rmSync(tmp, { recursive: true, force: true });
});

const tree = (dir: string, files: Record<string, string>) => {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
};

/** Мінімальний Worker з ассетами (як передстартовий: ASSETS, 404-page). */
const miniWorker = (dir: string) => {
  tree(dir, {
    'src/index.js': 'export default { fetch(req, env) { return env.ASSETS.fetch(req); } };\n',
    'wrangler.json': JSON.stringify({
      name: 't2f-prelaunch',
      main: 'src/index.js',
      compatibility_date: '2026-11-01',
      assets: { directory: './public', binding: 'ASSETS', html_handling: 'force-trailing-slash', not_found_handling: '404-page' },
    }),
  });
  return path.join(dir, 'wrangler.json');
};

const wranglerDry = (config: string, assets: string) =>
  spawnSync(process.execPath, [WRANGLER, 'deploy', '-c', config, '--assets', assets, '--dry-run'], { cwd: path.dirname(config), env: cleanEnv(), encoding: 'utf8', timeout: 90_000 });

describe('wrangler читає _redirects сам (і в --dry-run)', () => {
  it.skipIf(!noPermsApply)('заглушка _redirects з правами 000 — справжній wrangler deploy --dry-run падає (run 51443869889); wranglerReadsProblems це бачить', () => {
    const config = miniWorker(path.join(tmp, 'worker'));
    const assets = path.join(tmp, 'step1');
    tree(assets, { 'index.html': '<p>live</p>', '404.html': '<p>404</p>' });
    registerPlaceholder(path.join(assets, '_redirects'), { size: 29, sha256: '0'.repeat(64), asset: '0'.repeat(32) });
    expect(fs.statSync(path.join(assets, '_redirects')).mode & 0o777).toBe(0);
    const r = wranglerDry(config, assets);
    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toMatch(/permission error|EACCES/i);
    expect(`${r.stdout}${r.stderr}`).toMatch(/_redirects/);
    expect(wranglerReadsProblems(assets)).toEqual([expect.stringMatching(/_redirects: wrangler reads _redirects itself, but here it is a placeholder/)]);
    // справжні байти — проходить
    fs.rmSync(path.join(assets, '_redirects'));
    fs.writeFileSync(path.join(assets, '_redirects'), '/old/ /new/ 301\n');
    const ok = wranglerDry(config, assets);
    expect(ok.status, `${ok.stdout}${ok.stderr}`).toBe(0);
    expect(wranglerReadsProblems(assets)).toEqual([]);
  }, 120_000);

  it('варіант для Windows: _redirects, який не читається (каталог), — wrangler deploy --dry-run падає; файл — проходить', () => {
    const config = miniWorker(path.join(tmp, 'worker'));
    const assets = path.join(tmp, 'step1');
    tree(assets, { 'index.html': '<p>live</p>', '404.html': '<p>404</p>' });
    fs.mkdirSync(path.join(assets, '_redirects'));
    const r = wranglerDry(config, assets);
    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toMatch(/EISDIR/);
    expect(wranglerReadsProblems(assets)).toEqual([expect.stringMatching(/_redirects: wrangler reads _redirects itself and cannot/)]);
    fs.rmdirSync(path.join(assets, '_redirects'));
    fs.writeFileSync(path.join(assets, '_redirects'), '/old/ /new/ 301\n');
    const ok = wranglerDry(config, assets);
    expect(ok.status, `${ok.stdout}${ok.stderr}`).toBe(0);
  }, 120_000);
});

describe('deploy-site --dry-run --production-only із записом передстартової збірки, справжній wrangler на обох кроках', () => {
  /** Корінь: пакет `pkg` (нова збірка, обидва стани), передстартовий Worker кроку 1, запис живої збірки `rec.json`. */
  const setup = () => {
    const root = path.join(tmp, 'root');
    const pre = path.join(tmp, 'out-prelaunch');
    tree(pre, {
      'index.html': '<script src="/_next/static/chunks/pre.js"></script>',
      '404.html': '<p>404</p>',
      '_next/static/chunks/pre.js': 'PRE',
      _redirects: '/agreement/ /terms/ 301\n',
      _headers: '/*\n  Referrer-Policy: strict-origin-when-cross-origin\n',
    });
    tree(path.join(root, 'pkg'), {
      'index.html': '<script src="/_next/static/chunks/new.js"></script>',
      '404.html': '<p>404</p>',
      '__fest/index.html': '<p>fest</p>',
      '_next/static/chunks/new.js': 'NEW',
      _redirects: '/pricing/ /pass/ 301\n',
      _headers: '/*\n  X-Content-Type-Options: nosniff\n',
    });
    const hash = writePackageId(path.join(root, 'pkg'), { commit: HEAD }).sha256;
    miniWorker(path.join(root, 'workers', 'prelaunch'));
    return { root, pre, hash };
  };
  const deps = (root: string, hash: string, logs: string[], wrangler: string[]) => ({
    root,
    env: cleanEnv(),
    log: (s: string) => logs.push(s),
    err: (s: string) => logs.push(s),
    run: async (cmd: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv }) => {
      if (cmd === 'git') {
        if (args[0] === 'rev-parse') return { code: 0, stdout: `${HEAD}\n` };
        return { code: 0, stdout: '' }; // status чистий, на master, код Worker-а той самий
      }
      if (!args.some((a) => a.endsWith('wrangler.js')) || !args.includes('--dry-run')) throw new Error(`unexpected ${cmd} ${args.join(' ')}`);
      wrangler.push(path.basename(args[args.indexOf('--assets') + 1] ?? ''));
      const r = spawnSync(cmd, args, { cwd: opts.cwd, env: { ...opts.env, WRANGLER_SEND_METRICS: 'false' }, encoding: 'utf8', timeout: 90_000 });
      logs.push(`${r.stdout}${r.stderr}`);
      return { code: r.status ?? 1, stdout: '' };
    },
    fetch: (async (url: string) => {
      const u = new URL(url);
      if (u.origin === REHEARSAL_ORIGIN && u.pathname === '/package-id.json') return Response.json({ sha256: hash });
      if (u.origin === PRODUCTION_ORIGIN && (u.pathname === '/' || u.pathname === '/uk/')) return new Response('<script src="/_next/static/chunks/pre.js"></script>');
      if (u.origin === PRODUCTION_ORIGIN && u.pathname === '/_next/static/chunks/pre.js') return new Response('PRE');
      return new Response('', { status: 404 });
    }) as unknown as typeof globalThis.fetch,
  });
  const argv = ['--dry-run', '--package', 'pkg', '--production-only', '--previous-production-record', 'rec.json'];

  it('запис несе байти _redirects/_headers — обидва кроки проходять wrangler deploy --dry-run; out-deploy не з’являється', async () => {
    const { root, pre, hash } = setup();
    const rec = await makeRecord(pre, { env: 'production', workerCommit: PRE_COMMIT });
    expect(Object.keys(rec.wranglerReads ?? {}).sort()).toEqual(['_headers', '_redirects']);
    fs.writeFileSync(path.join(root, 'rec.json'), JSON.stringify(rec));
    const logs: string[] = [];
    const wrangler: string[] = [];
    const code = await deploySite(argv, deps(root, hash, logs, wrangler));
    expect(code, logs.join('\n')).toBe(0);
    expect(wrangler).toEqual(['step1', 'step2']);
    expect(logs.join('\n')).toMatch(/production step 1: wrangler deploy --dry-run passed/);
    expect(logs.join('\n')).toMatch(/production step 2: wrangler deploy --dry-run passed/);
    expect(fs.readdirSync(root).filter((n) => n.startsWith('out-'))).toEqual([]);
  }, 180_000);

  it('запис без байтів, нова збірка має інший _redirects — відмова до wrangler', async () => {
    const { root, pre, hash } = setup();
    const rec = await makeRecord(pre, { env: 'production', workerCommit: PRE_COMMIT });
    fs.writeFileSync(path.join(root, 'rec.json'), JSON.stringify({ ...rec, wranglerReads: undefined }));
    const logs: string[] = [];
    const wrangler: string[] = [];
    expect(await deploySite(argv, deps(root, hash, logs, wrangler))).toBe(2);
    expect(wrangler).toEqual([]);
    expect(logs.join('\n')).toMatch(/step1[\\/]_redirects: wrangler reads _redirects itself, but here it is a placeholder/);
  }, 120_000);
});
