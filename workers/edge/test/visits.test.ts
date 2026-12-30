// «Статистика» (2026-12-30): what counts as a visit, that nothing about a person leaves the isolate, and the whole way
// page → counter → server in a local workerd.
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestHarness, type TestHarness } from 'wrangler';
import { countVisit, INGEST_PATH, isVisit, pumpStats, resetVisitsMemory, signStats } from '../src/visits';
import type { AddBody, TakeAnswer } from '../../stats/src/protocol';
import { writeTempConfig, type TempConfig } from './support/tempConfig';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
const PAGE = { 'user-agent': UA, 'sec-fetch-dest': 'document', accept: 'text/html' };
const html = (status = 200) => new Response(status === 304 ? null : 'x', { status, headers: status === 304 ? {} : { 'content-type': 'text/html; charset=utf-8' } });

describe('isVisit', () => {
  const ask = (path: string, headers: Record<string, string> = PAGE, res = html(), extra: { method?: string; asn?: number } = {}) => {
    const url = new URL(`https://time2fest.com${path}`);
    const req = new Request(url, { headers, method: extra.method ?? 'GET' });
    if (extra.asn) Object.defineProperty(req, 'cf', { value: { asn: extra.asn } });
    return isVisit(req, url, res);
  };
  it('a person opening a page, also from the cache and from an old Safari', () => {
    expect(ask('/')).toBe(true);
    expect(ask('/uk/country/ua/')).toBe(true);
    expect(ask('/pass/', PAGE, html(304))).toBe(true);
    expect(ask('/', { 'user-agent': UA, accept: 'text/html,*/*' })).toBe(true);
  });
  it('not: data of a page, files, errors, redirects, prefetch, bots, data centres, other methods', () => {
    expect(ask('/pass/index.txt')).toBe(false);
    expect(ask('/api/state')).toBe(false);
    expect(ask('/a.jpg')).toBe(false);
    expect(ask('/x/', PAGE, html(404))).toBe(false);
    expect(ask('/x/', PAGE, new Response(null, { status: 308 }))).toBe(false);
    expect(ask('/', { ...PAGE, 'sec-purpose': 'prefetch;prerender' })).toBe(false);
    expect(ask('/', { ...PAGE, 'sec-fetch-dest': 'empty' })).toBe(false);
    expect(ask('/', { ...PAGE, 'sec-fetch-dest': 'iframe' })).toBe(false);
    expect(ask('/', { ...PAGE, 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(false);
    expect(ask('/', { ...PAGE, 'user-agent': 'curl/8' })).toBe(false);
    expect(ask('/', PAGE, html(), { asn: 16509 })).toBe(false);
    expect(ask('/', PAGE, html(), { asn: 15895 })).toBe(true);
    expect(ask('/', PAGE, html(), { method: 'HEAD' })).toBe(false);
  });
});

describe('countVisit', { timeout: 10_000 }, () => {
  let added: string[];
  let salts: number;
  let answers: { salt: () => Response; add: () => Response };
  const env = {
    SITE_STATE: { get: async (k: string) => (k === 'own-nets' ? '192.0.2.7 2001:db8:1:2' : null) },
    STATS: {
      idFromName: (n: string) => n,
      get: () => ({
        fetch: async (url: string, init?: RequestInit) => {
          if (url.endsWith('/salt')) {
            salts += 1;
            return answers.salt();
          }
          added.push(String(init?.body));
          return answers.add();
        },
      }),
    },
  };
  const visit = (ip: string, headers: Record<string, string> = {}, country = 'UA') => {
    const req = new Request('https://time2fest.com/', { headers: { ...PAGE, 'cf-connecting-ip': ip, ...headers } });
    Object.defineProperty(req, 'cf', { value: { country } });
    return countVisit(req, env);
  };
  /** The digest runs outside the fake clock: the clock moves only when every started digest is ready, however slow the machine. */
  let digests = 0;
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= ms / 20) {
      for (let quiet = 0; quiet < 5; quiet = digests > 0 ? 0 : quiet + 1) await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(ms / 20);
    }
  };
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 10, 0), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
      digests += 1;
      try {
        return await digest(...args);
      } finally {
        digests -= 1;
      }
    });
    resetVisitsMemory();
    added = [];
    salts = 0;
    answers = { salt: () => Response.json({ salt: 'a'.repeat(64) }), add: () => Response.json({ delayMs: 10_000 }) };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('one delivery for many visits: counts and registers only, no address, user agent or salt', async () => {
    const all = [visit('198.51.100.1'), visit('198.51.100.1'), visit('198.51.100.2'), visit('2001:db8:9:9::1', {}, 'US'), visit('2001:db8:9:9:ffff::2', {}, 'US')];
    await pass(30_000);
    await Promise.all(all);
    expect(added).toHaveLength(1);
    const body = JSON.parse(added[0]!) as AddBody;
    expect(Object.keys(body).sort()).toEqual(['countries', 'day', 'minutes', 'steps']);
    expect(body.day).toBe('2026-12-31');
    expect(body.countries.UA!.v).toBe(3);
    expect(body.countries.UA!.r).toHaveLength(4);
    // One home network (/64) with one browser is one visitor.
    expect(body.countries.US).toMatchObject({ v: 2 });
    expect(body.countries.US!.r).toHaveLength(2);
    expect(Object.values(body.minutes)).toEqual([5]);
    expect(salts).toBe(1);
    for (const secret of ['198.51', '2001:db8', 'iPhone', 'aaaa']) expect(added[0]).not.toContain(secret);
  });

  it('a browser that objects (GPC, DNT) is a visit without a sum; the team is not counted', async () => {
    const all = [visit('198.51.100.1', { 'sec-gpc': '1' }), visit('198.51.100.1', { dnt: '1' }), visit('192.0.2.7'), visit('2001:db8:1:2:3::4')];
    await pass(30_000);
    await Promise.all(all);
    expect((JSON.parse(added[0]!) as AddBody).countries).toEqual({ UA: { v: 2, r: [] } });
    expect(salts).toBe(0);
  });

  it('switched off: nothing is sent, and the counter is asked again only after five minutes', async () => {
    answers.salt = () => Response.json({ off: true });
    await visit('198.51.100.1');
    await visit('198.51.100.2');
    expect([added.length, salts]).toEqual([0, 1]);
    answers.salt = () => Response.json({ salt: 'b' });
    await pass(301_000);
    const v = visit('198.51.100.1');
    await pass(30_000);
    await v;
    expect(added).toHaveLength(1);
  });

  it('a broken counter never throws, and the next visits go on', async () => {
    answers.add = () => {
      throw new Error('down');
    };
    const v = visit('198.51.100.1');
    await pass(30_000);
    await expect(v).resolves.toBeUndefined();
    answers.add = () => Response.json({ delayMs: 10_000 });
    const w = visit('198.51.100.1');
    await pass(30_000);
    await w;
    expect(added).toHaveLength(2);
  });
});

