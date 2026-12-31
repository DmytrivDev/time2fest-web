// @vitest-environment jsdom
/**
 * Коли трансляція стає на місце сцени (рішення власника 2026-12-28): святкування — за 60 хв до півночі місця, телеефір — за 30,
 * вебкамера — за 10 і лише коли кращого немає; святкування шести головних
 * місць — щойно пішло; вибір людини — завжди як обрано. Власник 2026-12-31: у місць найближчої півночі будь-яка трансляція - одразу;
 * ефір іде далі через 5 хв після півночі, а де був лише відлік - через 1 хв. Чотири поверхні: головна, сторінка країни, кімната, режим вечірки.
 */
import { act, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getData } from '@/lib/data/load';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { airAway } from '@/lib/live/airHint';
import { TimeMachine } from '@/lib/time/timeMachine';
import { messages, stubBrowserApis } from '../us1/render';

const h = vi.hoisted(() => ({ chains: new Map() as Map<string, unknown>, path: '/', yt: null as null | { onError?: (c: number) => void }, created: 0, loads: [] as string[], unmuted: 0 }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('@/lib/api/hooks/live', async (orig) => {
  const real = await orig<typeof import('@/lib/api/hooks/live')>();
  let last: { chains: unknown; data: unknown } | null = null;
  const live = () => {
    if (last?.chains !== h.chains) last = { chains: h.chains, data: real.withChains(getData(), h.chains as never) };
    return last!.data as never;
  };
  return { ...real, getStreamChains: () => h.chains, useStreamChains: () => h.chains, useLiveData: live };
});
vi.mock('@/lib/player/youtubeApi', async (orig) => ({
  ...(await orig<object>()),
  createYouTubePlayer: vi.fn(async (_m: HTMLElement, o: { videoId: string; handlers?: typeof h.yt }) => {
    h.created += 1;
    h.yt = o.handlers ?? null;
    h.loads.push(o.videoId);
    return { videoId: null, load: (id: string) => h.loads.push(id), cue() {}, play() {}, pause() {}, mute() {}, unMute: () => (h.unmuted += 1), isMuted: () => true, isAudible: () => false, getIframe: () => null, destroy() {} };
  }),
}));

const { BroadcastController, computeBroadcast, useBroadcast } = await import('@/lib/player/BroadcastController');
const { PlayerProvider, usePlayer, usePlayerActions } = await import('@/lib/player/PlayerProvider');
const { PlayerHost } = await import('@/components/player/PlayerHost');
const { PlayerSlot } = await import('@/components/player/PlayerSlot');
const { useCountryPlayer } = await import('@/components/country/useCountryPlayer');
const { RoomWindowPlayer } = await import('@/components/room/parts/RoomWindowPlayer');
const { sceneIdOf } = await import('@/lib/live/sceneId');
const { roomChainInput } = await import('@/components/room/roomShare');
const { currentAirEvent } = await import('@/lib/engine/currentAirEvent');

const MIN = 60_000;
const data = getData();
const ev = (id: string) => data.eventsById.get(id)!;
const src = (id: string, p: Partial<StreamSource> = {}): StreamSource =>
  ({ id, platform: 'youtube', videoId: id, url: '', kind: 'main', title: { uk: id }, order: 0, status: 'live', embeddable: true, isLive: true, ...p }) as StreamSource;
const CAM = { kind: 'webcam', order: 1000 } as const;
const TV = { kind: 'tv', order: 500 } as const;
const setChains = (map: Record<string, StreamSource[]>) => {
  h.chains = new Map(Object.entries(map).map(([eventId, sources]) => [eventId, { eventId, sources } as StreamChain]));
};

type Probe = { player: ReturnType<typeof usePlayer>; actions: ReturnType<typeof usePlayerActions>; air: ReturnType<typeof useBroadcast> | null; country: ReturnType<typeof useCountryPlayer> | null };
const p = {} as Probe;
const probe = (next: Partial<Probe>) => void Object.assign(p, next);
function Air() {
  const player = usePlayer();
  const actions = usePlayerActions();
  const air = useBroadcast();
  probe({ player, actions, air });
  const { suspend } = air;
  useEffect(() => suspend(false), [suspend]);
  return <PlayerSlot id="main" />;
}
function Country({ iso, now }: { iso: string; now: number }) {
  const player = usePlayer();
  const actions = usePlayerActions();
  const live = { ...data, chainsByEventId: h.chains as never };
  const country = useCountryPlayer({ data: live, iso, country: data.countriesByIso.get(iso)!, now, known: true, minute: now });
  probe({ player, actions, country });
  return <PlayerSlot id="main" />;
}
/** Час перемикає «машина часу» — той самий годинник, що на сайті (`useNow`). */
function clock(ui: (now: number) => ReactElement, at: number) {
  const machine = new TimeMachine({ at, speed: 0 });
  const tree = (now: number) => (
    <NextIntlClientProvider locale="uk" messages={messages as never}>
      <TimeProvider source={machine}>{ui(now)}</TimeProvider>
    </NextIntlClientProvider>
  );
  const r = render(tree(at));
  return {
    ...r,
    go(now: number) {
      act(() => machine.set({ at: now }));
      r.rerender(tree(now));
    },
  };
}
function mount(kind: 'air' | string, at: number) {
  return clock(
    (now) => (
      <PlayerProvider>
        {kind === 'air' ? (
          <BroadcastController>
            <Air />
          </BroadcastController>
        ) : (
          <Country iso={kind} now={now} />
        )}
        <PlayerHost />
      </PlayerProvider>
    ),
    at,
  );
}
/** Що на екрані: id джерела або «scene». */
const shown = () => (p.player.selection?.kind === 'source' ? p.player.selection.source.id : (p.player.selection?.kind ?? null) === 'countdown-scene' ? 'scene' : (p.player.selection?.kind ?? null));

beforeAll(() => stubBrowserApis());
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  Object.assign(h, { path: '/', yt: null, created: 0, loads: [], unmuted: 0 });
});

