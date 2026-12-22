// Налаштування хоста (один пакет на дзеркало й time2fest.com, 2026-12-22): Worker дописує `window.__T2F_HOST__` у кожну
// HTML-сторінку пакета, а на закритому хості — `<meta name="robots" content="noindex">` і `X-Robots-Tag`. Значення — vars
// env-а у `wrangler.json`. Запуск у Node: без HTMLRewriter (перетворення текстом); гілка HTMLRewriter — з підставним класом.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import type { EdgeEnv } from '../src/env';
import { HOST_GLOBAL, NOINDEX_META, hostSettings, injectHost, rewriteHtmlText } from '../src/hostConfig';
import { resetSiteStateMemory, type StateKv } from '../src/siteState';

const PAGE =
  '<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/><meta name="robots" content="index, follow"/>' +
  '<meta name="googlebot" content="index"/><title>T</title></head><body>x</body></html>';
const FILES: Record<string, { body: string; type: string }> = {
  '/': { body: PAGE, type: 'text/html; charset=utf-8' },
  '/__fest/': { body: PAGE.replace('x</body>', 'fest</body>'), type: 'text/html; charset=utf-8' },
  '/__fest/pass/index.txt': { body: 'rsc', type: 'text/x-component' },
  '/package-id.json': { body: '{"commit":"c","sha256":"h"}', type: 'application/json' },
  '/_next/static/a.js': { body: 'js', type: 'application/javascript' },
};
const ASSETS = {
  fetch: async (req: Request) => {
    const f = FILES[new URL(req.url).pathname];
    if (!f) return new Response('nf', { status: 404, headers: { 'content-type': 'text/html' } });
    return new Response(f.body, { status: 200, headers: { 'content-type': f.type, etag: '"abc"', 'cache-control': 'public, max-age=0' } });
  },
};
const kv = (v: string): StateKv => ({ get: async () => v });

type Vars = { HOST_CLASS?: string; REALTIME_URL?: string; SITE_INDEXABLE?: string; EDGE_ENV: EdgeEnv['EDGE_ENV'] };
const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'wrangler.json'), 'utf8')) as {
  env: Record<string, { vars: Vars }>;
};
const envOf = (name: 'rehearsal' | 'production', state = 'prefest'): EdgeEnv => ({
  ...config.env[name]!.vars,
  ASSETS,
  SITE_STATE: kv(state),
});
const ctx = { waitUntil: () => undefined };
const go = (url: string, e: EdgeEnv) => worker.fetch(new Request(url), e, ctx);

/** Значення, яке сторінка отримає у `window.__T2F_HOST__`. */
function hostOf(html: string): unknown {
  const m = new RegExp(`<script>window\\.${HOST_GLOBAL}=(\\{.*?\\})</script>`).exec(html);
  return m ? JSON.parse(m[1]!) : undefined;
}

afterEach(() => resetSiteStateMemory());

describe('wrangler.json: налаштування хостів — vars, а не збірка', () => {
  it('rehearsal: клас rehearsal, realtime rt-rehearsal, закритий; production: клас production, rt, відкритий', () => {
    expect(config.env.rehearsal!.vars).toMatchObject({
      HOST_CLASS: 'rehearsal',
      REALTIME_URL: 'wss://rt-rehearsal.time2fest.com/connection/websocket',
      SITE_INDEXABLE: '0',
    });
    expect(config.env.production!.vars).toMatchObject({
      HOST_CLASS: 'production',
      REALTIME_URL: 'wss://rt.time2fest.com/connection/websocket',
      SITE_INDEXABLE: '1',
    });
  });
});

