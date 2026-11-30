// The prelaunch Worker (`workers/prelaunch/src/index.js`) on `/api/*`: the shared edge proxy against a loopback
// origin stub (SPEC-17 W46, AC-56, EC-15). Runs the Worker module directly in Node with a stub ASSETS binding.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import worker from '../../prelaunch/src/index.js';
import { EDGE_NOW_HEADER } from '../src/proxy';
import { NOT_FOUND_BODY, UNAVAILABLE_BODY } from '../src/responses';
import { sha256, startOriginStub, STUB_COOKIES_BODY, type OriginStub } from './support/originStub';

const SECRET = 'p'.repeat(32); // check-secrets: allow test value
const SITE = 'https://time2fest.com';

let stub: OriginStub;
let assetCalls: string[];

const assets = {
  fetch: async (req: Request) => {
    assetCalls.push(new URL(req.url).pathname);
    return new Response('<!doctype html><title>static</title>', { status: 200, headers: { 'content-type': 'text/html' } });
  },
};

const env = (over: { ORIGIN_URL?: string; T2F_EDGE_SECRET?: string } = {}) => ({ ASSETS: assets, ...over });
const live = () => env({ ORIGIN_URL: stub.url, T2F_EDGE_SECRET: SECRET });

async function expectUnavailable(res: Response) {
  expect(res.status).toBe(503);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(await res.text()).toBe(UNAVAILABLE_BODY);
}

beforeAll(async () => {
  stub = await startOriginStub();
});
afterAll(async () => {
  await stub.close();
});
beforeEach(() => {
  stub.calls.length = 0;
  assetCalls = [];
});

describe('prelaunch Worker /api/* (AC-56)', () => {
  it('Creem webhook: raw body byte-identical, creem-signature untouched, edge headers set, client address headers dropped', async () => {
    const body = new TextEncoder().encode('{"id":"evt_1","eventType":"checkout.completed","object":{"amount":700}}\n  ');
    const signature = 'a'.repeat(64);
    const res = await worker.fetch(
      new Request(`${SITE}/api/webhooks/creem?x=1`, {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'creem-signature': signature,
          'x-forwarded-for': '203.0.113.9',
          'x-t2f-edge': 'forged',
          'cf-connecting-ip': '198.51.100.7',
        },
      }),
      live(),
    );
    expect(res.status).toBe(200);
    await res.arrayBuffer();
    expect(stub.calls).toHaveLength(1);
    const call = stub.calls[0]!;
    expect(call.method).toBe('POST');
    expect(call.url).toBe('/api/webhooks/creem?x=1');
    expect(call.bodySha256).toBe(sha256(body));
    expect(call.bodyBytes).toBe(body.byteLength);
    expect(call.headers['creem-signature']).toBe(signature);
    expect(call.headers['content-type']).toBe('application/json');
    expect(call.headers['x-t2f-edge']).toBe(SECRET);
    expect(call.headers['x-t2f-client']).toBe('198.51.100.7;');
    expect(call.headers['x-forwarded-for']).toBeUndefined();
    expect(Number(call.headers[EDGE_NOW_HEADER])).toBeGreaterThan(0);
    expect(assetCalls).toEqual([]);
  });

  it('origin response passes through untouched (status, cookies, custom header, body)', async () => {
    const res = await worker.fetch(new Request(`${SITE}/api/stub/cookies`), live());
    expect(res.status).toBe(200);
    expect(res.headers.get('x-custom')).toBe('custom-value');
    expect(res.headers.getSetCookie()).toEqual(['a=1; Path=/; HttpOnly', 'b=2; Path=/; Secure']);
    expect(await res.text()).toBe(STUB_COOKIES_BODY);
  });

  it('checkout start and orders are forwarded with method and query', async () => {
    const start = await worker.fetch(new Request(`${SITE}/api/checkout`, { method: 'POST', body: '{}' }), live());
    const orders = await worker.fetch(new Request(`${SITE}/api/orders?open=1`), live());
    await start.arrayBuffer();
    await orders.arrayBuffer();
    expect(stub.calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/checkout', 'GET /api/orders?open=1']);
  });

  it('GET /api/time is the edge clock; a public route goes through the edge handler (S17-10), not straight to the origin', async () => {
    const t = await worker.fetch(new Request(`${SITE}/api/time`), live());
    expect(t.status).toBe(200);
    expect(((await t.json()) as { now: number }).now).toBeGreaterThan(0);
    const site = await worker.fetch(new Request(`${SITE}/api/site/state?x=1`), live());
    await site.arrayBuffer();
    // `servePublic` strips the parameters the route does not allow (the plain proxy would keep `?x=1`).
    expect(stub.calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/site/state']);
  });

  it('no ORIGIN_URL → 503 ApiError unavailable, nothing forwarded (EC-15)', async () => {
    await expectUnavailable(await worker.fetch(new Request(`${SITE}/api/checkout`, { method: 'POST', body: '{}' }), env()));
    await expectUnavailable(await worker.fetch(new Request(`${SITE}/api/me`), env({ T2F_EDGE_SECRET: SECRET })));
    expect(stub.calls).toEqual([]);
  });

  it('no edge secret → 503 (fail closed), nothing forwarded', async () => {
    await expectUnavailable(await worker.fetch(new Request(`${SITE}/api/me`), env({ ORIGIN_URL: stub.url })));
    expect(stub.calls).toEqual([]);
  });

  it('unreachable origin → 503 ApiError unavailable', async () => {
    await expectUnavailable(
      await worker.fetch(new Request(`${SITE}/api/me`), env({ ORIGIN_URL: 'http://127.0.0.1:1', T2F_EDGE_SECRET: SECRET })),
    );
  });

  it('/api itself and WebSocket upgrades → 404, never the origin', async () => {
    const bare = await worker.fetch(new Request(`${SITE}/api`), live());
    expect(bare.status).toBe(404);
    expect(await bare.text()).toBe(NOT_FOUND_BODY);
    const ws = await worker.fetch(new Request(`${SITE}/api/x`, { headers: { upgrade: 'websocket' } }), live());
    expect(ws.status).toBe(404);
    expect(stub.calls).toEqual([]);
  });

  it('static paths are unaffected: ASSETS, never the origin', async () => {
    for (const p of ['/', '/uk/pass/', '/apiary/', '/media/x.png']) {
      const res = await worker.fetch(new Request(`${SITE}${p}`), live());
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    expect(assetCalls).toEqual(['/', '/uk/pass/', '/apiary/', '/media/x.png']);
    expect(stub.calls).toEqual([]);
  });

  it('wrangler.json runs the Worker first for /api and /api/*, keeps the existing paths', async () => {
    const { readFileSync } = await import('node:fs');
    const cfg = JSON.parse(readFileSync(new URL('../../prelaunch/wrangler.json', import.meta.url), 'utf8')) as {
      assets: { run_worker_first: string[] };
    };
    expect(cfg.assets.run_worker_first.slice(0, 3)).toEqual(['/api', '/api/*', '/media/hero/*']);
  });
});