const BKK = 'evt_bangkok_2027';
const T = ev(BKK).midnightMs;

describe.each([
  ['головна', 'air', '/'],
  ['режим вечірки', 'air', '/tv'],
  ['сторінка країни', 'TH', '/countries/thailand'],
])('%s: звичайне місце (Бангкок)', (_n, kind, path) => {
  beforeEach(() => {
    h.path = path;
    setChains({ [BKK]: [src('tv', TV), src('cam', CAM)] });
  });

  it('найближча північ: телеефір - одразу, без звуку', async () => {
    mount(kind, T - 50 * MIN);
    await waitFor(() => expect(shown()).toBe('tv'));
    expect(p.player.eventId).toBe(BKK);
    await waitFor(() => expect(h.created).toBe(1));
    expect(h.unmuted).toBe(0); // без звуку, поки людина не вмикала
  });

  it('вебкамера з’явилась - одразу вона; далі телеефір, далі святкування замінює і камеру, і телеефір', async () => {
    setChains({});
    const r = mount(kind, T - 50 * MIN);
    await waitFor(() => expect(shown()).toBe('scene'));
    setChains({ [BKK]: [src('cam', CAM)] });
    r.go(T - 49 * MIN);
    await waitFor(() => expect(shown()).toBe('cam'));
    setChains({ [BKK]: [src('tv', TV), src('cam', CAM)] });
    r.go(T - 9 * MIN);
    await waitFor(() => expect(shown()).toBe('tv'));
    setChains({ [BKK]: [src('main'), src('tv', TV), src('cam', CAM)] });
    r.go(T - 8 * MIN);
    await waitFor(() => expect(shown()).toBe('main'));
  });

  it('святкування, що ще не почалось, телеефір не тримає: T-29 — телеефір, пішло — воно', async () => {
    const late = src('main', { status: 'expected', isLive: false, startsAt: new Date(T - 20 * MIN).toISOString() });
    setChains({ [BKK]: [late, src('tv', TV)] });
    const r = mount(kind, T - 29 * MIN);
    await waitFor(() => expect(shown()).toBe('tv'));
    setChains({ [BKK]: [src('main'), src('tv', TV)] });
    r.go(T - 19 * MIN);
    await waitFor(() => expect(shown()).toBe('main'));
  });

  it('трансляція з’явилась о T-7 — одразу; відмовила о T-3 — наступна, далі сцена', async () => {
    setChains({});
    const r = mount(kind, T - 8 * MIN);
    await waitFor(() => expect(shown()).toBe('scene'));
    setChains({ [BKK]: [src('main'), src('cam', CAM)] });
    r.go(T - 7 * MIN);
    await waitFor(() => expect(shown()).toBe('main'));
    await waitFor(() => expect(h.yt).not.toBeNull());
    r.go(T - 3 * MIN);
    act(() => h.yt!.onError?.(150));
    await waitFor(() => expect(shown()).toBe('cam'));
    act(() => h.yt!.onError?.(150));
    await waitFor(() => expect(shown()).toBe('scene'));
  });

  it('обрана сцена лишається; обрана трансляція грає одразу', async () => {
    const pick = (sourceId: string) =>
      act(() => (kind === 'air' ? p.air!.watch({ eventId: BKK, sourceId }) : p.country!.select({ eventId: BKK, id: sourceId, countryIso: 'TH' } as never)));
    setChains({ [BKK]: [src('main', TV), src('cam', CAM)] });
    const start = kind === 'air' ? T - 44 * MIN : T - 60 * MIN; // ефір веде місце з T-45
    const r = mount(kind, start);
    await waitFor(() => expect(shown()).toBe('main'));
    pick('cam');
    await waitFor(() => expect(shown()).toBe('cam'));
    pick(sceneIdOf(BKK));
    await waitFor(() => expect(p.player.scene).toBe(true));
    r.go(T - 10 * MIN);
    await waitFor(() => expect(shown()).toBe('scene'));
    pick('main');
    await waitFor(() => expect(shown()).toBe('main'));
  });
});

