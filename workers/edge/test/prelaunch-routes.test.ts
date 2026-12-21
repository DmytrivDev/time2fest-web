// SPEC-22b M1: поведінка передстартового Worker-а, перенесена в Worker краю (`src/index.ts`): Range 206/416, HEAD,
// календар .ics, чужий графік, 410/301 амбасадорів, noindex поза головним хостом. Запуск у Node зі заглушкою ASSETS.
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import type { EdgeEnv } from '../src/env';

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
