// @vitest-environment jsdom
/**
 * Сторінка країни йде за сервером (2026-12-25): сторінка стартує зі списком трансляцій зі збірки; свіжий список із сервера,
 * знайдена чи зупинена трансляція доходять до плеєра, а не чекають дії людини чи перезавантаження.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getData } from '@/lib/data/load';
import type { Dataset, StreamChain, StreamSource } from '@/lib/data/types';
import type { ReactNode } from 'react';
import { TimeProvider } from '@/lib/time/TimeProvider';
import type { PlayerChainInput } from '@/lib/player/PlayerProvider';

const h = vi.hoisted(() => ({ chain: null as unknown, calls: [] as unknown[] }));
const setChain = (c: PlayerChainInput) => {
  h.chain = c;
  h.calls.push(c);
};
const actions = { setChain };
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('@/components/room/hooks/useRoomViewport', () => ({ useAddToRoom: () => vi.fn() }));
vi.mock('@/lib/player/PlayerProvider', async (orig) => ({
  ...(await orig<object>()),
  useOptionalPlayer: () => ({ eventId: (h.chain as PlayerChainInput | null)?.eventId ?? null, selection: null }),
  useOptionalPlayerActions: () => actions,
}));

const { useCountryPlayer } = await import('@/components/country/useCountryPlayer');

const base = getData();
const EV = 'evt_tokyo_2027';
const now = base.eventsById.get(EV)!.midnightMs - 3 * 3_600_000;
const seed = base.chainsByEventId.get(EV)!.sources[0]!;
const src = (id: string, kind: StreamSource['kind']): StreamSource => ({ ...seed, id, videoId: id, kind, status: 'live', startsAt: undefined }) as StreamSource;
const withSources = (...sources: StreamSource[]): Dataset => ({ ...base, chainsByEventId: new Map(base.chainsByEventId).set(EV, { eventId: EV, sources } as StreamChain) });
const last = () => h.calls.at(-1) as PlayerChainInput;

const mount = (data: Dataset) =>
  renderHook((p: { data: Dataset }) => useCountryPlayer({ data: p.data, iso: 'JP', country: base.countriesByIso.get('JP')!, now, known: true, minute: now }), { initialProps: { data }, wrapper: ({ children }: { children: ReactNode }) => <TimeProvider override={{ at: now, frozen: true }}>{children}</TimeProvider> });

beforeEach(() => {
  h.chain = null;
  h.calls = [];
});

describe('сторінка країни: список трансляцій із сервера', () => {
  it('свіжий список замінює список зі збірки; той самий список удруге плеєр не чіпає', () => {
    const page = mount(withSources(src('old', 'main')));
    expect(last().sources.map((s) => s.id)).toEqual(['old']);
    const fresh = withSources(src('cam', 'webcam'));
    page.rerender({ data: fresh });
    expect(last()).toEqual({ eventId: EV, sources: fresh.chainsByEventId.get(EV)!.sources });
    const n = h.calls.length;
    page.rerender({ data: fresh });
    expect(h.calls).toHaveLength(n);
  });

  it('вибір людини лишається; зникла обрана трансляція — головне святкування', () => {
    const page = mount(withSources(src('main', 'main'), src('cam', 'webcam')));
    act(() => page.result.current.select({ eventId: EV, id: 'cam', countryIso: 'JP' } as never));
    page.rerender({ data: withSources(src('main', 'main'), src('cam', 'webcam'), src('new', 'webcam')) });
    expect(last().preferredSourceId).toBe('cam');
    expect(last().sources).toHaveLength(3);
    page.rerender({ data: withSources(src('main', 'main')) });
    expect(last().preferredSourceId).toBe('main');
  });

  it('режим «Відлік»: новий список сцену не знімає', () => {
    const page = mount(withSources(src('main', 'main')));
    act(() => page.result.current.setMode(true));
    page.rerender({ data: withSources(src('new', 'main')) });
    expect(last().sources).toEqual([]);
    act(() => page.result.current.setMode(false));
    expect(last().sources.map((s) => s.id)).toEqual(['new']);
  });
});
