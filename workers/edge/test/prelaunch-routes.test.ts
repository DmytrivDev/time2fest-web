// SPEC-22b M1: поведінка передстартового Worker-а, перенесена в Worker краю (`src/index.ts`): Range 206/416, HEAD,
// календар .ics, чужий графік, 410/301 амбасадорів, noindex поза головним хостом. Запуск у Node зі заглушкою ASSETS.
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import type { EdgeEnv } from '../src/env';
import { resetSiteStateMemory } from '../src/siteState';

const BYTES = new Uint8Array(Array.from({ length: 100 }, (_, i) => i));
const calls: string[] = [];
const ASSETS = {
  fetch: async (req: Request) => {
    const p = new URL(req.url).pathname;
    calls.push(`${req.method} ${p}`);
    if (p === '/media/hero/a.mp4') return new Response(BYTES, { status: 200, headers: { 'content-type': 'video/mp4' } });
    if (p === '/media/hero/missing.mp4') return new Response('nope', { status: 404 });
    return new Response('<!doctype html><title>static</title>', { status: 200, headers: { 'content-type': 'text/html' } });
  },
};
const env = (over: Partial<EdgeEnv> = {}): EdgeEnv => ({ EDGE_ENV: 'production', ASSETS, ...over });
const ctx = { waitUntil: () => undefined };
const go = (url: string, init: RequestInit = {}, e: EdgeEnv = env()) => worker.fetch(new Request(url, init), e, ctx);
const MAIN = 'https://time2fest.com';

