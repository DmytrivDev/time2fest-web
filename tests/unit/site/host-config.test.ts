// Налаштування хоста в рантаймі (один пакет на дзеркало й time2fest.com, 2026-12-22): розбір `window.__T2F_HOST__`,
// запасний варіант без Worker-а, адреса realtime для транспорту береться в рантаймі, а не з літерала збірки.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FALLBACK_HOST, HOST_GLOBAL, hostConfig, isRealtimeUrl, isRehearsalHost, parseHostConfig, realtimeUrl } from '@/lib/site/hostConfig';

const created = vi.hoisted(() => [] as { url?: string }[]);
vi.mock('@/lib/api/http/realtime/transport', () => ({
  createRealtimeTransport: (o: { url?: string }) => {
    created.push(o);
    return { subscribe: () => () => {} };
  },
}));

const RT = 'wss://rt-rehearsal.time2fest.com/connection/websocket';

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)[HOST_GLOBAL];
  vi.unstubAllEnvs();
  vi.resetModules();
  created.length = 0;
});

describe('hostConfig', () => {
  it('розбирає значення від Worker-а', () => {
    expect(parseHostConfig({ class: 'rehearsal', realtimeUrl: RT, indexable: false })).toEqual({
      hostClass: 'rehearsal',
      realtimeUrl: RT,
      indexable: false,
    });
    expect(parseHostConfig({ class: 'production', realtimeUrl: null, indexable: true })).toEqual({
      hostClass: 'production',
      realtimeUrl: null,
      indexable: true,
    });
  });

  it('без Worker-а чи з дивним значенням — запасний варіант: без класу, без realtime, закрито', () => {
    for (const raw of [undefined, null, 'x', 1, {}, { class: 'staging' }]) expect(parseHostConfig(raw)).toEqual(FALLBACK_HOST);
    expect(hostConfig(undefined)).toEqual(FALLBACK_HOST);
    expect(hostConfig(window)).toEqual(FALLBACK_HOST);
  });

  it('адреса realtime — лише wss:// (ws:// — лише до локальної машини)', () => {
    expect(isRealtimeUrl(RT)).toBe(true);
    expect(isRealtimeUrl('ws://127.0.0.1:8000/connection/websocket')).toBe(true);
    expect(isRealtimeUrl('ws://rt.time2fest.com/x')).toBe(false);
    expect(isRealtimeUrl('https://rt.time2fest.com/x')).toBe(false);
    expect(isRealtimeUrl('javascript:alert(1)')).toBe(false);
    expect(parseHostConfig({ class: 'production', realtimeUrl: 'http://evil' }).realtimeUrl).toBeNull();
  });

  it('realtimeUrl: від хоста в рантаймі, інакше літерал збірки, інакше нічого', () => {
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', '');
    expect(realtimeUrl()).toBeUndefined();
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', 'ws://127.0.0.1:8000/connection/websocket');
    expect(realtimeUrl()).toBe('ws://127.0.0.1:8000/connection/websocket');
    (window as unknown as Record<string, unknown>)[HOST_GLOBAL] = { class: 'rehearsal', realtimeUrl: RT, indexable: false };
    expect(realtimeUrl()).toBe(RT);
    expect(isRehearsalHost()).toBe(true);
  });

  it('транспорт бере адресу хоста під час роботи сторінки (не з літерала збірки)', async () => {
    vi.stubEnv('NEXT_PUBLIC_REALTIME_URL', '');
    (window as unknown as Record<string, unknown>)[HOST_GLOBAL] = { class: 'production', realtimeUrl: 'wss://rt.time2fest.com/connection/websocket', indexable: true };
    const { getRealtimeTransport } = await import('@/lib/api/http/realtime');
    getRealtimeTransport();
    expect(created).toEqual([expect.objectContaining({ url: 'wss://rt.time2fest.com/connection/websocket' })]);
  });
});