it('сторінка країни, звичайне місце: святкування — о T-60, а не раніше', async () => {
  h.path = '/countries/thailand';
  setChains({ [BKK]: [src('main'), src('tv', TV)] });
  const r = mount('TH', T - 61 * MIN);
  await waitFor(() => expect(shown()).toBe('scene'));
  r.go(T - 60 * MIN);
  await waitFor(() => expect(shown()).toBe('main'));
});

describe('вибір людини на головній (власник 2026-12-28)', () => {
  const HK = ev('evt_hong-kong_2027').midnightMs;
  beforeEach(() => setChains({ [BKK]: [src('bkk')], 'evt_hong-kong_2027': [src('hk')] }));
  it('чекає на Бангкок — Бангкок грає й через передачу ефіру; його північ минула — знову ефір', async () => {
    const r = mount('air', HK - 5 * MIN);
    await waitFor(() => expect(shown()).toBe('hk'));
    act(() => p.air!.watch({ eventId: BKK, sourceId: 'bkk' }));
    await waitFor(() => expect(shown()).toBe('bkk'));
    r.go(HK + 14 * MIN);
    r.go(T + 14 * MIN);
    await waitFor(() => expect(p.air!.watching?.event.id).toBe(BKK));
    expect(shown()).toBe('bkk');
    r.go(T + 15 * MIN + 1_000);
    await waitFor(() => expect(p.air!.watching).toBeNull());
    expect(p.player.eventId).not.toBe(BKK);
  });
  it('свято вже минуло — лише до найближчої передачі ефіру', async () => {
    const r = mount('air', T - 20 * MIN);
    await waitFor(() => expect(p.player.eventId).toBe(BKK));
    act(() => p.air!.watch({ eventId: 'evt_hong-kong_2027', sourceId: 'hk' }));
    await waitFor(() => expect(shown()).toBe('hk'));
    r.go(T + 15 * MIN + 1_000);
    await waitFor(() => expect(p.air!.watching).toBeNull());
  });
  it('смуга повернення: увесь час до півночі ефіру й до передачі; після останньої півночі - ні', () => {
    const out = HK + 15 * MIN;
    expect(airAway(HK, out, 0)).toBe(false);
    expect(airAway(HK, out, HK - 600 * MIN)).toBe(true);
    expect(airAway(HK, out, HK + 14 * MIN)).toBe(true);
    expect(airAway(HK, out, out)).toBe(false);
    expect(airAway(HK, null, HK - MIN)).toBe(true);
    expect(airAway(HK, null, HK)).toBe(false);
  });
});

const DUBAI = 'evt_dubai_2027';
const KABUL = 'evt_kabul_2027';
const D = ev(DUBAI).midnightMs;
const prev = ev(KABUL).midnightMs; // північ попереднього поясу (UTC+4:30)

