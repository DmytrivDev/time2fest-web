/** Новий гість: одна особа, хоч скільки запитів стартує разом (2026-12-29). */
import { describe, expect, it } from 'vitest';
import { createSiteFetch, DEVICE_MARK } from '@/lib/api/http/siteFetch';

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(marked = false) {
  const store = new Map<string, string>(marked ? [[DEVICE_MARK, '1000']] : []);
  const started: string[] = [];
  const finish: Record<string, () => void> = {};
  const f = createSiteFetch({
    now: () => 2000,
    storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }),
    fetch: ((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      started.push(key);
      return new Promise((done) => (finish[key] = () => done(new Response('{}'))));
    }) as typeof fetch,
  });
  return { f, started, finish, store };
}

describe('siteFetch', () => {
  it('без пристрою: спершу один запит, решта - після нього', async () => {
    const { f, started, finish, store } = setup();
    void f('/api/me/stamps');
    void f('/api/rating');
    await tick();
    expect(started).toEqual(['GET /api/me/profile']);
    finish['GET /api/me/profile']!();
    await tick();
    await tick();
    expect(started.slice(1).sort()).toEqual(['GET /api/me/stamps', 'GET /api/rating']);
    expect(store.get(DEVICE_MARK)).toBe('2000');
  });

  it('пристрій є: читання не чекають, запити зі створенням гостя - по одному', async () => {
    const { f, started, finish } = setup(true);
    void f('/api/me/orders');
    void f('/api/presence', { method: 'POST' });
    void f('/api/me/stamps');
    await tick();
    expect(started).toEqual(['GET /api/me/orders', 'GET /api/me/stamps']);
    finish['GET /api/me/orders']!();
    await tick();
    await tick();
    expect(started).toContain('POST /api/presence');
    void f('/api/chat/send', { method: 'POST' });
    await tick();
    expect(started).toContain('POST /api/chat/send');
  });

  it('після виходу з акаунта гість заводиться заново по одному', async () => {
    const { f, started, finish } = setup(true);
    void f('/api/presence', { method: 'POST' });
    await tick();
    finish['POST /api/presence']!();
    void f('/api/auth/sign-out', { method: 'POST' });
    await tick();
    void f('/api/me/orders');
    void f('/api/chat/send', { method: 'POST' });
    await tick();
    expect(started).toContain('GET /api/me/orders');
    expect(started).not.toContain('POST /api/chat/send');
  });
});
