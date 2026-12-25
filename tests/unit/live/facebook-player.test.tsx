// @vitest-environment jsdom
/**
 * Плеєр Facebook (SPEC-21b): до згоди iframe немає ніде; після згоди — у головному плеєрі, режимі вечірки й вікні кімнати;
 * наш звук на нього не діє; зміна джерела чи сторінки прибирає його, а YouTube під ним не грає.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, type ReactElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getData } from '@/lib/data/load';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { TimeMachine } from '@/lib/time/timeMachine';
import { useGuestStore } from '@/stores/guest';
import { messages, stubBrowserApis } from '../us1/render';

const h = vi.hoisted(() => ({ chains: new Map() as Map<string, unknown>, path: '/', calls: [] as string[], muted: true }));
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
  createYouTubePlayer: vi.fn(async (_m: HTMLElement, o: { videoId: string }) => {
    h.calls.push(`create:${o.videoId}`);
    const log = (c: string) => () => void h.calls.push(c);
    return {
      videoId: null, load: (id: string) => h.calls.push(`load:${id}`), cue() {}, play: log('play'), pause: log('pause'), destroy: log('destroy'),
      mute: () => { h.muted = true; h.calls.push('mute'); }, unMute: () => { h.muted = false; h.calls.push('unMute'); },
      isMuted: () => h.muted, isAudible: () => !h.muted, getIframe: () => null,
    };
  }),
}));

const { BroadcastController, useBroadcast } = await import('@/lib/player/BroadcastController');
const { PlayerProvider, usePlayer, usePlayerActions } = await import('@/lib/player/PlayerProvider');
const { PlayerHost } = await import('@/components/player/PlayerHost');
const { PlayerSlot } = await import('@/components/player/PlayerSlot');
const { PlayerFallback } = await import('@/components/tv/TvScreen');
const { RoomWindowPlayer, roomPlayers } = await import('@/components/room/parts/RoomWindowPlayer');

const BKK = 'evt_bangkok_2027';
const T = getData().eventsById.get(BKK)!.midnightMs;
const src = (id: string, p: Partial<StreamSource> = {}): StreamSource =>
  ({ id, platform: 'youtube', videoId: id, url: '', kind: 'tv', title: { uk: id }, order: 0, status: 'live', embeddable: true, isLive: true, ...p }) as StreamSource;
const FB = src('fb', { platform: 'facebook', videoId: undefined, url: 'https://www.facebook.com/video.php?v=1234567890', order: 900 });
const setChain = (...sources: StreamSource[]) => void (h.chains = new Map([[BKK, { eventId: BKK, sources } as StreamChain]]));
const frames = () => [...document.querySelectorAll<HTMLIFrameElement>('iframe')].filter((f) => f.src.includes('facebook'));

const p = {} as { player: ReturnType<typeof usePlayer>; actions: ReturnType<typeof usePlayerActions>; air: ReturnType<typeof useBroadcast> };
const probe = (next: typeof p) => void Object.assign(p, next);
function Air({ slot = true }: { slot?: boolean }) {
  const player = usePlayer();
  const actions = usePlayerActions();
  const air = useBroadcast();
  probe({ player, actions, air });
  const { suspend } = air;
  useEffect(() => suspend(false), [suspend]);
  return slot ? <PlayerSlot id="main" fallback={<PlayerFallback ready={air.ready} current={air.watching ?? air.current} view={air.air?.view} />} /> : null;
}
function clock(ui: () => ReactElement, at: number) {
  const machine = new TimeMachine({ at, speed: 0 });
  const tree = () => (
    <NextIntlClientProvider locale="uk" messages={messages as never}>
      <TimeProvider source={machine}>{ui()}</TimeProvider>
    </NextIntlClientProvider>
  );
  const r = render(tree());
  return { ...r, again: () => r.rerender(tree()) };
}
const mount = (slot = { on: true }) =>
  clock(() => (
    <PlayerProvider>
      <BroadcastController>
        <Air slot={slot.on} />
      </BroadcastController>
      <PlayerHost />
    </PlayerProvider>
  ), T - 10 * 60_000);
const consent = (on: boolean) => act(() => useGuestStore.getState().setConsent({ facebookVideo: on }));

beforeAll(() => stubBrowserApis());
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  Object.assign(h, { path: '/', calls: [], muted: true });
  consent(false);
});

describe('головний плеєр', () => {
  it('картка згоди → «Дозволити» → iframe з мінімальними правами; згоду забрали — iframe зник', async () => {
    setChain(FB);
    mount();
    const allow = await screen.findByRole('button', { name: 'Дозволити' });
    expect(frames()).toHaveLength(0);
    expect(document.documentElement.innerHTML).not.toContain('facebook.com');
    fireEvent.click(allow);
    await waitFor(() => expect(frames()).toHaveLength(1));
    const f = frames()[0]!;
    expect(f.closest('[data-player-slot="main"]')).not.toBeNull();
    expect(f.title).toBe('Відео з Facebook');
    expect(f.getAttribute('referrerpolicy')).toBe('strict-origin');
    expect(document.querySelector('script[src*="facebook"]')).toBeNull();
    expect(h.calls).toEqual([]); // YouTube не створюється
    consent(false);
    await waitFor(() => expect(frames()).toHaveLength(0));
  });

  it('YouTube з кращим місцем з’явився — Facebook зникає; відпав — повертається, YouTube на паузі', async () => {
    consent(true);
    setChain(FB);
    const r = mount();
    await waitFor(() => expect(frames()).toHaveLength(1));
    setChain(src('main'), FB);
    r.again();
    await waitFor(() => expect(h.calls).toContain('create:main'));
    expect(frames()).toHaveLength(0);
    h.calls.length = 0;
    setChain(src('main', { isLive: false }), FB);
    r.again();
    await waitFor(() => expect(frames()).toHaveLength(1));
    expect(h.calls).toContain('pause');
    expect(h.calls).not.toContain('play');
  });

  it('звук і «грати» не чіпають схований YouTube; пауза знімає iframe', async () => {
    consent(true);
    setChain(src('main'), FB);
    const r = mount();
    await waitFor(() => expect(h.calls).toContain('create:main'));
    act(() => p.actions.unmute());
    expect(p.actions.isAudible()).toBe(true);
    setChain(FB);
    r.again();
    await waitFor(() => expect(frames()).toHaveLength(1));
    h.calls.length = 0;
    act(() => {
      p.actions.unmute();
      p.actions.play();
    });
    expect(h.calls).toEqual([]);
    expect(p.actions.isMuted()).toBe(true);
    expect(p.actions.isAudible()).toBe(false);
    act(() => p.actions.pause());
    expect(frames()).toHaveLength(0);
    act(() => p.actions.play());
    expect(frames()).toHaveLength(1);
  });

  it('сторінка без плеєра — iframe немає', async () => {
    consent(true);
    setChain(FB);
    const slot = { on: true };
    const r = mount(slot);
    await waitFor(() => expect(frames()).toHaveLength(1));
    slot.on = false;
    r.again();
    expect(frames()).toHaveLength(0);
  });
});

describe('режим вечірки', () => {
  it('без згоди сам Facebook не бере; обраний людиною — картка, після згоди — iframe', async () => {
    h.path = '/tv';
    setChain(FB);
    mount();
    await waitFor(() => expect(p.player.selection?.kind).toBe('countdown-scene'));
    act(() => p.air.watch({ eventId: BKK, sourceId: 'fb' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Дозволити' }));
    await waitFor(() => expect(frames()).toHaveLength(1));
  });
});

describe('вікно кімнати', () => {
  const st = { started: false, folded: false };
  const Window = () => (
    <RoomWindowPlayer slot={2} eventId={BKK} sources={(h.chains.get(BKK) as StreamChain).sources} preferredSourceId="fb" title="Бангкок" started={st.started} hasSound soundAllowed folded={st.folded} onStart={() => void (st.started = true)} />
  );
  it('«Дозволити» запускає саме це вікно; згорнуте — без iframe', async () => {
    Object.assign(st, { started: false, folded: false });
    setChain(FB);
    const r = clock(() => <Window />, T - 10 * 60_000);
    fireEvent.click(screen.getByRole('button', { name: 'Дозволити' }));
    r.again();
    expect(frames()).toHaveLength(1);
    st.folded = true;
    r.again();
    expect(frames()).toHaveLength(0);
  });
  it('обраний людиною Facebook без згоди — картка, хоч поруч є YouTube; вікно-місце бере YouTube', () => {
    setChain(src('main'), FB);
    const auto = (on: boolean) => <RoomWindowPlayer slot={3} eventId={BKK} sources={(h.chains.get(BKK) as StreamChain).sources} preferredSourceId="fb" auto={on} title="Бангкок" started={false} hasSound={false} soundAllowed onStart={() => undefined} />;
    const a = clock(() => auto(false), T - 10 * 60_000);
    expect(screen.queryByRole('button', { name: 'Дозволити' })).not.toBeNull();
    a.unmount();
    clock(() => auto(true), T - 10 * 60_000);
    expect(screen.queryByRole('button', { name: 'Дозволити' })).toBeNull();
  });
  it('згода вже є, а вікно не запускали — заглушка, не автозапуск', () => {
    Object.assign(st, { started: false, folded: false });
    consent(true);
    setChain(FB);
    clock(() => <Window />, T - 10 * 60_000);
    expect(frames()).toHaveLength(0);
    expect(document.querySelector('[data-resume-card]')).not.toBeNull();
  });
  it('YouTube → Facebook: YouTube на паузі, без звуку й поза реєстром кімнати; назад — знову він', async () => {
    Object.assign(st, { started: true, folded: false });
    consent(true);
    setChain(src('main', { order: 1 }));
    const r = clock(() => <Window />, T - 10 * 60_000);
    await waitFor(() => expect(roomPlayers.get(2)).toBeDefined());
    h.calls.length = 0;
    setChain(src('main', { order: 1 }), FB);
    r.again();
    await waitFor(() => expect(frames()).toHaveLength(1));
    expect(h.calls).toEqual(['mute', 'pause']);
    expect(roomPlayers.get(2)).toBeUndefined();
    setChain(src('main', { order: 1 }));
    r.again();
    await waitFor(() => expect(h.calls).toContain('load:main'));
    expect(frames()).toHaveLength(0);
    expect(roomPlayers.get(2)).toBeDefined();
  });
});