describe('pumpStats', () => {
  it('does nothing without an origin or a secret; swallows an origin that fails', async () => {
    const env = { STATS: { idFromName: () => 1, get: () => ({ fetch: async () => Response.json({ enabled: true }) }) } };
    const fetch = vi.fn(async () => {
      throw new Error('down');
    });
    const deps = { fetch, now: () => 1, log: () => undefined };
    await pumpStats(env, deps);
    expect(fetch).not.toHaveBeenCalled();
    await expect(pumpStats({ ...env, ORIGIN_URL: 'https://o.invalid', T2F_EDGE_SECRET: 's' }, deps)).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

const SECRET = 'e'.repeat(32); // check-secrets: allow test value

describe('page → counter → server (workerd)', () => {
  let origin: Server;
  let posts: { url: string; body: string; sign: string }[] = [];
  let enabled = true;
  let cfg: TempConfig;
  let h: TestHarness;
  beforeAll(async () => {
    origin = createServer((req, res) => {
      let body = '';
      req.on('data', (d: Buffer) => (body += d.toString()));
      req.on('end', () => {
        posts.push({ url: req.url ?? '', body, sign: String(req.headers['x-t2f-stats-sign']) });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, value: { enabled } }));
      });
    });
    await new Promise<void>((r) => origin.listen(0, '127.0.0.1', r));
    cfg = writeTempConfig(`http://127.0.0.1:${(origin.address() as AddressInfo).port}`, 'visits', undefined, true);
    h = createTestHarness({
      workers: [
        { configPath: cfg.configPath, env: 'rehearsal', secrets: { T2F_EDGE_SECRET: SECRET } },
        { configPath: fileURLToPath(new URL('../../stats/wrangler.json', import.meta.url)), env: 'rehearsal' },
      ],
    });
    await h.listen();
  });
  afterAll(async () => {
    await h?.close();
    cfg?.cleanup();
    origin?.close();
  });
  const take = async (): Promise<TakeAnswer> => {
    posts = [];
    await vi.waitFor(() => expect(posts.filter((p) => p.url === INGEST_PATH)).toHaveLength(1), 20_000);
    const p = posts.find((x) => x.url === INGEST_PATH)!;
    expect(p.sign).toBe(createHmac('sha256', SECRET).update(`site-stats\n${p.body}`).digest('hex'));
    expect(p.sign).toBe(await signStats(SECRET, p.body));
    return JSON.parse(p.body) as TakeAnswer;
  };

  it('counts pages and shares, delivers the totals, obeys the switch', async () => {
    const open = (ip: string, country: string) => h.fetch('/', { headers: { ...PAGE, 'cf-connecting-ip': ip }, cf: { country } as never });
    for (const [ip, c] of [['198.51.100.1', 'UA'], ['198.51.100.1', 'UA'], ['198.51.100.2', 'UA'], ['203.0.113.5', 'US']] as const) {
      const res = await open(ip, c);
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    const share = await h.fetch('/api/step', { method: 'POST', body: 'c=-&a=-&s=share-route', headers: { 'user-agent': UA, 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' } });
    expect(share.status).toBe(204);
    const today = (await take()).days[1]!;
    expect(Object.fromEntries(today.rows.map(([c, v, p]) => [c, [v, p]]))).toEqual({ UA: [3, 2], US: [1, 1], '*': [4, 3] });
    expect(today.steps).toEqual({ 'share-route': 1 });
    // The same background request asks whether the server is alive.
    await vi.waitFor(() => expect(posts.some((p) => p.url === '/api/health')).toBe(true), 5_000);
    // The owner switches off: the answer to the next delivery tells the counter, the one after it says so itself.
    enabled = false;
    for (const want of [true, false]) {
      await new Promise((r) => setTimeout(r, 6_000)); // the counter asks for a delivery once in 15 s
      await (await open('198.51.100.1', 'UA')).arrayBuffer();
      expect((await take()).enabled).toBe(want);
    }
  }, 100_000);
});
