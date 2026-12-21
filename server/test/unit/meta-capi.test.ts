/** Meta Conversions API `Purchase` (2026-12-21): payload, consent row, live-only, token, fire-and-forget failures. */
import { describe, expect, it, vi } from 'vitest';
import { META_EVENTS_URL, createMetaCapi, purchasePayload, sha256Hex, storeMarketing, type MetaCapiDeps } from '../../src/payments/metaCapi';
import type { OrderRow } from '../../src/payments/store';
import type { RightsDb } from '../../src/rights/ports';

const NOW = 1_766_300_000_000;

const order = (patch: Partial<OrderRow> = {}): OrderRow =>
  ({
    id: '0dcab7e7-393b-4b37-9757-ba3f0fe39f37',
    email: 'Buyer@Example.com',
    providerEmail: null,
    priceCents: 700,
    currency: 'USD',
    paidAmountCents: 700,
    paidCurrency: 'USD',
    creemOrderId: 'ord_123',
    creemCheckoutId: 'ch_456',
    returnPath: '/uk/pass',
    paidAt: NOW - 5_000,
    updatedAt: NOW,
    ...patch,
  }) as OrderRow;

/** A fake rights pool: the consent row is returned by the `DELETE … RETURNING` of its order. */
function fakeDb(row: { fbp: string | null; fbc: string | null; user_agent: string | null } | null) {
  const calls: { text: string; values: readonly unknown[] }[] = [];
  const db = {
    async query(text: string, values: readonly unknown[] = []) {
      calls.push({ text, values });
      if (/RETURNING/.test(text)) return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      return { rows: [], rowCount: 0 };
    },
    async tx<T>(fn: (q: unknown) => Promise<T>) {
      return fn(db);
    },
  };
  return { db: db as unknown as RightsDb, calls };
}

const consentRow = { fbp: 'fb.1.1766300000000.123456789', fbc: 'fb.1.1766300000000.IwAR0abc', user_agent: 'Mozilla/5.0 Test' };

function setup(over: Partial<MetaCapiDeps> & { row?: typeof consentRow | null } = {}) {
  const { db, calls } = fakeDb(over.row === undefined ? consentRow : over.row);
  const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
  const log = { info: vi.fn(), warn: vi.fn() };
  const capi = createMetaCapi({
    db: async () => db,
    now: () => NOW,
    live: () => true,
    token: () => 'TOKEN-SECRET',
    testEventCode: () => undefined,
    fetch: fetch as unknown as typeof globalThis.fetch,
    log,
    ...over,
  });
  return { capi, fetch, log, calls };
}

describe('purchasePayload', () => {
  it('Purchase with event id, value, hashed email only, ua/fbp/fbc', () => {
    const p = purchasePayload(order(), { fbp: consentRow.fbp, fbc: consentRow.fbc, userAgent: consentRow.user_agent }) as { data: Record<string, unknown>[] };
    const e = p.data[0]!;
    expect(e).toMatchObject({
      event_name: 'Purchase',
      event_time: Math.floor((NOW - 5_000) / 1000),
      event_id: 'ord_123',
      action_source: 'website',
      event_source_url: 'https://time2fest.com/uk/pass',
      custom_data: { value: 7, currency: 'USD' },
    });
    expect(e.user_data).toEqual({ em: [sha256Hex('buyer@example.com')], client_user_agent: 'Mozilla/5.0 Test', fbp: consentRow.fbp, fbc: consentRow.fbc });
    expect(JSON.stringify(p)).not.toMatch(/example\.com/i);
    expect(p).not.toHaveProperty('test_event_code');
  });

  it('falls back to the checkout id, then our id; adds the test event code', () => {
    const none = { fbp: null, fbc: null, userAgent: null };
    const a = purchasePayload(order({ creemOrderId: null }), none, 'TEST1') as { data: { event_id: string; user_data: object }[]; test_event_code?: string };
    expect(a.data[0]!.event_id).toBe('ch_456');
    expect(a.test_event_code).toBe('TEST1');
    const b = purchasePayload(order({ creemOrderId: null, creemCheckoutId: null, email: null }), none) as { data: { event_id: string; user_data: object }[] };
    expect(b.data[0]!.event_id).toBe('0dcab7e7-393b-4b37-9757-ba3f0fe39f37');
    expect(b.data[0]!.user_data).toEqual({});
  });
});

describe('createMetaCapi', () => {
  it('sends with consent in live mode: token in the body, never in the URL', async () => {
    const { capi, fetch, log, calls } = setup({ testEventCode: () => 'TEST9' });
    await capi.onPaid(order());
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(META_EVENTS_URL);
    expect(url).not.toContain('TOKEN');
    const body = JSON.parse(String(init.body));
    expect(body.access_token).toBe('TOKEN-SECRET');
    expect(body.test_event_code).toBe('TEST9');
    expect(body.data[0].event_name).toBe('Purchase');
    // The consent row is taken (deleted) with the send; old rows are pruned.
    expect(calls.some((c) => /DELETE FROM order_marketing WHERE order_id/.test(c.text))).toBe(true);
    expect(calls.some((c) => /created_at < \$1/.test(c.text))).toBe(true);
    expect(JSON.stringify(log.info.mock.calls)).not.toContain('TOKEN-SECRET');
  });

  it('no consent row → nothing sent', async () => {
    const { capi, fetch } = setup({ row: null });
    await capi.onPaid(order());
    expect(fetch).not.toHaveBeenCalled();
  });

  it('test mode → nothing sent, consent row untouched', async () => {
    const { capi, fetch, calls } = setup({ live: () => false });
    await capi.onPaid(order());
    expect(fetch).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it('no token → nothing sent, logged once', async () => {
    const { capi, fetch, log } = setup({ token: () => undefined });
    await capi.onPaid(order());
    await capi.onPaid(order());
    expect(fetch).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith({ event: 'meta-capi', result: 'no-token' });
  });

  it('network failure and HTTP errors never throw and never log the token', async () => {
    const failing = setup({ fetch: (async () => { throw new Error('boom TOKEN-SECRET'); }) as unknown as typeof globalThis.fetch });
    await expect(failing.capi.onPaid(order())).resolves.toBeUndefined();
    expect(failing.log.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(failing.log.warn.mock.calls)).not.toContain('TOKEN');
    const bad = setup({ fetch: (async () => new Response('{"error":{}}', { status: 400 })) as unknown as typeof globalThis.fetch });
    await bad.capi.onPaid(order());
    expect(bad.log.warn).toHaveBeenCalledWith(expect.objectContaining({ result: 'http-error', status: 400 }));
  });

  it('a hanging request is aborted by the timeout', async () => {
    const hang = (async (_u: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as unknown as typeof globalThis.fetch;
    const { capi, log } = setup({ fetch: hang, timeoutMs: 20 });
    await capi.onPaid(order());
    expect(log.warn).toHaveBeenCalledWith(expect.objectContaining({ result: 'failed', error: 'AbortError' }));
  });
});

describe('storeMarketing', () => {
  it('writes the consent row with a bounded user agent', async () => {
    const { db, calls } = fakeDb(null);
    await storeMarketing(db, 'o1', { fbp: consentRow.fbp }, 'x'.repeat(900), NOW);
    expect(calls[0]!.text).toMatch(/INSERT INTO order_marketing/);
    expect(calls[0]!.values).toEqual(['o1', consentRow.fbp, null, 'x'.repeat(512), NOW]);
  });
});
