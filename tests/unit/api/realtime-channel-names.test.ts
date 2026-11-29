/**
 * Імена каналів realtime лише від сервера (SPEC-16 AC-1, AC-2, EC-18, [А15]): тримач імен, підписки адаптерів за
 * впорснутими іменами, знімок без `channels` — жодної підписки, і статична перевірка `lib/` на імена, складені клієнтом.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteState } from '@/lib/api/contracts/site';
import { AUTH_URLS, createHttpAuth } from '@/lib/api/http/auth';
import { createHttpLive } from '@/lib/api/http/live';
import { createHttpPassport } from '@/lib/api/http/passport';
import { createHttpProfile, type ProfileFetch } from '@/lib/api/http/profile';
import { createChannelNames } from '@/lib/api/http/realtime/channels';
import type { RealtimeListener, RealtimeTransport } from '@/lib/api/http/realtime/types';
import { createHttpSite, SITE_POLL_ONLINE_MS, type SiteFetch } from '@/lib/api/http/site';
import { TEST_CHANNELS } from './realtimeChannelsFixture';

const make = (version: number, extra: Partial<SiteState> = {}): SiteState => ({
  version,
  at: new Date(version * 1000).toISOString(),
  switches: {
    chat: true,
    toasts: true,
    pass: true,
    passGift: true,
    payments: true,
    viewersMap: true,
    viewersCount: true,
    passOffer: true,
    chatRooms: {},
    toastTiers: { '2': true, '5': true, '10': true },
  },
  products: [],
  catalogVersion: 'a+b',
  eventPatches: {},
  ...extra,
});

function siteFetch(body: unknown) {
  return vi.fn<SiteFetch>(async () => ({ ok: true, status: 200, json: async () => body }));
}

function fakeTransport() {
  const channels: string[] = [];
  const listeners = new Map<string, RealtimeListener>();
  const transport: RealtimeTransport = {
    subscribe(channel, listener) {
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

const flush = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('тримач імен (AC-1)', () => {
  it('перший відомий набір лишається; знімок без channels нічого не змінює', () => {
    const names = createChannelNames();
    expect(names.get()).toBeUndefined();
    names.offer(undefined);
    expect(names.get()).toBeUndefined();
    names.offer(TEST_CHANNELS);
    names.offer(undefined);
    names.offer({ ...TEST_CHANNELS, siteState: 'site:other' });
    expect(names.get()).toEqual(TEST_CHANNELS);
  });

  it('whenKnown: одразу, якщо відомі; інакше один раз по приходу; скасування; прохання прочитати — один раз', () => {
    const names = createChannelNames();
    const request = vi.fn();
    names.setRequester(request);
    const a = vi.fn();
    const b = vi.fn();
    names.whenKnown(a);
    const cancelB = names.whenKnown(b);
    expect(request).toHaveBeenCalledTimes(1);
    cancelB();
    names.offer(TEST_CHANNELS);
    names.offer(TEST_CHANNELS);
    expect(a).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledWith(TEST_CHANNELS);
    expect(b).not.toHaveBeenCalled();
    const c = vi.fn();
    names.whenKnown(c);
    expect(c).toHaveBeenCalledWith(TEST_CHANNELS);
  });
});

describe('site: лише ім’я від сервера (AC-2, EC-18)', () => {
  it('знімок з channels → підписка на channels.siteState', async () => {
    const t = fakeTransport();
    const names = createChannelNames();
    const svc = createHttpSite({ fetch: siteFetch(make(1, { channels: TEST_CHANNELS })), loadTransport: async () => t.transport, prelaunch: false, channels: names });
    const off = svc.subscribe(() => {});
    await flush();
    expect(t.channels).toEqual([TEST_CHANNELS.siteState]);
    off();
  });

  it('EC-18: документ без channels → жодної підписки, перечитування триває', async () => {
    const t = fakeTransport();
    const f = siteFetch(make(1, { outage: 'technical' }));
    const svc = createHttpSite({ fetch: f, loadTransport: async () => t.transport, prelaunch: false, channels: createChannelNames() });
    const off = svc.subscribe(() => {});
    await flush();
    const first = f.mock.calls.length;
    await vi.advanceTimersByTimeAsync(SITE_POLL_ONLINE_MS * 3);
    expect(t.channels).toEqual([]);
    expect(f.mock.calls.length).toBeGreaterThanOrEqual(first + 3);
    expect(svc.peek()?.outage).toBe('technical');
    off();
  });
});

describe('live: стріми й глядачі чекають імен (AC-2)', () => {
  it('до імен — без підписки; коли site прочитав знімок — live:… з префіксом', async () => {
    const t = fakeTransport();
    const names = createChannelNames();
    const liveFetch = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    const live = createHttpLive({
      fetch: liveFetch,
      loadTransport: async () => t.transport,
      prelaunch: false,
      channels: names,
      viewerPresence: { locks: null, fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }), page: null } as never,
    });
    const offS = live.subscribeStreams(() => {});
    await flush();
    expect(t.channels).toEqual([]);
    // Адаптер site — той, хто читає знімок на прохання (setRequester).
    createHttpSite({ fetch: siteFetch(make(2, { channels: TEST_CHANNELS })), loadTransport: null, prelaunch: false, channels: names });
    await flush();
    expect(t.channels).toEqual([TEST_CHANNELS.liveStreams]);
    offS();
    expect(t.listeners.has(TEST_CHANNELS.liveStreams)).toBe(false);
  });
});

describe('особистий канал: personalPrefix + суб’єкт (AC-2, [А15])', () => {
  const SESSION = { user: null, guestId: 'g1', hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
  const fetchSession = (() =>
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url === AUTH_URLS.session ? { ok: true, value: SESSION } : { ok: true, value: [] }),
    }))) as () => ProfileFetch;

  it.each([
    ['auth', (names: ReturnType<typeof createChannelNames>, transport: RealtimeTransport) => createHttpAuth({ fetch: fetchSession() as never, transport, channels: names })],
    ['profile', (names: ReturnType<typeof createChannelNames>, transport: RealtimeTransport) => createHttpProfile({ fetch: fetchSession(), transport, channels: names })],
    ['passport', (names: ReturnType<typeof createChannelNames>, transport: RealtimeTransport) => createHttpPassport({ fetch: fetchSession(), transport, channels: names })],
  ])('%s: до імен — нічого; потім user:spec_16_#g1', async (_name, create) => {
    const t = fakeTransport();
    const names = createChannelNames();
    const svc = create(names, t.transport) as { subscribe(cb: () => void): () => void };
    const off = svc.subscribe(() => {});
    await flush();
    expect(t.channels).toEqual([]);
    names.offer(TEST_CHANNELS);
    await flush();
    expect(t.channels).toEqual([`${TEST_CHANNELS.personalPrefix}g1`]);
    off();
  });
});

describe('статична перевірка lib/ (AC-2)', () => {
  const root = join(__dirname, '..', '..', '..', 'lib');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
    });
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('ніде не складає імен каналів сайту, ефіру й особистого', () => {
    const offenders: string[] = [];
    for (const f of files(root)) {
      const src = strip(readFileSync(f, 'utf8'));
      const bad =
        /\b(SITE_CHANNEL_CLASS|LIVE_STREAMS_CLASS|LIVE_VIEWERS_CLASS)\b/.test(src) ||
        /subscribe\(\s*['"`](site:state|live:streams|live:viewers)/.test(src) ||
        /['"`]site:state['"`]/.test(src) ||
        /`user:#\$\{/.test(src);
      if (bad) offenders.push(relative(root, f));
    }
    expect(offenders).toEqual([]);
  });
});
