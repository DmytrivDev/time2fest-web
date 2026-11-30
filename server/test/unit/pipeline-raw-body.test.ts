/**
 * SPEC-17 W14 — the `rawBody` route option (AC-14, DR-1): the handler sees the exact bytes (insignificant whitespace
 * and key order kept), nothing is parsed before it, an oversize body is 413 on a `rawBody` row only (other rows keep
 * `validation/invalid-input` 400), and a row with both `rawBody` and `body` is refused when the dispatcher is built.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createMemoryStore } from '../../src/adapters/redis';
import { realClock } from '../../src/clock';
import { createDispatcher, validateMiddleware } from '../../src/endpoints/pipeline';
import type { Deps, RouteRow } from '../../src/endpoints/types';
import { inactiveEdgeGate } from '../../src/platform/edge';

const deps: Deps = {
  env: { class: 'test', vars: {} },
  clock: realClock,
  log: { info: () => {}, warn: () => {}, error: () => {} },
  alarm: { raise: () => {} },
  lockState: { holdsExclusive: () => false },
  redis: createMemoryStore(realClock),
  memory: createMemoryStore(realClock),
  orderStore: { begin: () => Promise.reject(new Error('not used')), finish: async () => {}, abort: async () => {} },
};

const seen: { raw?: Buffer | undefined; body?: unknown }[] = [];
const rawRow: RouteRow = {
  key: 'raw',
  method: 'POST',
  path: '/api/raw',
  public: true,
  sameOriginExempt: true,
  rawBody: true,
  maxBodyBytes: 65_536,
  handler: async (ctx) => {
    seen.push({ raw: ctx.rawBody, body: ctx.body });
    return { ok: true, value: ctx.rawBody?.byteLength ?? -1 };
  },
};
const jsonRow: RouteRow = { key: 'json', method: 'POST', path: '/api/json', sameOriginExempt: true, body: z.object({ a: z.number() }), handler: async () => ({ ok: true, value: 1 }) };

const dispatch = createDispatcher({ routes: [rawRow, jsonRow], middleware: [validateMiddleware], deps, edge: inactiveEdgeGate(realClock) });
const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
  dispatch(new Request(`http://server.test${path}`, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } }));

describe('rawBody route option', () => {
  it('hands the exact bytes to the handler, whitespace and key order kept, no parse', async () => {
    seen.length = 0;
    const text = '{ "b" : 2,\n\t"a":1 ,"u":"\\u00e9é"}  \n';
    const res = await post('/api/raw', text);
    expect(res.status).toBe(200);
    expect(seen[0]!.body).toBeUndefined();
    expect(Buffer.compare(seen[0]!.raw!, Buffer.from(text, 'utf8'))).toBe(0);
  });

  it('accepts a body that is not JSON at all (the handler decides)', async () => {
    seen.length = 0;
    const res = await post('/api/raw', 'not json {');
    expect(res.status).toBe(200);
    expect(seen[0]!.raw!.toString('utf8')).toBe('not json {');
  });

  it('64 KiB passes; 65 KiB → 413 before the handler (declared and streamed)', async () => {
    seen.length = 0;
    expect((await post('/api/raw', 'x'.repeat(65_536))).status).toBe(200);
    const declared = await post('/api/raw', 'x'.repeat(66_560));
    expect(declared.status).toBe(413);
    expect(await declared.json()).toEqual({ ok: false, error: { code: 'validation', reason: 'too-large' } });
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 65; i += 1) c.enqueue(new Uint8Array(1_024).fill(120));
        c.close();
      },
    });
    const streamed = await dispatch(new Request('http://server.test/api/raw', { method: 'POST', body: stream, headers: { 'content-type': 'application/json' }, duplex: 'half' } as RequestInit));
    expect(streamed.status).toBe(413);
    expect(seen).toHaveLength(1);
  });

  it('other rows keep the 400 invalid-input of an oversize body', async () => {
    const res = await post('/api/json', `{"a":${'1'.repeat(17_000)}}`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { reason: string } }).error.reason).toBe('invalid-input');
  });

  it('a row with both rawBody and body is refused at build', () => {
    const both: RouteRow = { ...rawRow, key: 'both', path: '/api/both', body: z.object({}) };
    expect(() => createDispatcher({ routes: [both], middleware: [validateMiddleware], deps, edge: inactiveEdgeGate(realClock) })).toThrow(/rawBody and body/);
  });
});
