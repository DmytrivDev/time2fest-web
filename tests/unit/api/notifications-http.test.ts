/** SPEC-19 AC-2, AC-8: адаптер `http` домену notifications — підробні fetch і транспорт. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeEnvelope } from '@time2fest/contracts';
import { createChannelNames } from '@/lib/api/http/channelNames';
import { HTTP_DOMAINS } from '@/lib/api/http/domains';
import { createHttpNotifications, notifPrefixOf } from '@/lib/api/http/notifications';
import type { ProfileFetch } from '@/lib/api/http/profile';
import type { RealtimeListener, RealtimeTransport } from '@/lib/api/http/realtime/types';
import { applyNotifEvent, DEFAULT_NOTIF_SETTINGS, type Notif, type NotifEvent } from '@/lib/api/contracts/notifications';
import { TEST_CHANNELS } from './realtimeChannelsFixture';

const STAMP: Notif = { id: 'stamp:2027:e1', kind: 'stamp', params: { eventId: 'e1', flagCode: 'JP' }, href: '/passport/', createdAt: 5, read: false };
const PAY: Notif = { id: 'pay:2027:o1:paid', kind: 'pay', params: { change: 'paid', orderId: 'o1' }, href: '/account/', createdAt: 6, read: false };
const GUEST = { user: null, guestId: 'g1', hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
const USER = { ...GUEST, user: { id: 'u1', email: 'a@b.co', via: 'email', signedInAt: 1 } };

type Init = { method: string; body?: string; credentials?: string };
function fakeFetch(handler: (url: string, init: Init) => { status?: number; body?: unknown }) {
  const f = vi.fn(async (url: string, init: Init) => {
    const r = handler(url, init);
    const status = r.status ?? 200;
    return {
      ok: status < 400,
      status,
      json: async () => {
        if (r.body === undefined) throw new Error('no body');
        return r.body;
      },
    };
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

const env = (data: unknown): RealtimeEnvelope => ({ type: 'added', id: 'x1', data }) as RealtimeEnvelope;

afterEach(() => vi.useRealTimers());

describe('http notifications', () => {
  it('AC-2: notifications is an http domain; prefix maps user:<p># to notif:<p>user#', () => {
    expect(HTTP_DOMAINS).toContain('notifications');
    expect(notifPrefixOf('user:spec_16_#')).toBe('notif:spec_16_user#');
    expect(notifPrefixOf('weird')).toBeNull();
  });

  it('list, markRead (ids / all, 204), getSettings, updateSettings: routes, cookies, bodies', async () => {
    const f = fakeFetch((url, init) => {
      if (url === '/api/me/notifications?v=2') return { body: { ok: true, value: { items: [PAY, STAMP] } } };
      if (url === '/api/me/notifications/read') return { status: 204 };
      if (url === '/api/me/notification-settings?v=2' && init.method === 'GET') return { body: { ok: true, value: DEFAULT_NOTIF_SETTINGS } };
      if (url === '/api/me/notification-settings?v=2' && init.method === 'PATCH') return { body: { ok: true, value: { ...DEFAULT_NOTIF_SETTINGS, enabled: false } } };
      return { status: 404, body: {} };
    });
    const svc = createHttpNotifications({ fetch: f });
    expect(await svc.list()).toEqual({ ok: true, value: [PAY, STAMP] });
    expect(await svc.markRead({ ids: ['a', 'b'] })).toEqual({ ok: true, value: undefined });
    expect(await svc.markRead('all')).toEqual({ ok: true, value: undefined });
    expect(await svc.getSettings()).toEqual({ ok: true, value: DEFAULT_NOTIF_SETTINGS });
    const upd = await svc.updateSettings({ enabled: false });
    expect(upd.ok && upd.value.enabled).toBe(false);

    const calls = f.mock.calls.map(([u, i]) => [u, i.method, i.body]);
    expect(calls).toEqual([
      ['/api/me/notifications?v=2', 'GET', undefined],
      ['/api/me/notifications/read', 'POST', JSON.stringify({ ids: ['a', 'b'] })],
      ['/api/me/notifications/read', 'POST', JSON.stringify({ all: true })],
      ['/api/me/notification-settings?v=2', 'GET', undefined],
      ['/api/me/notification-settings?v=2', 'PATCH', JSON.stringify({ enabled: false })],
    ]);
    expect(f.mock.calls.every(([, i]) => i.credentials === 'include')).toBe(true);
  });

  it('SPEC-21b: an older server answers without the stream switches: they take their defaults', async () => {
    const kinds = { live: true, stamp: false, reply: true, goal: true, streak: true };
    const svc = createHttpNotifications({ fetch: fakeFetch(() => ({ body: { ok: true, value: { enabled: true, kinds } } })) });
    expect(await svc.getSettings()).toEqual({ ok: true, value: { enabled: true, kinds: { ...kinds, streamMain: true, streamTv: true, streamWebcam: false } } });
  });

  it('error mapping: 429, 400, network, malformed body', async () => {
    const mk = (r: { status?: number; body?: unknown }) => createHttpNotifications({ fetch: fakeFetch(() => r) });
    expect(await mk({ status: 429, body: { ok: false, error: { code: 'rate_limited', retryAfterMs: 2000 } } }).markRead('all')).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    expect(await mk({ status: 400, body: { ok: false, error: { code: 'validation', reason: 'invalid-input' } } }).updateSettings({ enabled: true })).toMatchObject({ ok: false, error: { code: 'validation' } });
    const down = createHttpNotifications({ fetch: (async () => Promise.reject(new Error('x'))) as unknown as ProfileFetch });
    expect(await down.list()).toMatchObject({ ok: false, error: { code: 'network' } });
    expect(await mk({ body: { ok: true, value: { items: [{ id: 1 }] } } }).list()).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await mk({ body: { ok: true, value: { enabled: true, kinds: { pay: true } } } }).getSettings()).toMatchObject({ ok: false });
  });

  it('subscribe: personal channel notif:<p>user#<subject>; added|read|settings|snapshot reach the listener, junk is dropped', async () => {
    const t = fakeTransport();
    const names = createChannelNames();
    const f = fakeFetch((url) => {
      if (url === '/api/auth/get-session') return { body: { ok: true, value: USER } };
      if (url === '/api/me/notifications?v=2') return { body: { ok: true, value: { items: [STAMP] } } };
      return { body: { ok: true, value: DEFAULT_NOTIF_SETTINGS } };
    });
    const svc = createHttpNotifications({ fetch: f, transport: t.transport, channels: names });
    const seen: NotifEvent[] = [];
    const off = svc.subscribe((e) => seen.push(e));
    await flush();
    expect(t.channels).toEqual([]); // names not known yet
    names.offer(TEST_CHANNELS);
    await flush();
    expect(t.channels).toEqual(['notif:spec_16_user#u1']);
    seen.length = 0;

    const l = t.listeners.get('notif:spec_16_user#u1')!;
    l.onEvent(env({ type: 'added', item: PAY }));
    l.onEvent(env({ type: 'read', target: { ids: [PAY.id] } }));
    l.onEvent(env({ type: 'read', target: 'all' }));
    l.onEvent(env({ type: 'settings', settings: { ...DEFAULT_NOTIF_SETTINGS, enabled: false } }));
    l.onEvent(env({ type: 'snapshot', items: [STAMP] }));
    l.onEvent(env({ type: 'added', item: { id: 1 } }));
    l.onEvent(env({ type: 'nonsense' }));
    expect(seen.map((e) => e.type)).toEqual(['added', 'read', 'read', 'settings', 'snapshot']);

    // reconnect without history → full re-read as snapshot + settings
    seen.length = 0;
    l.onResync?.();
    await flush();
    expect(seen.map((e) => e.type).sort()).toEqual(['settings', 'snapshot']);

    off();
    expect(t.listeners.size).toBe(0);
  });

  /** Two items of one midnight; the list the server gathers before the second one is stored answers late. */
  function midnight() {
    const FR: Notif = { id: 'stamp:2027:fr', kind: 'stamp', params: { eventId: 'fr', flagCode: 'FR' }, href: '/passport/', createdAt: 20, read: false };
    const NE: Notif = { ...FR, id: 'stamp:2027:ne', params: { eventId: 'ne', flagCode: 'NE' }, createdAt: 21 };
    const t = fakeTransport();
    const names = createChannelNames();
    names.offer(TEST_CHANNELS);
    const server = { items: [FR] as unknown[], hold: null as Promise<void> | null };
    const f = vi.fn(async (url: string) => {
      const items = [...server.items];
      if (url.startsWith('/api/me/notifications') && server.hold) await server.hold;
      const value = url === '/api/auth/get-session' ? USER : url.startsWith('/api/me/notifications') ? { items } : DEFAULT_NOTIF_SETTINGS;
      return { ok: true, status: 200, json: async () => ({ ok: true, value }) };
    }) as unknown as ProfileFetch;
    const svc = createHttpNotifications({ fetch: f, transport: t.transport, channels: names });
    let list: readonly Notif[] = [];
    const start = async () => {
      svc.subscribe((e) => (list = applyNotifEvent(list, e)));
      await flush();
    };
    return { FR, NE, server, svc, start, listener: () => t.listeners.get('notif:spec_16_user#u1')!, ids: () => list.map((x) => x.id) };
  }

  it('owner 2026-12-27: an item that arrives while the list is being read is not wiped by that older list', async () => {
    const m = midnight();
    await m.start();
    let release = () => {};
    m.server.hold = new Promise((r) => (release = r));
    window.dispatchEvent(new Event('focus'));
    const read = m.svc.list();
    await flush();
    m.listener().onEvent(env({ type: 'added', item: m.NE }));
    release();
    await flush();
    expect(m.ids()).toEqual([m.NE.id, m.FR.id]);
    const res = await read;
    expect(res.ok && res.value.map((x) => x.id)).toEqual([m.NE.id, m.FR.id]);
  });

  it('owner 2026-12-27: what was created between the first read and the subscription is read once the channel is on', async () => {
    const m = midnight();
    await m.start();
    m.server.items = [m.NE, m.FR];
    m.listener().onSubscribed?.();
    await flush();
    expect(m.ids()).toEqual([m.NE.id, m.FR.id]);
  });

  it('one item the site does not understand does not hide the rest of the list', async () => {
    const m = midnight();
    m.server.items = [m.NE, { ...m.FR, id: 'odd', kind: 'live', params: { eventId: 'x', flagCode: 'IT', midnight: 1, stream: { class: 'tv', city: { uk: 'Рим', en: 'Rome', es: null, fr: null } } } }, m.FR];
    const res = await m.svc.list();
    expect(res.ok && res.value.map((x) => x.id)).toEqual([m.NE.id, m.FR.id]);
  });

  it('subscribe: a guest subject also gets its channel', async () => {
    const t = fakeTransport();
    const names = createChannelNames();
    names.offer(TEST_CHANNELS);
    const f = fakeFetch((url) => (url === '/api/auth/get-session' ? { body: { ok: true, value: GUEST } } : { body: { ok: true, value: { items: [] } } }));
    createHttpNotifications({ fetch: f, transport: t.transport, channels: names }).subscribe(() => {});
    await flush();
    expect(t.channels).toEqual(['notif:spec_16_user#g1']);
  });

  it('no transport: re-reads on subscribe, on focus and every 60 s while subscribed; stops after unsubscribe', async () => {
    vi.useFakeTimers();
    const f = fakeFetch((url) => (url === '/api/me/notifications?v=2' ? { body: { ok: true, value: { items: [STAMP] } } } : { body: { ok: true, value: DEFAULT_NOTIF_SETTINGS } }));
    const svc = createHttpNotifications({ fetch: f, transport: null });
    const seen: NotifEvent[] = [];
    const off = svc.subscribe((e) => seen.push(e));
    const lists = () => f.mock.calls.filter(([u]) => u === '/api/me/notifications?v=2').length;
    await vi.advanceTimersByTimeAsync(0);
    expect(lists()).toBe(1);
    expect(seen.map((e) => e.type).sort()).toEqual(['settings', 'snapshot']);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(lists()).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lists()).toBe(3);

    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(lists()).toBe(4);

    off();
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(180_000);
    expect(lists()).toBe(4);
  });

  it('two listeners share one live loop', async () => {
    vi.useFakeTimers();
    const f = fakeFetch((url) => (url === '/api/me/notifications?v=2' ? { body: { ok: true, value: { items: [] } } } : { body: { ok: true, value: DEFAULT_NOTIF_SETTINGS } }));
    const svc = createHttpNotifications({ fetch: f, transport: null });
    const a = svc.subscribe(() => {});
    const b = svc.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(f.mock.calls.filter(([u]) => u === '/api/me/notifications?v=2')).toHaveLength(1);
    a();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.mock.calls.filter(([u]) => u === '/api/me/notifications?v=2')).toHaveLength(2);
    b();
  });

  it('last action wins: a settings read that overlapped a write is read again; writes go one after another', async () => {
    let server = { ...DEFAULT_NOTIF_SETTINGS, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds } };
    const gets: Array<() => void> = [];
    const patches: string[] = [];
    const f = vi.fn(async (url: string, init: Init) => {
      if (init.method === 'GET') {
        // The answer is what the server had when the request reached it, but it arrives only when released.
        const snapshot = JSON.parse(JSON.stringify(server)) as typeof server;
        await new Promise<void>((r) => gets.push(r));
        return { ok: true, status: 200, json: async () => ({ ok: true, value: snapshot }) };
      }
      const patch = JSON.parse(init.body ?? '{}') as { kinds?: Record<string, boolean> };
      patches.push(init.body ?? '');
      server = { ...server, kinds: { ...server.kinds, ...patch.kinds } };
      return { ok: true, status: 200, json: async () => ({ ok: true, value: server }) };
    }) as unknown as ProfileFetch;
    const svc = createHttpNotifications({ fetch: f });
    const read = svc.getSettings();
    await flush();
    expect(gets).toHaveLength(1); // the stale read is in flight
    const w1 = svc.updateSettings({ kinds: { live: false } });
    const w2 = svc.updateSettings({ kinds: { live: true } });
    const w3 = svc.updateSettings({ kinds: { live: false } });
    await Promise.all([w1, w2, w3]);
    expect(patches.map((b) => (JSON.parse(b) as { kinds: { live: boolean } }).kinds.live)).toEqual([false, true, false]);
    gets.shift()?.(); // the old answer (live: true) arrives late → read again
    await flush();
    expect(gets).toHaveLength(1);
    gets.shift()?.();
    const res = await read;
    expect(res.ok && res.value.kinds.live).toBe(false);
  });
});