describe('edge Worker: /media/hero/* (Range)', () => {
  it('без Range — 200 з Accept-Ranges і добовим кешем', async () => {
    const res = await go(`${MAIN}/media/hero/a.mp4`);
    expect(res.status).toBe(200);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    expect((await res.arrayBuffer()).byteLength).toBe(100);
  });
  it('bytes=10-19 → 206 з Content-Range', async () => {
    const res = await go(`${MAIN}/media/hero/a.mp4`, { headers: { Range: 'bytes=10-19' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 10-19/100');
    expect(res.headers.get('content-length')).toBe('10');
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  });
  it('bytes=-5 і bytes=95- — хвіст файлу', async () => {
    for (const r of ['bytes=-5', 'bytes=95-']) {
      const res = await go(`${MAIN}/media/hero/a.mp4`, { headers: { Range: r } });
      expect(res.status).toBe(206);
      expect(res.headers.get('content-range')).toBe('bytes 95-99/100');
    }
  });
  it('поза файлом → 416 з bytes */size', async () => {
    const res = await go(`${MAIN}/media/hero/a.mp4`, { headers: { Range: 'bytes=500-600' } });
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */100');
  });
  it('HEAD: 200 і 206 без тіла', async () => {
    const plain = await go(`${MAIN}/media/hero/a.mp4`, { method: 'HEAD' });
    expect(plain.status).toBe(200);
    expect(await plain.text()).toBe('');
    const ranged = await go(`${MAIN}/media/hero/a.mp4`, { method: 'HEAD', headers: { Range: 'bytes=0-9' } });
    expect(ranged.status).toBe(206);
    expect(await ranged.text()).toBe('');
  });
  it('відсутній файл — 404 статики', async () => {
    expect((await go(`${MAIN}/media/hero/missing.mp4`)).status).toBe(404);
  });
});

describe('edge Worker: календар, графік, амбасадори', () => {
  it('/calendar/<uid>.ics → text/calendar; погане посилання → 400', async () => {
    const s = String(Date.now() + 10 * 86_400_000);
    const ok = await go(`${MAIN}/calendar/time2fest-x.ics?${new URLSearchParams({ t: 'Північ', s })}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(await ok.text()).toContain('BEGIN:VEVENT');
    expect((await go(`${MAIN}/calendar/x.ics?t=a`)).status).toBe(400);
  });
  it('/uk/s/<id> віддає HTML /uk/s/ з noindex; GET завжди 200', async () => {
    calls.length = 0;
    const res = await go(`${MAIN}/uk/s/k7Qx2aM9pZ`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect(calls).toEqual(['GET /uk/s/']);
  });
  it('/streamer/<код> усіма мовами й у будь-якому регістрі віддає сторінку запрошення з noindex; HEAD без тіла', async () => {
    calls.length = 0;
    for (const p of ['/streamer/ABCD2345', '/uk/streamer/abcd2345/', '/es/streamer/AbCd2345', '/fr/streamer/ABCD2345']) {
      const res = await go(`${MAIN}${p}`);
      expect(res.status, p).toBe(200);
      expect(res.headers.get('x-robots-tag'), p).toBe('noindex');
    }
    const head = await go(`${MAIN}/streamer/ABCD2345`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(calls).toEqual(['GET /streamer/', 'GET /uk/streamer/', 'GET /es/streamer/', 'GET /fr/streamer/', 'HEAD /streamer/']);
  });
  it('інші адреси під /streamer/ — звичайна статика', async () => {
    calls.length = 0;
    await go(`${MAIN}/streamer/`);
    await go(`${MAIN}/de/streamer/ABCD2345`);
    await go(`${MAIN}/streamer/ABCD2345/x`);
    expect(calls).toEqual(['GET /streamer/', 'GET /de/streamer/ABCD2345', 'GET /streamer/ABCD2345/x']);
  });
  it('запрошення в обох станах сайту: своя сторінка кожного стану, no-cache', async () => {
    for (const state of ['prefest', 'festive']) {
      resetSiteStateMemory();
      calls.length = 0;
      const res = await go(`${MAIN}/uk/streamer/ABCD2345`, {}, env({ SITE_STATE: { get: async () => state } as unknown as EdgeEnv['SITE_STATE'] }));
      expect(res.status).toBe(200);
      expect(res.headers.get('x-robots-tag')).toBe('noindex');
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(calls).toEqual([state === 'festive' ? 'GET /__fest/uk/streamer/' : 'GET /uk/streamer/']);
    }
    resetSiteStateMemory();
  });
  it('амбасадори: 410 для вкладених, 301 на головну мови для списку', async () => {
    const gone = await go(`${MAIN}/uk/ambassadors/list/kyiv`);
    expect(gone.status).toBe(410);
    expect(await gone.text()).toContain('removed');
    const head = await go(`${MAIN}/ambassadors/list/kyiv`, { method: 'HEAD' });
    expect(head.status).toBe(410);
    expect(await head.text()).toBe('');
    const moved = await go(`${MAIN}/fr/ambassadors/list/`);
    expect(moved.status).toBe(301);
    expect(moved.headers.get('location')).toBe('/fr/');
    expect((await go(`${MAIN}/ambassadors/list/`)).headers.get('location')).toBe('/');
  });
});

describe('edge Worker: X-Robots-Tag', () => {
  it('головний хост: статика й медіа без noindex', async () => {
    expect((await go(`${MAIN}/uk/pass/`)).headers.get('x-robots-tag')).toBeNull();
    expect((await go(`${MAIN}/media/hero/a.mp4`)).headers.get('x-robots-tag')).toBeNull();
    expect((await go(`${MAIN}/uk/ambassadors/list/x`)).headers.get('x-robots-tag')).toBeNull();
  });
  it('будь-який інший хост (дзеркало, workers.dev): noindex на статиці, медіа, 410', async () => {
    for (const host of ['https://rehearsal.time2fest.com', 'https://t2f-prelaunch.x.workers.dev', 'https://www.time2fest.com']) {
      for (const p of ['/uk/pass/', '/media/hero/a.mp4', '/uk/ambassadors/list/x']) {
        expect((await go(`${host}${p}`)).headers.get('x-robots-tag'), `${host}${p}`).toBe('noindex');
      }
    }
  });
  it('MAIN_HOST з env: головним стає саме він', async () => {
    const e = env({ MAIN_HOST: 'example.test' });
    expect((await go('https://example.test/uk/pass/', {}, e)).headers.get('x-robots-tag')).toBeNull();
    expect((await go(`${MAIN}/uk/pass/`, {}, e)).headers.get('x-robots-tag')).toBe('noindex');
  });
  it('середовище test не змінюється: без noindex на статиці', async () => {
    const res = await go('https://test.time2fest.com/uk/pass/', {}, env({ EDGE_ENV: 'test' }));
    expect(res.headers.get('x-robots-tag')).toBeNull();
  });
});

describe('edge Worker: robots.txt дзеркала', () => {
  it('чужий хост — Disallow: / без звернення до статики; головний — файл збірки', async () => {
    calls.length = 0;
    const mirror = await go('https://rehearsal.time2fest.com/robots.txt');
    expect(mirror.status).toBe(200);
    expect(await mirror.text()).toContain('Disallow: /');
    expect(calls).toEqual([]);
    const main = await go(`${MAIN}/robots.txt`);
    expect(await main.text()).toContain('static');
  });
});

describe('edge Worker: лічильник воронки POST /api/step (перенесено з передстарту, 2026-12-22)', () => {
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
  const step = (e: EdgeEnv) =>
    go(
      `${MAIN}/api/step`,
      {
        method: 'POST',
        body: 'c=camp&a=ad1&s=entry',
        headers: { 'user-agent': UA, 'sec-fetch-site': 'same-origin', origin: MAIN, 'content-type': 'text/plain' },
      },
      e,
    );

  it('пише одну точку у FUNNEL і не йде на сервер', async () => {
    const points: unknown[] = [];
    let origin = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      origin += 1;
      return new Response('origin');
    }) as typeof fetch;
    try {
      const res = await step(env({ ORIGIN_URL: 'https://o.example', T2F_EDGE_SECRET: 's', FUNNEL: { writeDataPoint: (p) => void points.push(p) } }));
      expect(res.status).toBe(204);
      expect(points).toEqual([{ blobs: ['camp', 'ad1', 'entry'], doubles: [1], indexes: ['camp'] }]);
      expect(origin).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('гру рахує, а гру з адреси команди - ні (IPv6 - уся домашня мережа /64)', async () => {
    const points: { blobs?: string[] }[] = [];
    const kv = { get: async (k: string) => (k === 'own-nets' ? '203.0.113.7 2001:db8:1:2' : 'prefest') };
    const play = (ip: string, s: string, state: EdgeEnv['SITE_STATE'] = kv) =>
      go(
        `${MAIN}/api/step`,
        { method: 'POST', body: `c=-&a=-&s=${s}`, headers: { 'user-agent': UA, 'sec-fetch-site': 'same-origin', origin: MAIN, 'cf-connecting-ip': ip } },
        env({ SITE_STATE: state, FUNNEL: { writeDataPoint: (p) => void points.push(p) } }),
      );
    for (const ip of ['203.0.113.7', '2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:0db8:0001:0002::1']) expect((await play(ip, 'play-scene')).status).toBe(204);
    expect(points).toEqual([]);
    await play('203.0.113.8', 'play');
    await play('2001:db8:1:3::1', 'play-scene');
    // Реклама рахується, як і раніше; збій KV гру не губить.
    await play('203.0.113.7', 'cta');
    await play('203.0.113.7', 'play-order', { get: () => Promise.reject(new Error('kv')) });
    expect(points.map((p) => p.blobs?.[2])).toEqual(['play', 'play-scene', 'cta', 'play-order']);
    expect(JSON.stringify(points)).not.toContain('203.0.113');
  });

  it('без прив’язки FUNNEL (дзеркало, тести) — 204 без запису', async () => {
    expect((await step(env())).status).toBe(204);
  });
});
