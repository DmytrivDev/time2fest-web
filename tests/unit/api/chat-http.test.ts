/** AC-20, AC-43, AC-44, AC-56: http adapter of chat (fake fetch + fake transport). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HTTP_DOMAINS } from '@/lib/api/http/domains';
import { createHttpChat, DISCONNECT_GRACE_MS } from '@/lib/api/http/chat';
import type { ProfileFetch } from '@/lib/api/http/profile';
import type { ConnectionState, RealtimeListener, RealtimeTransport } from '@/lib/api/http/realtime/types';
import type { ChatConnection, ChatEvent } from '@/lib/api/contracts/chat';

type Init = { method: string; body?: string };
type Reply = { status?: number; body: unknown };

function fakeFetch(handler: (url: string, init: Init) => Reply) {
  const f = vi.fn(async (url: string, init: Init) => {
    const r = handler(url, init);
    const status = r.status ?? 200;
    return { ok: status < 400, status, json: async () => r.body };
  });
  return f as unknown as ProfileFetch & typeof f;
}

function fakeTransport() {
  const subs: { channel: string; listener: RealtimeListener; off: ReturnType<typeof vi.fn> }[] = [];
  let state: ConnectionState = 'connected';
  const stateListeners = new Set<(s: ConnectionState) => void>();
  const t: RealtimeTransport = {
    subscribe(channel, listener) {
      const off = vi.fn();
      subs.push({ channel, listener, off });
      return off;
    },
    state: () => state,
    onStateChange(l) {
      stateListeners.add(l);
      return () => stateListeners.delete(l);
    },
    renewToken: async () => undefined,
  };
  return {
    t,
    subs,
    setState(s: ConnectionState) {
      state = s;
      [...stateListeners].forEach((l) => l(s));
    },
  };
}

const wireMsg = (id: string, authorId = 'a1', extra: Record<string, unknown> = {}) => ({
  id,
  room: 'world',
  kind: 'regular',
  createdAt: 1_000,
  author: { id: authorId, nick: 'Emma', flagCode: 'GB', badges: [] },
  text: 'Hi',
  moderation: 'ok',
  ...extra,
});
const history = (messages: unknown[], extra: Record<string, unknown> = {}) => ({
  body: { ok: true, value: { messages, channel: 'chat:world', viewerAuthorId: 'me', ...extra } },
});
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('http chat', () => {
  it('AC-43: chat is in HTTP_DOMAINS', () => {
    expect(HTTP_DOMAINS).toContain('chat');
  });

  it('history: GET with limit, own marked by viewerAuthorId, own reactions kept; peekRoom', async () => {
    const f = fakeFetch(() => history([wireMsg('m1', 'me'), wireMsg('m2', 'a1', { reactions: { heart: { count: 2, mine: true } } })]));
    const svc = createHttpChat({ fetch: f });
    const r = await svc.history('country:UA', { limit: 50 });
    expect(f.mock.calls[0]![0]).toBe('/api/chat/rooms/country%3AUA/history?limit=50');
    expect(r.ok && r.value[0]!.author?.isMine).toBe(true);
    expect(r.ok && r.value[1]!.author?.isMine).toBeUndefined();
    expect(r.ok && r.value[1]!.reactions?.heart).toEqual({ count: 2, mine: true });
    expect(svc.peekRoom?.('country:UA')).toHaveLength(2);
    expect(svc.peekRoom?.('world')).toBeUndefined();
  });

  it('history: invalid body and errors', async () => {
    const bad = await createHttpChat({ fetch: fakeFetch(() => ({ body: { ok: true, value: { messages: 1 } } })) }).history('world');
    expect(!bad.ok && bad.error.code).toBe('unavailable');
    const err = await createHttpChat({ fetch: fakeFetch(() => ({ status: 429, body: { ok: false, error: { code: 'rate_limited', retryAfterMs: 500 } } })) }).history('world');
    expect(err).toEqual({ ok: false, error: { code: 'rate_limited', retryAfterMs: 500 } });
    const net = await createHttpChat({
      fetch: (async () => {
        throw new Error('x');
      }) as unknown as ProfileFetch,
    }).history('world');
    expect(!net.ok && net.error.code).toBe('network');
  });

  it('AC-56: subscribes only to the history channel, ref-counted; events are guarded and own is marked', async () => {
    const f = fakeFetch(() => history([wireMsg('m1')], { channel: 'chat:test:world' }));
    const tr = fakeTransport();
    const svc = createHttpChat({ fetch: f, transport: tr.t });
    const a: ChatEvent[] = [];
    const b: ChatEvent[] = [];
    const offA = svc.subscribeRoom('world', (e) => a.push(e));
    const offB = svc.subscribeRoom('world', (e) => b.push(e));
    await flush();
    expect(tr.subs.map((s) => s.channel)).toEqual(['chat:test:world']);
    const l = tr.subs[0]!.listener;
    l.onEvent({ type: 'chat', id: 'x', data: { type: 'messages', messages: [wireMsg('m2', 'me')] } });
    l.onEvent({ type: 'chat', id: 'y', data: { type: 'garbage' } });
    l.onEvent({ type: 'chat', id: 'z', data: { type: 'slow-mode', seconds: 7 } });
    expect(a).toHaveLength(2);
    expect(a[0]).toMatchObject({ type: 'messages', messages: [{ id: 'm2', author: { isMine: true } }] });
    expect(svc.slowModeSeconds('world', 0)).toBe(7);
    expect(svc.peekRoom?.('world')?.map((m) => m.id)).toEqual(['m1', 'm2']);
    offA();
    expect(tr.subs[0]!.off).not.toHaveBeenCalled();
    offB();
    expect(tr.subs[0]!.off).toHaveBeenCalledTimes(1);
  });

  it('update keeps own reactions after react ok; broadcast has no mine', async () => {
    const f = fakeFetch((url) => (url === '/api/chat/react' ? { body: { ok: true } } : history([wireMsg('m1')])));
    const tr = fakeTransport();
    const svc = createHttpChat({ fetch: f, transport: tr.t });
    const ev: ChatEvent[] = [];
    svc.subscribeRoom('world', (e) => ev.push(e));
    await flush();
    expect((await svc.react('world', 'm1', 'heart', true)).ok).toBe(true);
    expect(JSON.parse(f.mock.calls.at(-1)![1].body!)).toEqual({ room: 'world', messageId: 'm1', reaction: 'heart', on: true });
    tr.subs[0]!.listener.onEvent({ type: 'chat', id: 'u', data: { type: 'update', id: 'm1', patch: { reactions: { heart: { count: 3 }, clap: { count: 1 } } } } });
    expect(ev[0]).toMatchObject({ patch: { reactions: { heart: { count: 3, mine: true }, clap: { count: 1, mine: false } } } });
  });

  it('P14b: slowModeSeconds of the history answer sets slow mode on first read and on resync (event on change)', async () => {
    let slow: number | undefined = 15;
    const f = fakeFetch(() => history([wireMsg('m1')], slow === undefined ? {} : { slowModeSeconds: slow }));
    const tr = fakeTransport();
    const svc = createHttpChat({ fetch: f, transport: tr.t });
    const ev: ChatEvent[] = [];
    svc.subscribeRoom('world', (e) => ev.push(e));
    await flush();
    expect(svc.slowModeSeconds('world', 0)).toBe(15);
    expect(ev.filter((e) => e.type === 'slow-mode')).toEqual([{ type: 'slow-mode', seconds: 15 }]);
    // Same value again: no new event.
    tr.subs[0]!.listener.onResync?.();
    await flush();
    expect(ev.filter((e) => e.type === 'slow-mode')).toHaveLength(1);
    // Turned off while away: absent field → 0 and one event.
    slow = undefined;
    tr.subs[0]!.listener.onResync?.();
    await flush();
    expect(svc.slowModeSeconds('world', 0)).toBe(0);
    expect(ev.filter((e) => e.type === 'slow-mode').at(-1)).toEqual({ type: 'slow-mode', seconds: 0 });
    // A plain history read applies it too; an out-of-range value is an invalid answer.
    slow = 30;
    await svc.history('world');
    expect(svc.slowModeSeconds('world', 0)).toBe(30);
    const bad = await createHttpChat({ fetch: fakeFetch(() => history([], { slowModeSeconds: 0 })) }).history('world');
    expect(!bad.ok && bad.error.code).toBe('unavailable');
  });

  it('AC-20: onResync gives one history call and one snapshot', async () => {
    let n = 0;
    const f = fakeFetch(() => history([wireMsg(`m${++n}`)]));
    const tr = fakeTransport();
    const svc = createHttpChat({ fetch: f, transport: tr.t });
    const ev: ChatEvent[] = [];
    svc.subscribeRoom('world', (e) => ev.push(e));
    await flush();
    expect(f).toHaveBeenCalledTimes(1);
    tr.subs[0]!.listener.onResync!();
    await flush();
    expect(f).toHaveBeenCalledTimes(2);
    expect(ev.filter((e) => e.type === 'snapshot')).toHaveLength(1);
    expect(ev.at(-1)).toMatchObject({ type: 'snapshot', messages: [{ id: 'm2' }] });
  });

  it('AC-44: history unavailable is unavailable at once and a retry recovers; transport down 10 s is unavailable, back is ok', async () => {
    let failing = true;
    const f = fakeFetch(() => (failing ? { status: 503, body: { ok: false, error: { code: 'unavailable' } } } : history([wireMsg('m1')])));
    const tr = fakeTransport();
    const svc = createHttpChat({ fetch: f, transport: tr.t });
    const states: ChatConnection[] = [];
    svc.subscribeRoom('world', () => undefined, (s) => states.push(s));
    await flush();
    expect(svc.connection('world')).toBe('unavailable');
    failing = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(svc.connection('world')).toBe('ok');
    expect(tr.subs[0]!.channel).toBe('chat:world');
    tr.setState('disconnected');
    await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS - 1);
    expect(svc.connection('world')).toBe('ok');
    await vi.advanceTimersByTimeAsync(1);
    expect(svc.connection('world')).toBe('unavailable');
    tr.setState('connected');
    await flush();
    expect(svc.connection('world')).toBe('ok');
    expect(states).toEqual(['unavailable', 'ok', 'unavailable', 'ok']);
  });

  it('send: body, mapped message with isMine, reasons kept', async () => {
    const f = fakeFetch((_u, init) => {
      const b = JSON.parse(init.body!);
      return b.text === 'slow'
        ? { status: 429, body: { ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 1500 } } }
        : { body: { ok: true, value: wireMsg('m9', 'me', { text: b.text, author: { id: 'me', nick: 'Me', flagCode: 'UA', badges: [], isMine: true } }) } };
    });
    const svc = createHttpChat({ fetch: f });
    const ok1 = await svc.send({ clientId: 'c1', room: 'world', text: 'Hi', replyToId: 'm1' });
    expect(f.mock.calls[0]![0]).toBe('/api/chat/send');
    expect(JSON.parse(f.mock.calls[0]![1].body!)).toEqual({ clientId: 'c1', room: 'world', text: 'Hi', replyToId: 'm1' });
    expect(ok1.ok && ok1.value.author?.isMine).toBe(true);
    expect(await svc.send({ clientId: 'c2', room: 'world', text: 'slow' })).toEqual({ ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 1500 } });
  });

  it('remove, checkNick, takenNickHints', async () => {
    const f = fakeFetch((url) => (url.includes('nick-check') ? { status: 422, body: { ok: false, error: { code: 'validation', reason: 'taken' } } } : { body: { ok: true } }));
    const svc = createHttpChat({ fetch: f });
    expect((await svc.remove('world', 'm/1')).ok).toBe(true);
    expect(f.mock.calls[0]).toMatchObject(['/api/chat/messages/m%2F1', { method: 'DELETE', credentials: 'include' }]);
    expect(await svc.checkNick('Emma')).toEqual({ ok: false, error: { code: 'validation', reason: 'taken' } });
    expect(svc.takenNickHints()).toEqual([]);
  });

  it('report, translate, authorPath: delegate when given, unavailable or undefined without', async () => {
    const bare = createHttpChat({ fetch: fakeFetch(() => ({ body: {} })) });
    const r = await bare.report('world', 'm1');
    expect(!r.ok && r.error.code).toBe('unavailable');
    expect(bare.authorPath({ id: 'a', nick: 'n', flagCode: 'UA', badges: [] }, 0)).toBeUndefined();
    const d = {
      report: vi.fn(async () => ({ ok: true as const, value: undefined })),
      translate: vi.fn(async () => ({ ok: true as const, value: 'T' })),
      authorPath: vi.fn(() => ({ points: [], hidden: true })),
    };
    const svc = createHttpChat({ fetch: fakeFetch(() => ({ body: {} })), delegate: () => d });
    expect(await svc.translate('m', 'x', 'uk', 'en')).toEqual({ ok: true, value: 'T' });
    expect((await svc.report('world', 'm')).ok).toBe(true);
    expect(svc.authorPath({ id: 'a', nick: 'n', flagCode: 'UA', badges: [] }, 0)).toEqual({ points: [], hidden: true });
  });
});