describe('шість головних місць', () => {
  it('наживо за 3 год: сторінка країни — одразу трансляція; лише вебкамера — сцена до T-30', async () => {
    setChains({ [DUBAI]: [src('cam', CAM), src('dubai', { order: 1 })] });
    const r = mount('AE', D - 180 * MIN);
    await waitFor(() => expect(shown()).toBe('dubai'));
    r.unmount();
    setChains({ [DUBAI]: [src('cam', CAM), src('tv', { kind: 'tv', order: 500 })] });
    const c = mount('AE', D - 31 * MIN);
    await waitFor(() => expect(shown()).toBe('scene'));
    c.go(D - 29 * MIN);
    await waitFor(() => expect(shown()).toBe('tv'));
  });

  it('святкування відмовило за 3 год — запас ще чекає: сцена', async () => {
    setChains({ [DUBAI]: [src('dubai'), src('cam', CAM)] });
    mount('AE', D - 180 * MIN);
    await waitFor(() => expect(h.yt).not.toBeNull());
    act(() => h.yt!.onError?.(150));
    await waitFor(() => expect(shown()).toBe('scene'));
  });

  it.each(['/', '/tv'])('ефір %s: наживо за 3 год — ще попередній пояс; +4 хв — він, +6 хв — Дубай', async (path) => {
    h.path = path;
    setChains({ [DUBAI]: [src('dubai')], [KABUL]: [src('kabul')] });
    const r = mount('air', D - 180 * MIN);
    await waitFor(() => expect(p.player.eventId).not.toBeNull());
    expect(p.player.eventId).not.toBe(DUBAI);
    r.go(prev + 4 * MIN);
    await waitFor(() => expect(p.player.eventId).toBe(KABUL));
    r.go(prev + 6 * MIN);
    await waitFor(() => expect(shown()).toBe('dubai'));
  });

  it('ефір: наступне місце — о +5, а де був лише відлік - о +1', () => {
    const at = (min: number, map: Record<string, StreamSource[]>, midnight = prev) => {
      setChains(map);
      return currentAirEvent(midnight + min * MIN, data, h.chains as never).event?.id;
    };
    const kabul = { [KABUL]: [src('kabul', CAM)] };
    expect(at(4.9, { ...kabul, [DUBAI]: [src('dubai')] })).toBe(KABUL);
    expect(at(5, kabul)).toBe(DUBAI);
    expect(at(0.9, { [DUBAI]: [src('dubai')] })).toBe(KABUL);
    expect(at(1, { [DUBAI]: [src('dubai')] })).toBe(DUBAI);
    expect(at(1, {})).toBe(DUBAI);
    expect(at(0.9, { [BKK]: [src('bkk')] }, ev('evt_hong-kong_2027').midnightMs)).toBe('evt_hong-kong_2027');
    expect(at(1, { [BKK]: [src('bkk')] }, ev('evt_hong-kong_2027').midnightMs)).toBe(BKK);
  });

  it('Париж серед ~50 місць поясу — перший і на головній, і в режимі вечірки', () => {
    const paris = ev('evt_paris_2027');
    const others = data.events.filter((e) => e.midnightMs === paris.midnightMs && e.id !== paris.id);
    setChains({ ...Object.fromEntries(others.map((e) => [e.id, [src(`s-${e.id}`)]])), [paris.id]: [src('paris', { kind: 'tv', order: 7 })] });
    for (const party of [null, { facebookConsent: false }]) {
      expect(computeBroadcast(paris.midnightMs - 40 * MIN, null, h.chains as never, data, party).current?.event.id).toBe(paris.id);
    }
  });
});

describe('вікно кімнати', () => {
  const Window = ({ auto, id = 'main' }: { auto: boolean; id?: string }) => (
    <RoomWindowPlayer slot={1} eventId={BKK} sources={(h.chains.get(BKK) as StreamChain).sources} preferredSourceId={id} auto={auto} title="Бангкок" started hasSound={false} soundAllowed onStart={() => undefined} />
  );
  const state = (c: HTMLElement) => c.querySelector('[data-player-slot]')!.getAttribute('data-player-state');

  it('місце: доки попереду ближча північ - сцена, далі телеефір одразу, без звуку; обрана трансляція - одразу', async () => {
    setChains({ [BKK]: [src('main', TV)] });
    const r = clock(() => <Window auto />, T - 61 * MIN);
    expect(state(r.container)).toBe('fallback');
    await waitFor(() => expect(r.container.querySelector('[data-room-scene]')).not.toBeNull());
    expect(h.created).toBe(0);
    r.go(T - 59 * MIN);
    await waitFor(() => expect(h.created).toBe(1));
    expect(state(r.container)).toBe('video');
    expect(h.unmuted).toBe(0);
    r.unmount();
    const x = clock(() => <Window auto={false} />, T - 60 * MIN);
    expect(state(x.container)).toBe('video');
  });

  it('ланцюжок головного вікна: сцена, обрана трансляція, місце', () => {
    setChains({ [BKK]: [src('main')] });
    const live = { ...data, chainsByEventId: h.chains as never };
    expect(roomChainInput(live, BKK, sceneIdOf(BKK))).toEqual({ eventId: BKK, sources: [], scene: true });
    expect(roomChainInput(live, BKK, 'main').explicit).toBe(true);
    expect(roomChainInput(live, BKK, 'main', true).explicit).toBeUndefined();
  });
});
