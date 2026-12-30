// The counter object on a fake storage: totals, uniques, the switch, the salt, what is forgotten.
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kyivDay, kyivDayEnd } from '../src/day';
import { HLL_M, hllCount, hllSlot } from '../src/hll';
import { SiteStats, type StatsEnv } from '../src/index';
import type { AddBody, SaltAnswer, TakeAnswer } from '../src/protocol';

const sha = (s: string) => new Uint8Array(createHash('sha256').update(s).digest());

describe('HyperLogLog', () => {
  it.each([0, 1, 10, 100, 1_000, 10_000, 200_000])('%i different hashes: within 5 %', (n) => {
    const regs = new Uint8Array(HLL_M);
    for (let i = 0; i < n; i += 1) {
      // The same person many times changes nothing.
      for (let again = 0; again < (n > 1000 ? 1 : 3); again += 1) {
        const [at, rank] = hllSlot(sha(`salt|${i}`));
        regs[at] = Math.max(regs[at]!, rank);
      }
    }
    expect(Math.abs(hllCount(regs) - n)).toBeLessThanOrEqual(Math.max(n <= 10 ? 0 : 2, n * 0.05));
  });
});

describe('Kyiv days', () => {
  it('turns at Kyiv midnight, winter and summer', () => {
    expect(kyivDay(Date.UTC(2026, 11, 30, 21, 59))).toBe('2026-12-30');
    expect(kyivDay(Date.UTC(2026, 11, 30, 22, 0))).toBe('2026-12-31');
    expect(kyivDay(Date.UTC(2027, 6, 1, 21, 0))).toBe('2027-07-02');
    expect(kyivDayEnd(Date.UTC(2026, 11, 30, 10, 7))).toBe(Date.UTC(2026, 11, 30, 22, 0));
  });
});

function world() {
  const disk = new Map<string, unknown>();
  const kv = new Map<string, { value: string; expiration: number }>();
  const storage = {
    get: async <T,>(k: string) => structuredClone(disk.get(k)) as T | undefined,
    list: async <T,>({ prefix }: { prefix: string }) => new Map([...disk].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v) as T])),
    put: async (e: Record<string, unknown>) => {
      expect(Object.keys(e).length).toBeLessThanOrEqual(128);
      for (const [k, v] of Object.entries(e)) disk.set(k, structuredClone(v));
    },
    delete: async (keys: string[]) => keys.filter((k) => disk.delete(k)).length,
  };
  const env: StatsEnv = {
    SITE_STATE: {
      get: async (k) => kv.get(k)?.value ?? null,
      put: async (k, value, { expiration }) => void kv.set(k, { value, expiration }),
    },
  };
  /** A fresh object over the same storage: what Cloudflare does after a quiet minute. */
  const start = async () => {
    let ready: Promise<unknown> = Promise.resolve();
    const o = new SiteStats({ storage, blockConcurrencyWhile: (run) => (ready = run()) as never }, env);
    await ready;
    const call = async <T,>(path: string, body?: unknown): Promise<T> =>
      (await o.fetch(new Request(`https://stats${path}`, body === undefined ? {} : { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))).json() as Promise<T>;
    return { call };
  };
  return { disk, kv, start };
}

