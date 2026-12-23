// @ts-check
// Робоче середовище (перенесення time2fest.com, 2026-12-01): лише з --allow-main-domain; o.time2fest.com — робочий хост.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../cf.mjs';
import { ENVS, MAIN_HOSTS, PHASE_CONFIG, PHASE_CUSTOM, envNamesFor } from '../lib/config.mjs';
import { desiredState, REALTIME_PATH, TUNNEL_PATH } from '../lib/desired.mjs';
import { createFakeApi } from './support/fakeApi.mjs';

const ENV = { CLOUDFLARE_API_TOKEN_INFRA: `tok-${'9a'.repeat(8)}`, CLOUDFLARE_ACCOUNT_ID: 'acct-test', CLOUDFLARE_ZONE_ID: 'zone-test' };

/** @param {ReturnType<typeof createFakeApi>} fake @param {string[]} argv */
async function run(fake, argv) {
  /** @type {string[]} */
  const lines = [];
  const localDir = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-cf-prod-'));
  try {
    const code = await main(argv, { env: { ...ENV }, fetch: fake.fetch, out: (l) => lines.push(l), localDir });
    return { code, text: lines.join('\n'), tokenFile: fs.existsSync(path.join(localDir, 'tunnel-production.env')) };
  } finally {
    fs.rmSync(localDir, { recursive: true, force: true });
  }
}

describe('production', () => {
  it('конфіг: тунель t2f-production → http://server:3000, ім’я o.time2fest.com — серед хостів робочого домену', () => {
    expect(ENVS.production).toMatchObject({ siteHost: 'time2fest.com', tunnelHost: 'o.time2fest.com', tunnelName: 't2f-production', originService: 'http://server:3000', mainDomain: true });
    expect(MAIN_HOSTS).toContain('o.time2fest.com');
    expect(envNamesFor(false)).not.toContain('production');
    expect(envNamesFor(true)).toContain('production');
  });

  it('бажаний стан: лише /api/* до джерела; o.time2fest.com у блок-правилі; time2fest.com у винятку вебхука один раз; адмінки без Access немає', () => {
    const d = desiredState(envNamesFor(true), { mainDomain: true });
    const t = d.tunnels.find((x) => x.env === 'production');
    // SPEC-22b: realtime робочого середовища — rt.time2fest.com → Centrifugo вузла (лише /connection/).
    expect(t?.ingress).toEqual([
      { hostname: 'o.time2fest.com', path: TUNNEL_PATH, service: 'http://server:3000' },
      { hostname: 'rt.time2fest.com', path: REALTIME_PATH, service: 'http://centrifugo:8000' },
      { service: 'http_status:404' },
    ]);
    expect(d.dns.filter((x) => x.env === 'production')).toEqual([
      { env: 'production', name: 'o.time2fest.com', type: 'CNAME', tunnelName: 't2f-production', proxied: true },
      { env: 'production', name: 'rt.time2fest.com', type: 'CNAME', tunnelName: 't2f-production', proxied: true },
    ]);
    expect((d.rulesets[PHASE_CONFIG] ?? []).find((r) => r.ref === 't2f-realtime-production')).toMatchObject({ enabled: true });
    const custom = d.rulesets[PHASE_CUSTOM] ?? [];
    expect(custom.find((r) => r.ref === 't2f-block-tunnel-hosts')?.expression).toContain('"o.time2fest.com"');
    const skip = String(custom.find((r) => r.ref === 't2f-skip-exempt')?.expression);
    expect(skip.match(/"time2fest\.com"/g)).toHaveLength(1);
    expect(skip).toContain('http.request.uri.path eq "/api/webhooks/creem" and http.request.method eq "POST"');
    const ua = (d.rulesets[PHASE_CONFIG] ?? []).find((r) => r.ref === 't2f-under-attack-production');
    expect(ua).toMatchObject({ expression: '(http.host eq "time2fest.com")', enabled: false });
    expect(JSON.stringify(d)).not.toContain('admin.time2fest.com');
  });

  it('--env production без --allow-main-domain — код 2 до будь-якого запиту', async () => {
    const fake = createFakeApi();
    const r = await run(fake, ['plan', '--env', 'production']);
    expect(r.code).toBe(2);
    expect(r.text).toContain('--allow-main-domain');
    expect(fake.log).toHaveLength(0);
  });

  it('apply --env production --allow-main-domain: тунель, CNAME o.time2fest.com, файл токена production', async () => {
    const fake = createFakeApi();
    const r = await run(fake, ['apply', '--env', 'production', '--allow-main-domain']);
    expect(r.code).toBe(0);
    expect(r.text).toContain('тунель t2f-production');
    expect(r.text).toContain('DNS o.time2fest.com');
    expect(r.tokenFile).toBe(true);
    expect(fake.state.tunnels.map((x) => x.name)).toContain('t2f-production');
  });

  it('після production: apply репетиції без --allow-main-domain відмовляє (правила називають робочі хости), нічого не змінено', async () => {
    const fake = createFakeApi();
    expect((await run(fake, ['apply', '--env', 'production', '--allow-main-domain'])).code).toBe(0);
    const before = fake.mutations().length;
    const r = await run(fake, ['apply', '--env', 'rehearsal']);
    expect(r.code).toBe(2);
    expect(fake.mutations().length).toBe(before);
    expect(fake.state.tunnels.map((x) => x.name)).toContain('t2f-production');
  });
});
