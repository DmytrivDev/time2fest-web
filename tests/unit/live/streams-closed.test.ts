/** Після свята на сайті немає живих ефірів (власник 2027-01-01): ні зі списку збірки, ні з відповіді сервера. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamSource } from '@/lib/data/types';

const load = async (streams: string) => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_STREAMS', streams);
  return { rule: await import('@/lib/live/streamsClosed'), data: (await import('@/lib/data/load')).getData() };
};
const count = (chains: Iterable<{ sources: readonly unknown[] }>) => [...chains].reduce((n, c) => n + c.sources.length, 0);
afterEach(() => vi.unstubAllEnvs());

describe('ефіри після свята', () => {
  it('off: список збірки порожній; типово - ні', async () => {
    expect(count((await load('off')).data.chainsByEventId.values())).toBe(0);
    expect(count((await load('')).data.chainsByEventId.values())).toBeGreaterThan(0);
  });
  it('живі ефіри прибрано, запис лишається', async () => {
    const { withoutLive } = (await load('off')).rule;
    const src = (id: string, extra: Partial<StreamSource>) => ({ id, isLive: true, status: 'live', ...extra }) as StreamSource;
    expect(withoutLive({ eventId: 'e', sources: [src('tv', {}), src('rec', { isRecording: true })] }).sources.map((s) => s.id)).toEqual(['rec']);
  });
});
