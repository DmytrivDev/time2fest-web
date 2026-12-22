// `pnpm deploy:site`: порядок кроків із підставними командами. Невдача на дзеркалі (викладання чи перевірка) — production
// не чіпається; production — лише після перевірки дзеркала й запобіжника; KV не чіпається ніколи.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deploySite, parseArgs, PRODUCTION_ORIGIN, REHEARSAL_ORIGIN } from '../../../scripts/site/deploy-site.mjs';
import { writePackageId } from '../../../scripts/site/package-id.mjs';

const HEAD = 'a'.repeat(40);
const ENV = { CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_ZONE_ID: 'zone' } as unknown as NodeJS.ProcessEnv;
const roots: string[] = [];

function makeRoot(commit = HEAD): { root: string; hash: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-deploy-'));
  roots.push(root);
  const pkg = path.join(root, 'pkg');
  for (const [rel, body] of Object.entries({
    'index.html': '<html><head></head></html>',
    '__fest/index.html': '<html><head></head>fest</html>',
    'sitemap.xml': '<urlset><url><loc>https://time2fest.com/country/japan/</loc></url></urlset>',
  })) {
    fs.mkdirSync(path.dirname(path.join(pkg, rel)), { recursive: true });
    fs.writeFileSync(path.join(pkg, rel), body);
  }
  return { root, hash: writePackageId(pkg, { commit }).sha256 };
}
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
}

function harness(hash: string, o: Opts = {}) {
  const events: string[] = [];
  const run = async (cmd: string, args: string[]) => {
    if (cmd === 'git') {
      events.push(`git ${args[0]}`);
      if (args[0] === 'rev-parse') return { code: 0, stdout: `${HEAD}\n` };
      if (args[0] === 'status') return { code: 0, stdout: o.dirty ? ' M x.ts\n' : '' };
      if (args[0] === 'merge-base') return { code: o.onMaster === false ? 1 : 0, stdout: '' };
      return { code: 0, stdout: '' };
    }
    const target = args[args.indexOf('--env') + 1];
    if (args.some((a) => a.endsWith('wrangler.js'))) {
      events.push(`deploy ${target} ${args.includes('--assets') ? 'assets' : ''} ${args.includes('kv') ? 'KV!' : ''}`.trim());
      return { code: target === 'rehearsal' ? (typeof o.rehearsalDeploy === 'function' ? o.rehearsalDeploy() : (o.rehearsalDeploy ?? 0)) : (o.productionDeploy ?? 0), stdout: '' };
    }
    events.push(`node ${args.join(' ')}`);
    return { code: 0, stdout: '' };
  };
  const fetch = (async (url: string) => {
    const u = new URL(url);
    const origin = u.origin;
    events.push(`GET ${origin === REHEARSAL_ORIGIN ? 'rehearsal' : 'production'}${u.pathname}`);
    const cls = origin === REHEARSAL_ORIGIN ? 'rehearsal' : 'production';
    if (u.pathname === '/package-id.json') return Response.json({ commit: HEAD, sha256: o.servedHash ? o.servedHash(origin) : hash });
    if (u.pathname === '/api/state') return Response.json({ state: 'prefest' });
    return new Response(`<html><head><script>window.__T2F_HOST__={"class":"${cls}","realtimeUrl":null,"indexable":false}</script></head></html>`, {
      headers: { 'content-type': 'text/html' },
    });
  }) as unknown as typeof globalThis.fetch;
  const checkDomainHolders = async (args: { worker: string; hosts: string[] }) => {
    events.push(`holders ${args.worker} ${args.hosts.join(',')}`);
    return o.holders ?? { ok: true as const, taken: [] };
  };
  const logs: string[] = [];
  return { events, logs, deps: { run, fetch, env: ENV, log: (s: string) => logs.push(s), err: (s: string) => logs.push(s), sleep: async () => undefined, checkDomainHolders, attempts: 2 } };
}

const deploys = (events: string[]) => events.filter((e) => e.startsWith('deploy') || e.startsWith('holders'));