describe('вставка в сторінки', () => {
  it('production, time2fest.com: скрипт хоста першим у <head>, robots сторінки не чіпаємо, без X-Robots-Tag', async () => {
    const res = await go('https://time2fest.com/', envOf('production'));
    const html = await res.text();
    expect(hostOf(html)).toEqual({ class: 'production', realtimeUrl: 'wss://rt.time2fest.com/connection/websocket', indexable: true });
    expect(html.indexOf('<script>window.')).toBe(html.indexOf('<head>') + '<head>'.length);
    expect(html).toContain('<meta name="robots" content="index, follow"/>');
    expect(html).not.toContain(NOINDEX_META);
    expect(res.headers.get('x-robots-tag')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('etag')).toBeNull();
  });

  it('rehearsal: свій клас і realtime, noindex у <meta> (robots і googlebot сторінки прибрано) і в заголовку', async () => {
    const res = await go('https://rehearsal.time2fest.com/', envOf('rehearsal', 'festive'));
    const html = await res.text();
    expect(html).toContain('fest</body>');
    expect(hostOf(html)).toEqual({
      class: 'rehearsal',
      realtimeUrl: 'wss://rt-rehearsal.time2fest.com/connection/websocket',
      indexable: false,
    });
    expect(html).toContain(NOINDEX_META);
    expect(html).not.toMatch(/content="index/);
    expect(html.match(/name="robots"/g)).toHaveLength(1);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('технічна адреса production-Worker-а (не головний хост) — закрита, навіть із SITE_INDEXABLE=1', async () => {
    const res = await go('https://t2f-prelaunch.example.workers.dev/', envOf('production'));
    const html = await res.text();
    expect((hostOf(html) as { indexable: boolean }).indexable).toBe(false);
    expect(html).toContain(NOINDEX_META);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('RSC, скрипти й інша статика — без змін', async () => {
    const rsc = await go('https://rehearsal.time2fest.com/pass/index.txt', envOf('rehearsal', 'festive'));
    expect(await rsc.text()).toBe('rsc');
    const js = await go('https://time2fest.com/_next/static/a.js', envOf('production'));
    expect(await js.text()).toBe('js');
  });

  it('/package-id.json: файл пакета як є, з no-store, на обох хостах', async () => {
    for (const [url, name] of [
      ['https://time2fest.com/package-id.json', 'production'],
      ['https://rehearsal.time2fest.com/package-id.json', 'rehearsal'],
    ] as const) {
      const res = await go(url, envOf(name, 'festive'));
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ commit: 'c', sha256: 'h' });
    }
  });

  it('env без HOST_CLASS — сторінки без вставки', async () => {
    const e: EdgeEnv = { EDGE_ENV: 'production', ASSETS, SITE_STATE: kv('prefest') };
    expect(await (await go('https://time2fest.com/', e)).text()).toBe(PAGE);
  });
});

describe('hostSettings і перетворення', () => {
  const url = new URL('https://time2fest.com/');
  it('погана адреса realtime — без realtime; невідомий клас — без вставки', () => {
    expect(hostSettings({ HOST_CLASS: 'production', REALTIME_URL: 'https://x', SITE_INDEXABLE: '1' }, url)?.realtimeUrl).toBeNull();
    expect(hostSettings({ HOST_CLASS: 'production', REALTIME_URL: 'wss://a"><script>', SITE_INDEXABLE: '1' }, url)?.realtimeUrl).toBeNull();
    expect(hostSettings({ HOST_CLASS: 'staging' }, url)).toBeNull();
    expect(hostSettings({ HOST_CLASS: 'production' }, url)).toEqual({ hostClass: 'production', realtimeUrl: null, indexable: false });
  });

  it('сторінка без <head> лишається як є (крім robots на закритому хості)', () => {
    const host = { hostClass: 'rehearsal' as const, realtimeUrl: null, indexable: false };
    expect(rewriteHtmlText('<p>x</p>', host)).toBe('<p>x</p>');
  });

  it('гілка HTMLRewriter: прибирає robots на закритому хості й вставляє в <head> один раз', async () => {
    const calls: string[] = [];
    class FakeRewriter {
      on(selector: string, h: { element(el: { prepend(c: string, o?: { html?: boolean }): void; remove(): void }): void }) {
        calls.push(selector);
        h.element({ prepend: (c, o) => calls.push(`prepend ${o?.html ? 'html' : 'text'} ${c.slice(0, 20)}`), remove: () => calls.push('remove') });
        return this;
      }
      transform(res: Response) {
        return res;
      }
    }
    const res = new Response(PAGE, { headers: { 'content-type': 'text/html', etag: '"x"' } });
    const out = await injectHost(res, { hostClass: 'rehearsal', realtimeUrl: null, indexable: false }, FakeRewriter);
    expect(calls).toEqual(['meta[name="robots"], meta[name="googlebot"]', 'remove', 'head', `prepend html ${NOINDEX_META.slice(0, 20)}`]);
    expect(out.headers.get('etag')).toBeNull();
    calls.length = 0;
    await injectHost(new Response(PAGE), { hostClass: 'production', realtimeUrl: null, indexable: true }, FakeRewriter);
    expect(calls).toEqual(['head', 'prepend html <script>window.__T2F']);
  });
});
