/** AC-20, AC-43, AC-44, AC-56: http adapter of chat (fake fetch + fake transport). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HTTP_DOMAINS } from '@/lib/api/http/domains';
import { AUTHOR_PATH_RETRY_MS, createHttpChat, SHORT_WAIT_MS, DISCONNECT_GRACE_MS, HISTORY_RETRY_MS } from '@/lib/api/http/chat';
import { createChannelNames } from '@/lib/api/http/channelNames';
import type { ChatMessage, Dataset } from '@/lib/data/types';
import type { ProfileFetch } from '@/lib/api/http/profile';
import type { ConnectionState, RealtimeListener, RealtimeTransport } from '@/lib/api/http/realtime/types';
import { applyChatEvent, type ChatConnection, type ChatEvent } from '@/lib/api/contracts/chat';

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

  it('a failed resync of an open chat retries by itself until the history is back (2026-12-23)', async () => {
    let failing = false;
    const f = fakeFetch(() => (failing ? { status: 503, body: { ok: false, error: { code: 'unavailable' } } } : history([wireMsg('m1')])));
    const tr = fakeTransport();
    const svc = createHttpChat({ fetch: f, transport: tr.t });
    const ev: ChatEvent[] = [];
    const off = svc.subscribeRoom('world', (e) => ev.push(e));
    await flush();
    failing = true;
    tr.subs[0]!.listener.onResync!();
    await flush();
    expect(svc.connection('world')).toBe('unavailable');
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_MS);
    expect(f).toHaveBeenCalledTimes(3);
    expect(svc.connection('world')).toBe('unavailable');
    failing = false;
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_MS);
    expect(svc.connection('world')).toBe('ok');
    expect(ev.filter((e) => e.type === 'snapshot')).toHaveLength(1);
    // Nobody listens: no more retries.
    failing = true;
    tr.subs[0]!.listener.onResync!();
    await flush();
    const calls = f.mock.calls.length;
    off();
    await vi.advanceTimersByTimeAsync(HISTORY_RETRY_MS * 3);
    expect(f).toHaveBeenCalledTimes(calls);
  });

  it('send: a short server pause is waited out, the comment is sent by itself; a long one is returned', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const f = fakeFetch(() =>
        ++n === 1
          ? { status: 429, body: { ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 41 } } }
          : { body: { ok: true, value: wireMsg('m9', 'me') } },
      );
      const p = createHttpChat({ fetch: f }).send({ clientId: 'c1', room: 'world', text: 'Hi' });
      await vi.advanceTimersByTimeAsync(200);
      expect((await p).ok).toBe(true);
      expect(n).toBe(2);
      const long = fakeFetch(() => ({ status: 429, body: { ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: SHORT_WAIT_MS + 1 } } }));
      const r = await createHttpChat({ fetch: long }).send({ clientId: 'c2', room: 'world', text: 'Hi' });
      expect(!r.ok && r.error.retryAfterMs).toBe(SHORT_WAIT_MS + 1);
      expect(long).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('send: body, mapped message with isMine, reasons kept', async () => {
    const f = fakeFetch((_u, init) => {
      const b = JSON.parse(init.body!);
      return b.text === 'slow'
        ? { status: 429, body: { ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 15000 } } }
        : { body: { ok: true, value: wireMsg('m9', 'me', { text: b.text, author: { id: 'me', nick: 'Me', flagCode: 'UA', badges: [], isMine: true } }) } };
    });
    const svc = createHttpChat({ fetch: f });
    const ok1 = await svc.send({ clientId: 'c1', room: 'world', text: 'Hi', replyToId: 'm1' });
    expect(f.mock.calls[0]![0]).toBe('/api/chat/send');
    expect(JSON.parse(f.mock.calls[0]![1].body!)).toEqual({ clientId: 'c1', room: 'world', text: 'Hi', replyToId: 'm1' });
    expect(ok1.ok && ok1.value.author?.isMine).toBe(true);
    expect(await svc.send({ clientId: 'c2', room: 'world', text: 'slow' })).toEqual({ ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 15000 } });
  });

  it('send: an own held message is put into the room feed from the answer (no room push for held)', async () => {
    const own = { author: { id: 'me', nick: 'Me', flagCode: 'UA', badges: [], isMine: true } };
    const f = fakeFetch((u, init) =>
      u === '/api/chat/send'
        ? { body: { ok: true, value: wireMsg('h1', 'me', { ...own, text: JSON.parse(init.body!).text, moderation: 'held', createdAt: 2_000 }) } }
        : history([wireMsg('m1')], { channel: 'chat:test:world' }),
    );
    const svc = createHttpChat({ fetch: f, transport: fakeTransport().t });
    const seen: ChatEvent[] = [];
    svc.subscribeRoom('world', (e) => seen.push(e));
    await flush();
    await svc.send({ clientId: 'c1', room: 'world', text: 'Held one' });
    expect(svc.peekRoom?.('world')?.map((m) => `${m.id}:${m.moderation}`)).toEqual(['m1:ok', 'h1:held']);
    expect(seen.some((e) => e.type === 'messages')).toBe(true);
  });

  describe('own message is shown at once (owner 2026-12-29)', () => {
    const me = { id: 'me', nick: 'Me', flagCode: 'UA', badges: [], isMine: true };
    const local = { author: me as never, createdAt: 5_000 };
    async function open(answer: (text: string) => { status?: number; body: unknown }) {
      const tr = fakeTransport();
      let release: () => void = () => undefined;
      const gate = new Promise<void>((r) => (release = r));
      const base = fakeFetch((u, init) => (u === '/api/chat/send' ? answer(JSON.parse(init.body!).text) : history([wireMsg('m1')], { channel: 'chat:test:world' })) as never);
      const f = (async (u: string, init: never) => {
        if (u === '/api/chat/send') await gate;
        return base(u, init);
      }) as never;
      const svc = createHttpChat({ fetch: f, transport: tr.t });
      let feed: readonly ChatMessage[] = [];
      svc.subscribeRoom('world', (e) => (feed = applyChatEvent(feed, e)));
      await flush();
      feed = svc.peekRoom!('world')!;
      const rows = () => {
        const a = svc.peekRoom!('world')!.map((m) => `${m.id}:${m.moderation}`);
        expect(feed.map((m) => `${m.id}:${m.moderation}`)).toEqual(a);
        return a;
      };
      return { svc, tr, release, rows };
    }

    it.each(['ok', 'held', 'hidden'] as const)('answer %s takes the place of the waiting row', async (moderation) => {
      const { svc, release, rows } = await open((text) => ({ body: { ok: true, value: wireMsg('s1', 'me', { author: me, text, moderation, createdAt: 6_000 }) } }));
      const p = svc.send({ clientId: 'c1', room: 'world', text: 'Hi', local });
      expect(rows()).toEqual(['m1:ok', 'local:c1:held']);
      release();
      await p;
      expect(rows()).toEqual(['m1:ok', `s1:${moderation}`]);
    });

    it('a refusal takes the waiting row away', async () => {
      const { svc, release, rows } = await open(() => ({ status: 429, body: { ok: false, error: { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: 15000 } } }));
      const p = svc.send({ clientId: 'c1', room: 'world', text: 'Hi', local });
      release();
      await p;
      expect(rows()).toEqual(['m1:ok']);
    });

    it('the room channel is faster than the answer: one row, marked as own', async () => {
      const { svc, tr, release, rows } = await open((text) => ({ body: { ok: true, value: wireMsg('s1', 'me', { author: me, text, createdAt: 6_000 }) } }));
      const p = svc.send({ clientId: 'c1', room: 'world', text: 'Hi', local });
      const sub = tr.subs.find((s) => s.channel === 'chat:test:world')!;
      sub.listener.onEvent({ data: { type: 'messages', messages: [wireMsg('s1', 'me', { author: { id: 'me', nick: 'Me', flagCode: 'UA', badges: [] }, text: 'Hi', createdAt: 6_000 })] } } as never);
      expect(rows()).toEqual(['m1:ok', 's1:ok']);
      release();
      await p;
      expect(rows()).toEqual(['m1:ok', 's1:ok']);
      expect(svc.peekRoom!('world')!.at(-1)?.author?.isMine).toBe(true);
    });
  });

  it('remove, checkNick, takenNickHints', async () => {
    const f = fakeFetch((url) => (url.includes('nick-check') ? { status: 422, body: { ok: false, error: { code: 'validation', reason: 'taken' } } } : { body: { ok: true } }));
    const svc = createHttpChat({ fetch: f });
    expect((await svc.remove('world', 'm/1')).ok).toBe(true);
    expect(f.mock.calls[0]).toMatchObject(['/api/chat/messages/m%2F1', { method: 'DELETE', credentials: 'include' }]);
    expect(await svc.checkNick('Emma')).toEqual({ ok: false, error: { code: 'validation', reason: 'taken' } });
    expect(svc.takenNickHints()).toEqual([]);
  });

  it('AC-46: static - no delegate, no "not wired (SPEC-16)" in the adapter', () => {
    const src = readFileSync(resolve(__dirname, '../../../lib/api/http/chat.ts'), 'utf8');
    expect(src).not.toMatch(/not wired \(SPEC-16\)/);
    expect(src).not.toMatch(/getDelegate|delegate\??:/);
    expect(readFileSync(resolve(__dirname, '../../../lib/api/http/index.ts'), 'utf8')).not.toMatch(/simFactories/);
  });

  it('AC-42: translate posts exactly {messageId, to} and returns the text; errors pass through', async () => {
    const f = fakeFetch((_u, init) =>
      JSON.parse(init.body!).to === 'fr'
        ? { status: 403, body: { ok: false, error: { code: 'forbidden' } } }
        : JSON.parse(init.body!).to === 'es'
          ? { status: 429, body: { ok: false, error: { code: 'rate_limited', reason: 'translate-limit', retryAfterMs: 900 } } }
          : { body: { ok: true, value: { text: 'Hello', from: 'uk' } } },
    );
    const svc = createHttpChat({ fetch: f });
    expect(await svc.translate('m1', 'en')).toEqual({ ok: true, value: 'Hello' });
    expect(f.mock.calls[0]![0]).toBe('/api/chat/translate');
    expect(Object.keys(JSON.parse(f.mock.calls[0]![1].body!)).sort()).toEqual(['messageId', 'to']);
    expect(await svc.translate('m1', 'fr')).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(await svc.translate('m1', 'es')).toEqual({ ok: false, error: { code: 'rate_limited', reason: 'translate-limit', retryAfterMs: 900 } });
  });

  it('AC-46: report posts {room, messageId} to /api/chat/reports', async () => {
    const f = fakeFetch(() => ({ body: { ok: true } }));
    const svc = createHttpChat({ fetch: f });
    expect((await svc.report('world', 'm1')).ok).toBe(true);
    expect(f.mock.calls[0]![0]).toBe('/api/chat/reports');
    expect(JSON.parse(f.mock.calls[0]![1].body!)).toEqual({ room: 'world', messageId: 'm1' });
    const nf = createHttpChat({ fetch: fakeFetch(() => ({ status: 404, body: { ok: false, error: { code: 'not_found' } } })) });
    expect(await nf.report('world', 'x')).toEqual({ ok: false, error: { code: 'not_found' } });
  });

  it('AC-47: authorPath undefined first, then mapped; cached 60 s; error gives empty, retried later', async () => {
    const data = {
      eventsById: new Map([['e1', { id: 'e1', cityId: 'c1', countryIso: 'NZ', midnightMs: 5_000, zoneId: 'utc+1200' }]]),
      citiesById: new Map([['c1', { name: { uk: 'Auckland' }, mapPoint: { x: 0.9, y: 0.8 } }]]),
      countriesByIso: new Map([['NZ', { iso: 'NZ', name: { uk: 'New Zealand' }, flagCode: 'NZ' }]]),
    } as unknown as Dataset;
    let mode: 'ok' | 'nf' = 'ok';
    const f = fakeFetch(() =>
      mode === 'ok'
        ? { body: { ok: true, value: { points: [{ eventId: 'e1', planned: false }, { eventId: 'gone', planned: true }], hidden: false } } }
        : { status: 404, body: { ok: false, error: { code: 'not_found' } } },
    );
    const svc = createHttpChat({ fetch: f, catalog: () => data });
    let t = 0;
    const a = { id: 'a/1', nick: 'n', flagCode: 'NZ', badges: [] } as never;
    expect(svc.authorPath(a, t)).toBeUndefined();
    await flush();
    expect(f.mock.calls[0]![0]).toBe('/api/chat/authors/a%2F1/path');
    const info = svc.authorPath(a, t)!;
    expect(info.hidden).toBe(false);
    expect(info.points).toMatchObject([{ id: 'e1', city: 'Auckland', country: 'New Zealand', planned: false }]);
    t += 59_000;
    svc.authorPath(a, t);
    expect(f).toHaveBeenCalledTimes(1);
    mode = 'nf';
    t += 2_000;
    expect(svc.authorPath(a, t)).toBeUndefined();
    await flush();
    expect(f).toHaveBeenCalledTimes(2);
    expect(svc.authorPath(a, t)).toEqual({ points: [], hidden: false });
    mode = 'ok';
    t += AUTHOR_PATH_RETRY_MS;
    svc.authorPath(a, t);
    await flush();
    expect(f).toHaveBeenCalledTimes(3);
    expect(svc.authorPath(a, t)!.points).toHaveLength(1);
  });

  describe('personal channel (AC-14, AC-17, AC-18)', () => {
    const channels = () => {
      const n = createChannelNames();
      n.offer({ siteState: 'site:state', liveStreams: 'live:s', liveViewers: 'live:v', personalPrefix: 'user:p_#' });
      return n;
    };
    const setup = (subjects: string[]) => {
      let sessions = 0;
      const f = fakeFetch((url) => {
        if (url === '/api/auth/get-session') {
          const guestId = subjects[Math.min(sessions++, subjects.length - 1)]!;
          return { body: { ok: true, value: { user: null, guestId, hasPass: false, passOn: null, passSince: null, devicePass: null, code: null } } };
        }
        if (url === '/api/chat/send') {
          return { body: { ok: true, value: wireMsg('m1', 'me', { moderation: 'held', author: { id: 'me', nick: 'Me', flagCode: 'UA', badges: [], isMine: true } }) } };
        }
        return history([wireMsg('m1', 'me', { moderation: 'held' })], { channel: url.includes('country') ? 'chat:country.UA' : 'chat:world' });
      });
      const tr = fakeTransport();
      const order: string[] = [];
      const renew = vi.fn(async () => void order.push('renew'));
      tr.t.renewToken = renew;
      const sub = tr.t.subscribe;
      tr.t.subscribe = (c, l) => (order.push(`sub:${c}`), sub(c, l));
      const svc = createHttpChat({ fetch: f, transport: tr.t, channels: channels(), sessionUrl: '/api/auth/get-session' });
      return { svc, tr, renew, order };
    };
    const personalEvent = (data: unknown) => ({ type: 'user', id: 'p', data });

    it('subscribes by server prefix + SUBJECT after renewToken; update with room reaches only that room', async () => {
      const { svc, tr, renew, order } = setup(['g1']);
      const world: ChatEvent[] = [];
      const other: ChatEvent[] = [];
      svc.subscribeRoom('world', (e) => world.push(e));
      svc.subscribeRoom('country:UA', (e) => other.push(e));
      await flush();
      await flush();
      expect(renew).toHaveBeenCalledTimes(1);
      expect(order.indexOf('renew')).toBeLessThan(order.indexOf('sub:user:p_#g1'));
      const p = tr.subs.find((s) => s.channel === 'user:p_#g1')!;
      expect(p).toBeDefined();
      p.listener.onEvent(personalEvent({ type: 'update', room: 'world', id: 'm1', patch: { moderation: 'ok', createdAt: 9_000 } }));
      expect(world).toContainEqual({ type: 'update', room: 'world', id: 'm1', patch: { moderation: 'ok', createdAt: 9_000 } });
      expect(other.filter((e) => e.type === 'update')).toHaveLength(0);
      expect(svc.peekRoom?.('world')?.[0]).toMatchObject({ id: 'm1', moderation: 'ok', createdAt: 9_000 });
      // an event without room is ignored
      p.listener.onEvent(personalEvent({ type: 'update', id: 'm1', patch: { moderation: 'hidden' } }));
      expect(svc.peekRoom?.('world')?.[0]).toMatchObject({ moderation: 'ok' });
    });

    it('subject changes after the first send (guest created): renew BEFORE the new subscribe, old channel dropped; unsubscribed on stop', async () => {
      const { svc, tr, renew, order } = setup(['g1', 'g2']);
      const off = svc.subscribeRoom('world', () => undefined);
      await flush();
      await flush();
      expect(tr.subs.filter((s) => s.channel.startsWith('user:'))).toHaveLength(1);
      const r = await svc.send({ clientId: 'c', room: 'world', text: 'Hi' });
      expect(r.ok && r.value.moderation).toBe('held');
      await flush();
      await flush();
      expect(renew).toHaveBeenCalledTimes(2);
      expect(order.slice(-2)).toEqual(['renew', 'sub:user:p_#g2']);
      expect(tr.subs.find((s) => s.channel === 'user:p_#g1')!.off).toHaveBeenCalled();
      off();
      expect(tr.subs.find((s) => s.channel === 'user:p_#g2')!.off).toHaveBeenCalled();
    });

    it('P16b: personal subscription active → a room with an own held row re-reads its history once (a decision just before it is not lost)', async () => {
      const { svc, tr } = setup(['g1']);
      const world: ChatEvent[] = [];
      svc.subscribeRoom('world', (e) => world.push(e));
      await flush();
      await flush();
      const p = tr.subs.find((s) => s.channel === 'user:p_#g1')!;
      const before = world.filter((e) => e.type === 'snapshot').length;
      p.listener.onSubscribed?.();
      await flush();
      expect(world.filter((e) => e.type === 'snapshot').length).toBe(before + 1);
    });

    it('no personal subscription while server names are unknown', async () => {
      const f = fakeFetch(() => history([wireMsg('m1')]));
      const tr = fakeTransport();
      const svc = createHttpChat({ fetch: f, transport: tr.t, channels: createChannelNames() });
      svc.subscribeRoom('world', () => undefined);
      await flush();
      expect(tr.subs.map((s) => s.channel)).toEqual(['chat:world']);
    });
  });
});