describe('deploy:site', () => {
  it('успіх: дзеркало → перевірка дзеркала → запобіжник → production → перевірка домену', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash);
    const code = await deploySite(['--package', 'pkg'], { ...h.deps, root, moratorium: path.join(root, 'none') });
    expect(code).toBe(0);
    const order = h.events.filter((e) => !e.startsWith('git'));
    expect(order).toEqual([
      'deploy rehearsal assets',
      'GET rehearsal/',
      'GET rehearsal/uk/',
      'GET rehearsal/country/japan/',
      'GET rehearsal/pass/',
      'GET rehearsal/api/state',
      'GET rehearsal/package-id.json',
      'holders t2f-prelaunch time2fest.com',
      'deploy production assets',
      'GET production/',
      'GET production/package-id.json',
    ]);
    expect(h.events.some((e) => e.includes('KV'))).toBe(false);
    const summary = h.logs.join('\n');
    expect(summary).toContain(`commit ${HEAD}`);
    expect(summary).toContain(`${REHEARSAL_ORIGIN}: sha256 ${hash}`);
    expect(summary).toContain(`${PRODUCTION_ORIGIN}: sha256 ${hash}`);
  });

  it('невдале викладання дзеркала — production не чіпається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { rehearsalDeploy: 1 });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(1);
    // три спроби (повтор після «fetch failed»), production не чіпається
    expect(deploys(h.events)).toEqual(['deploy rehearsal assets', 'deploy rehearsal assets', 'deploy rehearsal assets']);
  });

  it('збій wrangler на першій спробі — повтор проходить, викладання триває', async () => {
    const { root, hash } = makeRoot();
    let n = 0;
    const h = harness(hash, { rehearsalDeploy: () => (++n === 1 ? 1 : 0) });
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(0);
    expect(deploys(h.events)).toEqual(['deploy rehearsal assets', 'deploy rehearsal assets']);
  });

  it('дзеркало віддає інший хеш — перевірка не пройшла, production не чіпається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { servedHash: () => 'f'.repeat(64) });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(1);
    expect(deploys(h.events)).toEqual(['deploy rehearsal assets']);
  });

  it('тримач домену чужий — відмова, production не чіпається', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { holders: { ok: false, message: 'time2fest.com is held by dns' } });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root, moratorium: path.join(root, 'none') })).toBe(2);
    expect(deploys(h.events)).toEqual(['deploy rehearsal assets', 'holders t2f-prelaunch time2fest.com']);
  });

  it('мораторій — відмова до production', async () => {
    const { root, hash } = makeRoot();
    fs.writeFileSync(path.join(root, 'MORATORIUM'), 'stop');
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root, moratorium: path.join(root, 'MORATORIUM') })).toBe(2);
    expect(deploys(h.events)).toEqual(['deploy rehearsal assets']);
  });

  it('--rehearsal-only: лише дзеркало', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash);
    expect(await deploySite(['--package', 'pkg', '--rehearsal-only'], { ...h.deps, root })).toBe(0);
    expect(deploys(h.events)).toEqual(['deploy rehearsal assets']);
  });

  it('коміт не на origin/master — відмова; --allow-branch лише з --rehearsal-only', async () => {
    const { root, hash } = makeRoot();
    const h = harness(hash, { onMaster: false });
    expect(await deploySite(['--package', 'pkg'], { ...h.deps, root })).toBe(2);
    expect(deploys(h.events)).toEqual([]);
    expect(() => parseArgs(['--allow-branch'])).toThrow(/rehearsal-only/);
    const t = harness(hash, { onMaster: false });
    expect(await deploySite(['--package', 'pkg', '--allow-branch', '--rehearsal-only'], { ...t.deps, root })).toBe(0);
    expect(deploys(t.events)).toEqual(['deploy rehearsal assets']);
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
    expect(h.events.indexOf(builds[0]!)).toBeLessThan(h.events.indexOf('deploy rehearsal assets'));
    const d = harness(hash);
    expect(await deploySite(['--dry-run'], { ...d.deps, root })).toBe(0);
    expect(d.events.filter((e) => !e.startsWith('git'))).toEqual([]);
    expect(d.logs.join('\n')).toContain('KV SITE_STATE: not touched');
  });
});