const NOW = Date.UTC(2026, 11, 31, 10, 0);
const MIN = Math.floor(NOW / 60_000);
const add = (over: Partial<AddBody> = {}): AddBody => ({ day: '2026-12-31', minutes: { [MIN]: 3 }, countries: { UA: { v: 2, r: [1, 4, 9, 2] }, US: { v: 1, r: [1, 4] } }, steps: {}, ...over });
const day = (t: TakeAnswer, d: string) => t.days.find((x) => x.day === d)!;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('SiteStats', () => {
  it('adds up deliveries; one person in two countries is one of all; survives a restart', async () => {
    const w = world();
    const a = await w.start();
    await a.call('/add', add());
    await a.call('/add', add({ steps: { 'share-route': 2 } }));
    const b = await w.start();
    const t = await b.call<TakeAnswer>('/take');
    const rows = Object.fromEntries(day(t, '2026-12-31').rows.map(([c, v, p]) => [c, [v, p]]));
    expect(rows).toEqual({ UA: [4, 2], US: [2, 1], '*': [6, 2] });
    expect(day(t, '2026-12-31').steps).toEqual({ 'share-route': 2 });
    expect(t.minutes).toEqual([[MIN, 6]]);
    expect(t.enabled).toBe(true);
  });

  it('refuses garbage and other days, never throws on it', async () => {
    const { call } = await world().start();
    await call('/add', add({ day: '2026-12-01' }));
    await call('/add', { day: '2026-12-31', countries: { 'x y': { v: 1, r: [] }, UA: { v: -4, r: [99999, 3, 1.5, 2] } }, minutes: { 5: 1 }, steps: { evil: 3 } });
    const t = await call<TakeAnswer>('/take');
    expect(day(t, '2026-12-31')).toEqual({ day: '2026-12-31', rows: [['UA', 0, 0], ['*', 0, 0]], steps: {} });
    expect(t.minutes).toEqual([]);
  });

  it('off: counts nothing, gives no salt; on again: goes on', async () => {
    const w = world();
    const a = await w.start();
    await a.call('/enabled', '0');
    const b = await w.start();
    expect(await b.call<SaltAnswer>('/salt')).toMatchObject({ off: true });
    expect(await b.call('/add', add())).toMatchObject({ off: true });
    expect((await b.call<TakeAnswer>('/take')).days.every((d) => d.rows.length === 0)).toBe(true);
    await b.call('/enabled', '1');
    expect(await b.call('/add', add())).not.toHaveProperty('off');
  });

  it('asks one isolate in 15 s to carry the totals to the server, also while switched off', async () => {
    const { call } = await world().start();
    expect(await call('/add', add())).toMatchObject({ pump: true });
    expect(await call('/add', add())).not.toHaveProperty('pump');
    vi.setSystemTime(NOW + 15_000);
    expect(await call('/add', add())).toMatchObject({ pump: true });
    await call('/enabled', '0');
    vi.setSystemTime(NOW + 30_000);
    expect(await call('/salt')).toEqual({ off: true, pump: true });
    expect(await call('/salt')).toEqual({ off: true });
  });

  it('salt: one per Kyiv day, the same after a restart, expires with the day, never in the storage', async () => {
    const w = world();
    const a = await w.start();
    const [x, y] = await Promise.all([a.call<{ salt: string }>('/salt'), a.call<{ salt: string }>('/salt')]);
    expect(x.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(y.salt).toBe(x.salt);
    expect((await (await w.start()).call<{ salt: string }>('/salt')).salt).toBe(x.salt);
    expect(w.kv.get('stats-salt:2026-12-31')!.expiration).toBe(Date.UTC(2026, 11, 31, 22, 0) / 1000);
    vi.setSystemTime(NOW + 86_400_000);
    expect((await a.call<{ salt: string }>('/salt')).salt).not.toBe(x.salt);
    expect(JSON.stringify([...w.disk])).not.toContain(x.salt);
  });

  it('forgets registers and minutes: a day is gone after the next one', async () => {
    const w = world();
    const { call } = await w.start();
    await call('/add', add({ steps: { 'share-pass': 1 } }));
    vi.setSystemTime(NOW + 86_400_000);
    expect(day(await call<TakeAnswer>('/take'), '2026-12-31').rows).toHaveLength(3);
    vi.setSystemTime(NOW + 2 * 86_400_000);
    const t = await call<TakeAnswer>('/take');
    expect(t.days.every((d) => d.rows.length === 0)).toBe(true);
    expect(t.minutes).toEqual([]);
    expect([...w.disk.keys()].filter((k) => k !== 'minutes')).toEqual([]);
  });

  it('many deliveries a minute → isolates collect longer, never past 25 s', async () => {
    const { call } = await world().start();
    const first = await call<{ delayMs: number }>('/add', add());
    let last = first;
    for (let i = 0; i < 700; i += 1) last = await call('/add', add({ countries: {} }));
    expect([first.delayMs, last.delayMs]).toEqual([10_000, 25_000]);
  });
});
