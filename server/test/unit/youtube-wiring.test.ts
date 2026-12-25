/** SPEC-22b: the YouTube source per class (real in production with the key) and the smoke command, without a network. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { youtubeAdapterFor, youtubeWiringFor } from '../../src/adapters/youtubeWiring';
import { firstVideoId, runYoutubeSmoke, STREAMS_JSON, type SmokePorts } from '../../src/cli/youtubeSmoke';
import { LIVE_DEFAULTS } from '../../src/domain/live/config';
import type { QuotaState } from '../../src/domain/live/quota';
import type { QuotaStore } from '../../src/live/ports';

const KEY = 'AIzaFAKE-smoke-key-never-printed'; // check-secrets: allow fake YouTube key for the wiring unit test
const BASE = 'http://127.0.0.1:4199';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: unknown) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  return calls;
}

describe('YouTube adapter per class', () => {
  it('test is always fake (AC-39), rehearsal is real only with the key (SPEC-21b), production is real', () => {
    expect(youtubeAdapterFor('test', { T2F_YOUTUBE_API_KEY: KEY })).toBe('fake');
    expect(youtubeAdapterFor('rehearsal', {})).toBe('fake');
    expect(youtubeAdapterFor('rehearsal', { T2F_YOUTUBE_API_KEY: KEY })).toBe('real');
    expect(youtubeAdapterFor('production', {})).toBe('real');
  });

  it('production with the key: the real source, the key in the header, the default base URL', async () => {
    const w = youtubeWiringFor('production', { T2F_YOUTUBE_API_KEY: KEY });
    expect(w.adapter).toBe('real');
    expect(w.missing).toBeUndefined();
    expect(w.source).toBeDefined();
    const calls = stubFetch(200, { items: [] });
    await w.source!.list(['zMCea32gpmg']);
    expect(calls[0]!.url.startsWith('https://www.googleapis.com/youtube/v3/videos?')).toBe(true);
    expect(calls[0]!.url).not.toContain(KEY);
    expect(calls[0]!.headers['X-Goog-Api-Key']).toBe(KEY);
  });

  it('production with the key and a base URL uses that base', async () => {
    const w = youtubeWiringFor('production', { T2F_YOUTUBE_API_KEY: KEY, T2F_YOUTUBE_BASE_URL: BASE });
    const calls = stubFetch(200, { items: [] });
    await w.source!.list(['zMCea32gpmg']);
    expect(calls[0]!.url.startsWith(`${BASE}/youtube/v3/videos?`)).toBe(true);
  });

  it('production without the key: no source and the code only', () => {
    expect(youtubeWiringFor('production', {})).toEqual({ adapter: 'real', missing: 'youtube_key_missing' });
    expect(youtubeWiringFor('production', { T2F_YOUTUBE_BASE_URL: BASE })).toEqual({ adapter: 'real', missing: 'youtube_key_missing' });
  });

  it('test stays fake: a source only with the base URL, never the key', async () => {
    expect(youtubeWiringFor('test', { T2F_YOUTUBE_API_KEY: KEY })).toEqual({ adapter: 'fake' });
    const w = youtubeWiringFor('test', { T2F_YOUTUBE_BASE_URL: BASE, T2F_YOUTUBE_API_KEY: KEY });
    expect(w.adapter).toBe('fake');
    const calls = stubFetch(200, { items: [] });
    await w.source!.list(['zMCea32gpmg']);
    expect(calls[0]!.headers['X-Goog-Api-Key']).toBeUndefined();
  });
});

function memQuota(): QuotaStore & { charged: number } {
  const store = {
    charged: 0,
    async read(): Promise<QuotaState> {
      return {};
    },
    async charge(_day: string, _key: string, units: number) {
      store.charged += units;
      return store.charged;
    },
    async usedOf() {
      return [];
    },
    async markExceeded() {
      return true;
    },
    async mark80() {
      return true;
    },
  };
  return store;
}

const VIDEO_ITEM = { id: 'zMCea32gpmg', snippet: { channelId: 'UCx', liveBroadcastContent: 'live' }, status: { privacyStatus: 'public', embeddable: true } };

async function smoke(status: number, body: unknown, over: Partial<SmokePorts> = {}) {
  const lines: string[] = [];
  const calls = stubFetch(status, body);
  const quota = memQuota();
  const source = youtubeWiringFor('production', { T2F_YOUTUBE_API_KEY: KEY }).source;
  const code = await runYoutubeSmoke(
    { ...(source ? { source } : {}), quota, cfg: LIVE_DEFAULTS, caller: { envClass: 'production', adapter: 'real' }, close: async () => {}, ...over },
    { streamsText: readFileSync(STREAMS_JSON, 'utf8'), now: () => Date.parse('2026-12-23T12:00:00Z'), out: (l) => lines.push(l) },
  );
  return { code, lines, calls, quota };
}

describe('youtube smoke command', () => {
  it('reads a public video id from data/streams.json', () => {
    expect(firstVideoId(readFileSync(STREAMS_JSON, 'utf8'))).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(firstVideoId('not json')).toBeNull();
  });

  it('one call, one unit charged, prints only ok 2xx', async () => {
    const r = await smoke(200, { items: [VIDEO_ITEM] });
    expect(r.code).toBe(0);
    expect(r.lines).toEqual(['youtube-smoke: ok 2xx']);
    expect(r.calls).toHaveLength(1);
    expect(r.quota.charged).toBe(1);
  });

  it.each([
    [403, { error: { errors: [{ reason: 'quotaExceeded' }] } }, 'youtube-smoke: error quota-exceeded'],
    [400, { error: { message: `bad key ${KEY}` } }, 'youtube-smoke: error invalid'],
    [503, {}, 'youtube-smoke: error unavailable'],
  ])('HTTP %i prints the code only', async (status, body, line) => {
    const r = await smoke(status, body);
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([line]);
  });

  it('never prints the key, the URL, the video id or the body', async () => {
    for (const [status, body] of [
      [200, { items: [VIDEO_ITEM] }],
      [400, { error: { message: KEY } }],
    ] as const) {
      const r = await smoke(status, body);
      const text = r.lines.join('\n');
      expect(text).not.toContain(KEY);
      expect(text).not.toContain('googleapis');
      expect(text).not.toContain('zMCea32gpmg');
      expect(text).not.toContain('error":');
    }
  });

  it('without a source: no call, error no-source', async () => {
    const r = await smoke(200, {}, { source: undefined });
    expect(r.code).toBe(2);
    expect(r.lines).toEqual(['youtube-smoke: error no-source']);
    expect(r.calls).toHaveLength(0);
    expect(r.quota.charged).toBe(0);
  });
});
