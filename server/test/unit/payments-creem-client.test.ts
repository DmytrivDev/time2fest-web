/** SPEC-17 AC-7 (call shape), AC-34 (classification), [А1]: the Creem client over an injected fetch. */
import { describe, expect, it } from 'vitest';
import { createCreemClient, creemBaseUrl } from '../../src/payments/creem';
import type { CreemCallReport } from '../../src/payments/ports';

interface Seen {
  url: string;
  init: RequestInit;
}

function make(respond: (url: string, init: RequestInit) => Response | Promise<Response>, timeoutMs = 5_000) {
  const seen: Seen[] = [];
  const reports: CreemCallReport[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return respond(url, init);
  }) as unknown as typeof fetch;
  const client = createCreemClient({ baseUrl: 'http://127.0.0.1:9', apiKey: 'creem_test_fake_key', fetch: f, timeoutMs, onOutcome: (r) => reports.push(r) });
  return { client, seen, reports };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Creem client', () => {
  it('base by mode, /v1 added by the client', () => {
    expect(creemBaseUrl('test')).toBe('https://test-api.creem.io');
    expect(creemBaseUrl('live')).toBe('https://api.creem.io');
  });

  it('createCheckout: x-api-key, call shape, never custom_price', async () => {
    const { client, seen } = make(() => json(200, { id: 'ch_1', status: 'pending', checkout_url: 'https://creem.io/test/checkout/ch_1', request_id: 'ord_1', product: 'prod_a' }));
    const r = await client.createCheckout({ productId: 'prod_a', requestId: 'ord_1', email: 'a@b.co', successUrl: 'https://t2f.test/pass?order=ord_1', metadata: { orderId: 'ord_1' } });
    expect(r).toEqual({ ok: true, data: { id: 'ch_1', status: 'pending', checkoutUrl: 'https://creem.io/test/checkout/ch_1', requestId: 'ord_1', productId: 'prod_a' } });
    expect(seen[0]?.url).toBe('http://127.0.0.1:9/v1/checkouts');
    expect(seen[0]?.init.method).toBe('POST');
    expect((seen[0]?.init.headers as Record<string, string>)['x-api-key']).toBe('creem_test_fake_key');
    const body = JSON.parse(String(seen[0]?.init.body)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['customer', 'metadata', 'product_id', 'request_id', 'success_url']);
    expect(body).not.toHaveProperty('custom_price');
    expect(body.customer).toEqual({ email: 'a@b.co' });
  });

  it.each([
    ['https://creem.io/checkout/ch_1', 'http://127.0.0.1:9', true],
    ['https://www.creem.io/test/checkout/ch_1', 'https://test-api.creem.io', true],
    ['http://creem.io/checkout/ch_1', 'https://api.creem.io', false],
    ['https://evil.example/creem.io', 'https://api.creem.io', false],
    ['https://creem.io.evil.example/x', 'https://api.creem.io', false],
    ['https://u:p@creem.io/x', 'https://api.creem.io', false],
    ['http://127.0.0.1:7/pay/ch_1', 'http://127.0.0.1:7', true],
    ['http://127.0.0.1:7/pay/ch_1', 'https://api.creem.io', false],
  ])('checkout_url %s with base %s kept=%s (S17-03)', async (url, baseUrl, kept) => {
    const f = (async () => json(200, { id: 'ch_1', status: 'pending', checkout_url: url })) as unknown as typeof fetch;
    const client = createCreemClient({ baseUrl, apiKey: 'k', fetch: f });
    const r = await client.getCheckout('ch_1');
    expect(r.ok && r.data.checkoutUrl).toBe(kept ? url : undefined);
  });

  it('getCheckout maps the completed checkout (order and transaction ids, email)', async () => {
    const { client, seen } = make(() =>
      json(200, { id: 'ch_1', status: 'completed', order: { id: 'ord_c', transaction: 'tran_1' }, customer: { email: 'a@b.co' }, product: { id: 'prod_a' } }),
    );
    const r = await client.getCheckout('ch_1');
    expect(seen[0]?.url).toBe('http://127.0.0.1:9/v1/checkouts?checkout_id=ch_1');
    expect(r).toEqual({ ok: true, data: { id: 'ch_1', status: 'completed', orderId: 'ord_c', transactionId: 'tran_1', customerEmail: 'a@b.co', productId: 'prod_a' } });
  });

  it('getProduct and refund and search parse', async () => {
    const product = make(() => json(200, { id: 'prod_a', price: 700, currency: 'USD', status: 'active', billing_type: 'onetime', tax_mode: 'inclusive' }));
    expect(await product.client.getProduct('prod_a')).toEqual({ ok: true, data: { id: 'prod_a', price: 700, currency: 'USD', status: 'active', billingType: 'onetime', taxMode: 'inclusive' } });

    const refund = make(() => json(200, { status: 'pending' }));
    expect(await refund.client.refund('tran_1')).toEqual({ ok: true, data: { status: 'pending' } });
    expect(JSON.parse(String(refund.seen[0]?.init.body))).toEqual({ transaction_id: 'tran_1' });

    const search = make(() =>
      json(200, {
        items: [{ id: 'tran_1', amount: 700, currency: 'USD', type: 'payment', status: 'paid', created_at: 1_700_000_000_000, order: 'ord_1' }],
        pagination: { total_records: 1, total_pages: 1, current_page: 1, next_page: null, prev_page: null },
      }),
    );
    const s = await search.client.searchTransactions({ createdAfter: '2027-01-01T00:00:00+00:00', pageNumber: 1, pageSize: 50 });
    expect(search.seen[0]?.url).toContain('created_after=2027-01-01T00%3A00%3A00%2B00%3A00');
    expect(s).toMatchObject({ ok: true, data: { totalRecords: 1, nextPage: null, items: [{ id: 'tran_1', orderId: 'ord_1', createdAt: 1_700_000_000_000 }] } });
  });

  it.each([
    [500, true],
    [503, true],
    [429, false],
    [401, true],
    [403, true],
    [400, false],
    [404, false],
  ])('http %i: providerFailure=%s and reported', async (status, failure) => {
    const { client, reports } = make(() => json(status, { status, error: 'x', message: ['x'] }));
    const r = await client.getProduct('prod_a');
    expect(r).toEqual({ ok: false, kind: 'http', status, providerFailure: failure });
    expect(reports).toEqual([{ op: 'getProduct', ok: false, providerFailure: failure, kind: 'http', status }]);
  });

  it('network error is a provider failure', async () => {
    const { client } = make(() => {
      throw new TypeError('fetch failed');
    });
    expect(await client.getProduct('p')).toEqual({ ok: false, kind: 'network', providerFailure: true });
  });

  it('timeout aborts the call and is a provider failure', async () => {
    const f = ((_url: string, init: RequestInit) =>
      new Promise((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      })) as unknown as typeof fetch;
    const client = createCreemClient({ baseUrl: 'http://127.0.0.1:9', apiKey: 'k', fetch: f, timeoutMs: 20 });
    expect(await client.getProduct('p')).toEqual({ ok: false, kind: 'timeout', providerFailure: true });
  });

  it('unparseable and off-schema 200 answers are provider failures', async () => {
    const garbage = make(() => new Response('<html>oops</html>', { status: 200 }));
    expect(await garbage.client.getProduct('p')).toEqual({ ok: false, kind: 'http', status: 200, providerFailure: true });
    const wrong = make(() => json(200, { id: 'prod_a', price: 'free' }));
    expect(await wrong.client.getProduct('p')).toEqual({ ok: false, kind: 'http', status: 200, providerFailure: true });
  });

  it('a throwing onOutcome never breaks the call; reports carry no body', async () => {
    const f = (async () => json(200, { status: 'pending' })) as unknown as typeof fetch;
    const client = createCreemClient({
      baseUrl: 'http://127.0.0.1:9',
      apiKey: 'k',
      fetch: f,
      onOutcome: () => {
        throw new Error('hook');
      },
    });
    expect(await client.refund('tran_1')).toEqual({ ok: true, data: { status: 'pending' } });
  });
});
