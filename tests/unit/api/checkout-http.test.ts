/** SPEC-17 AC-2: адаптер `http` домену checkout — підробні fetch і транспорт. */
import { describe, expect, it, vi } from 'vitest';
import type { RealtimeEnvelope } from '@time2fest/contracts';
import { createChannelNames } from '@/lib/api/http/channelNames';
import { createHttpCheckout, ordersPrefixOf } from '@/lib/api/http/checkout';
import { HTTP_DOMAINS } from '@/lib/api/http/domains';
import type { ProfileFetch } from '@/lib/api/http/profile';
import type { RealtimeListener, RealtimeTransport } from '@/lib/api/http/realtime/types';
import { PAY } from './checkout-req';
import { TEST_CHANNELS } from './realtimeChannelsFixture';

const ORDER = { id: 'o1', clientId: 'c1', product: { kind: 'pass' }, status: 'pending', createdAt: 1, updatedAt: 2 };
const GUEST = { user: null, guestId: 'g1', hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
const USER = { ...GUEST, user: { id: 'u1', email: 'a@b.co', via: 'email', signedInAt: 1 } };

type Init = { method: string; body?: string; credentials?: string };
function fakeFetch(handler: (url: string, init: Init) => { status?: number; body: unknown }) {
  const f = vi.fn(async (url: string, init: Init) => {
    const r = handler(url, init);
    const status = r.status ?? 200;
    return { ok: status < 400, status, json: async () => r.body };
  });
  return f as unknown as ProfileFetch & typeof f;
}

function fakeTransport() {
  const channels: string[] = [];
  const listeners = new Map<string, RealtimeListener>();
  const transport: RealtimeTransport = {
    subscribe: (channel, listener) => {
      channels.push(channel);
      listeners.set(channel, listener);
      return () => listeners.delete(channel);
    },
    state: () => 'connected',
    onStateChange: () => () => {},
    renewToken: async () => {},
  };
  return { transport, channels, listeners };
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

const req = { product: { kind: 'pass' as const }, returnPath: '/pass/', clientId: 'c1', ...PAY };

describe('http checkout', () => {
  it('AC-2: checkout is an http domain', () => {
    expect(HTTP_DOMAINS).toContain('checkout');
  });

  it('routes, cookies, no price in the start body', async () => {
    const f = fakeFetch((url) => {
      if (url === '/api/checkout') return { body: { ok: true, value: { order: ORDER, checkoutUrl: 'https://creem.example/pay' } } };
      if (url === '/api/orders/o1') return { body: { ok: true, value: ORDER } };
      if (url === '/api/orders/o1/cancel') return { body: { ok: true, value: { ...ORDER, status: 'cancelled' } } };
      if (url === '/api/me/orders?open=1') return { body: { ok: true, value: [ORDER] } };
      return { status: 404, body: {} };
    });
    const svc = createHttpCheckout({ fetch: f });
    const s = await svc.start(req);
    expect(s).toMatchObject({ ok: true, value: { checkoutUrl: 'https://creem.example/pay' } });
    expect(f.mock.calls[0]![1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(f.mock.calls[0]![1].body!)).not.toHaveProperty('price');
    expect(await svc.status('o1')).toMatchObject({ ok: true, value: { id: 'o1' } });
    expect(await svc.cancel('o1')).toMatchObject({ ok: true, value: { status: 'cancelled' } });
    expect(await svc.open()).toMatchObject({ ok: true, value: [{ id: 'o1' }] });
    expect((svc as { dev?: unknown }).dev).toBeUndefined();
  });

  it('baseUrl prefixes every address', async () => {
    const f = fakeFetch(() => ({ body: { ok: true, value: [] } }));
    await createHttpCheckout({ fetch: f, baseUrl: 'https://time2fest.com' }).open();
    expect(f.mock.calls[0]![0]).toBe('https://time2fest.com/api/me/orders?open=1');
  });

  it('errors keep code and reason; network and bad bodies map', async () => {
    const conflict = createHttpCheckout({ fetch: fakeFetch(() => ({ status: 409, body: { ok: false, error: { code: 'conflict', reason: 'price-changed' } } })) });
    expect(await conflict.start(req)).toEqual({ ok: false, error: { code: 'conflict', reason: 'price-changed' } });
    const down = createHttpCheckout({
      fetch: (async () => {
        throw new Error('x');
      }) as unknown as ProfileFetch,
    });
    expect(await down.status('o1')).toMatchObject({ ok: false, error: { code: 'network' } });
    const bad = createHttpCheckout({ fetch: fakeFetch(() => ({ body: { ok: true, value: { id: 1 } } })) });
    expect(await bad.status('o1')).toMatchObject({ ok: false, error: { code: 'unavailable' } });
  });

  it('ordersPrefixOf derives the orders channel from the server prefix only', () => {
    expect(ordersPrefixOf('user:spec_16_#')).toBe('orders:spec_16_user#');
    expect(ordersPrefixOf('weird')).toBeNull();
  });

  it('subscribe: account order events on the personal orders channel; guest stays on polling', async () => {
    const t = fakeTransport();
    const names = createChannelNames();
    const f = fakeFetch(() => ({ body: { ok: true, value: USER } }));
    const svc = createHttpCheckout({ fetch: f, transport: t.transport, channels: names });
    const seen: string[] = [];
    const off = svc.subscribe((o) => seen.push(o.status));
    await flush();
    expect(t.channels).toEqual([]);
    names.offer(TEST_CHANNELS);
    await flush();
    expect(t.channels).toEqual(['orders:spec_16_user#u1']);
    t.listeners.get('orders:spec_16_user#u1')!.onEvent({ type: 'order', id: 'o1', data: { type: 'order', order: { ...ORDER, status: 'paid' } } } as unknown as RealtimeEnvelope);
    t.listeners.get('orders:spec_16_user#u1')!.onEvent({ type: 'order', id: 'o2', data: { type: 'order', order: { id: 1 } } } as unknown as RealtimeEnvelope);
    expect(seen).toEqual(['paid']);
    off();
    expect(t.listeners.size).toBe(0);

    const g = fakeTransport();
    const gn = createChannelNames();
    gn.offer(TEST_CHANNELS);
    const guest = createHttpCheckout({ fetch: fakeFetch(() => ({ body: { ok: true, value: GUEST } })), transport: g.transport, channels: gn });
    guest.subscribe(() => {});
    await flush();
    expect(g.channels).toEqual([]);
  });
});
