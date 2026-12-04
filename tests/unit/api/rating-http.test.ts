/** SPEC-19B AC-40: адаптер `http` домену rating — підробні fetch і транспорт. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChannelNames } from '@/lib/api/http/channelNames';
import { HTTP_DOMAINS } from '@/lib/api/http/domains';
import { createHttpRating, ratingChannelOf } from '@/lib/api/http/rating';
import type { ProfileFetch } from '@/lib/api/http/profile';
import type { RealtimeListener, RealtimeTransport } from '@/lib/api/http/realtime/types';
import { TEST_CHANNELS } from './realtimeChannelsFixture';

const ROW = { eventId: 'e1', mean: 4.5, votes: 10, score: 4.4, place: 1 };
const PUBLIC = { rows: [ROW], totalVotes: 10, closeAt: 1000, closed: false };

type Init = { method: string; body?: string; credentials?: string };
function fakeFetch(handler: (url: string, init: Init) => { status?: number; body?: unknown }) {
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

afterEach(() => vi.useRealTimers());

describe('http rating', () => {
  it('AC-40: rating is an http domain; channel name from the personal prefix', () => {
    expect(HTTP_DOMAINS).toContain('rating');
    expect(ratingChannelOf('user:spec_19_#')).toBe('rating:spec_19_state');
    expect(ratingChannelOf('user:#')).toBe('rating:state');
    expect(ratingChannelOf('weird')).toBeNull();
  });

  it('board merges the public GET and the mine GET; no session → mine is empty', async () => {
    const f = fakeFetch((url) => (url === '/api/rating' ? { body: { ok: true, value: PUBLIC } } : { body: { ok: true, value: { e1: 4 } } }));
    expect(await createHttpRating({ fetch: f }).board()).toEqual({ ok: true, value: { ...PUBLIC, mine: { e1: 4 } } });
    expect(f.mock.calls.map(([u, i]) => [u, i.method]).sort()).toEqual([
      ['/api/me/rating-votes', 'GET'],
      ['/api/rating', 'GET'],
    ]);
    const anon = fakeFetch((url) => (url === '/api/rating' ? { body: { ok: true, value: PUBLIC } } : { status: 401, body: { ok: false, error: { code: 'unauthorized' } } }));
    expect(await createHttpRating({ fetch: anon }).board()).toEqual({ ok: true, value: { ...PUBLIC, mine: {} } });
  });

  it('board: public failure / junk / mine failure are errors', async () => {
    const down = fakeFetch((url) => (url === '/api/rating' ? { status: 503, body: {} } : { body: { ok: true, value: {} } }));
    expect(await createHttpRating({ fetch: down }).board()).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    const junk = fakeFetch((url) => (url === '/api/rating' ? { body: { ok: true, value: { rows: [{ eventId: 1 }] } } } : { body: { ok: true, value: {} } }));
    expect(await createHttpRating({ fetch: junk }).board()).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    const mineDown = fakeFetch((url) => (url === '/api/rating' ? { body: { ok: true, value: PUBLIC } } : { status: 429, body: { ok: false, error: { code: 'rate_limited' } } }));
    expect(await createHttpRating({ fetch: mineDown }).board()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    const net = createHttpRating({ fetch: (async () => Promise.reject(new Error('x'))) as unknown as ProfileFetch });
    expect(await net.board()).toMatchObject({ ok: false, error: { code: 'network' } });
  });

  it('vote: PUT with stars; refusal carries the contract reason', async () => {
    const f = fakeFetch((url, init) => {
      if (init.method === 'PUT' && url === '/api/me/rating-votes/e1') return { body: { ok: true, value: { eventId: 'e1', stars: 5 } } };
      if (url === '/api/me/rating-votes/e2') return { status: 403, body: { ok: false, error: { code: 'forbidden', reason: 'no-stamp' } } };
      if (url === '/api/me/rating-votes/e3') return { status: 409, body: { ok: false, error: { code: 'conflict', reason: 'closed' } } };
      return { status: 404, body: { ok: false, error: { code: 'not_found' } } };
    });
    const svc = createHttpRating({ fetch: f });
    expect(await svc.vote('e1', 5)).toEqual({ ok: true, value: { eventId: 'e1', stars: 5 } });
    expect(f.mock.calls[0]![1].body).toBe(JSON.stringify({ stars: 5 }));
    expect(f.mock.calls[0]![1].credentials).toBe('include');
    expect(await svc.vote('e2', 3)).toMatchObject({ ok: false, error: { code: 'forbidden', reason: 'no-stamp' } });
    expect(await svc.vote('e3', 3)).toMatchObject({ ok: false, error: { code: 'conflict', reason: 'closed' } });
    expect(await svc.vote('zz', 3)).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('subscribe: public channel from the personal prefix; rating events reach the listener, junk is dropped', async () => {
    const t = fakeTransport();
    const names = createChannelNames();
    const f = fakeFetch(() => ({ body: { ok: true, value: PUBLIC } }));
    const svc = createHttpRating({ fetch: f, transport: t.transport, channels: names });
    const seen: unknown[] = [];
    const off = svc.subscribe((rows, total, mine) => seen.push([rows, total, mine]));
    await flush();
    expect(t.channels).toEqual([]);
    names.offer(TEST_CHANNELS);
    await flush();
    expect(t.channels).toEqual(['rating:spec_16_state']);
    const l = t.listeners.get('rating:spec_16_state')!;
    l.onEvent({ type: 'rating', id: 'r1', data: { rows: [ROW], totalVotes: 10 } } as never);
    l.onEvent({ type: 'rating', id: 'r2', data: { rows: [{ eventId: 5 }], totalVotes: 1 } } as never);
    l.onEvent({ type: 'nonsense' } as never);
    expect(seen).toEqual([[[ROW], 10, undefined]]);
    // reconnect without history → re-read of the public board
    l.onResync?.();
    await flush();
    expect(seen).toHaveLength(2);
    off();
    expect(t.listeners.size).toBe(0);
  });

  it('subscribe without a transport: re-reads the public board every minute while someone listens', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(() => ({ body: { ok: true, value: PUBLIC } }));
    const svc = createHttpRating({ fetch: f, transport: null });
    const onRows = vi.fn();
    const off = svc.subscribe(onRows);
    await vi.advanceTimersByTimeAsync(0);
    expect(onRows).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onRows).toHaveBeenCalledTimes(1);
    expect(onRows).toHaveBeenCalledWith([ROW], 10);
    expect(f.mock.calls.every(([u]) => u === '/api/rating')).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onRows).toHaveBeenCalledTimes(2);
    off();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(onRows).toHaveBeenCalledTimes(2);
  });
});
