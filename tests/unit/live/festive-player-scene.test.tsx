/**
 * Дефекти святкового стану 2026-12-22 (за 9 днів до свята):
 * 1. Бразилія, Австралія — чорний прямокутник «Наживо» замість сцени: країна з вебкамерою за добу й більше до півночі —
 *    сцена відліку набору, відео не вантажиться; коли відео вантажиться чи не вдалося — сцена ПІД плеєром.
 * 2. Японія на телефоні — «північ о 15:00 за твоїм часом» (UTC) замість 17:00: поки пояс глядача невідомий — заповнювач.
 */
import { act, render, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { useEffect } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { captionPhase } from '@time2fest/rules/time';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { PlayerHost } from '@/components/player/PlayerHost';
import { CountdownScene } from '@/components/player/CountdownScene';
import { RoomWindowPlayer } from '@/components/room/parts/RoomWindowPlayer';
import { getStreamChains } from '@/lib/api/hooks/live';
import { getData } from '@/lib/data/load';
import { countryHref } from '@/lib/live/countryHref';
import type { AirPlace } from '@/lib/player/BroadcastController';
import { PlayerProvider, usePlayerActions } from '@/lib/player/PlayerProvider';
import { STREAM_LEADS_MS } from '@time2fest/rules/schedule';
import { farAhead, sceneAheadOfEvent, WAITING_SCREEN_MS } from '@/lib/player/sceneAhead';
import { STALL_TIMEOUT_MS } from '@/lib/player/stall';
import {
  formatClock,
  formatTimeForViewer,
  holdViewerTimeZoneUtc,
  setViewerZoneChoice,
  VIEWER_TIME_PLACEHOLDER,
} from '@/lib/i18n/time';
import { stubBrowserApis, wrap } from '../us1/render';

const yt = vi.hoisted(() => ({
  handlers: null as null | { onError?: (code: number) => void; onStateChange?: (s: number) => void },
  created: 0,
  muted: true,
  loads: [] as string[],
  stallMs: 60_000,
}));

vi.mock('@/lib/player/youtubeApi', async (orig) => {
  const real = await orig<typeof import('@/lib/player/youtubeApi')>();
  return {
    ...real,
    createYouTubePlayer: vi.fn(async (_mount: HTMLElement, opts: { handlers?: typeof yt.handlers }) => {
      yt.created += 1;
      yt.handlers = opts.handlers ?? null;
      return {
        videoId: null,
        load(id: string) {
          yt.loads.push(id);
        },
        cue() {},
        play() {},
        pause() {},
        mute() {},
        unMute() {},
        isMuted: () => yt.muted,
        isAudible: () => false,
        getIframe: () => null,
        destroy() {},
      };
    }),
  };
});

// Сторож «не заграло»: у тестах — `yt.stallMs` (типово хвилина, щоб не заважати іншим перевіркам).
vi.mock('@/lib/player/stall', async (orig) => {
  const real = await orig<typeof import('@/lib/player/stall')>();
  return {
    ...real,
    createStallWatch: (onStall: () => void, opts: { canFail?: () => boolean } = {}) => real.createStallWatch(onStall, { ...opts, ms: yt.stallMs }),
  };
});

const data = getData();
const chains = getStreamChains();
const DAY = 24 * 3_600_000;

/** Країни з вебкамерою чи іншою живою трансляцією в `data/streams.json` (перевірено всі). */
const LIVE_SOURCE_EVENTS = [...chains.values()]
  .filter((c) => c.sources.some((s) => s.status === 'live' || s.isLive || s.alwaysOn))
  .map((c) => c.eventId);

function placeOf(eventId: string): AirPlace {
  const event = data.eventsById.get(eventId)!;
  const country = data.countriesByIso.get(event.countryIso);
  return { event, city: data.citiesById.get(event.cityId), country, href: country ? countryHref(country, { eventId }) : null };
}

function SetChain({ eventId }: { eventId: string }) {
  const actions = usePlayerActions();
  useEffect(() => {
    actions.setChain({ eventId, sources: chains.get(eventId)!.sources });
  }, [actions, eventId]);
  return null;
}

function renderCountry(eventId: string, now: number) {
  const current = placeOf(eventId);
  const phase = captionPhase(now, current.event, 'remote', null);
  return render(
    wrap(
      <PlayerProvider>
        <SetChain eventId={eventId} />
        <main>
          <PlayerBlock mode="remote" ready phase={phase} current={current} next={null} timeZone="Europe/Kyiv" />
        </main>
        <PlayerHost />
      </PlayerProvider>,
      now,
    ),
  );
}

beforeAll(() => stubBrowserApis());

describe('країна з вебкамерою за добу й більше до півночі (святковий стан)', () => {
  it('у streams.json є такі країни: Бразилія (Ріо), Австралія (Сідней) серед них', () => {
    expect(LIVE_SOURCE_EVENTS).toEqual(
      expect.arrayContaining(['evt_rio-de-janeiro_2027', 'evt_sydney_2027', 'evt_tokyo_2027', 'evt_london_2027']),
    );
  });

  it('поріг — північ місця: понад годину — сцена (і коли вебкамера вже йде), за 10 хв — ні; час невідомий — ні', () => {
    const m = data.eventsById.get('evt_sydney_2027')!.midnightMs;
    expect(sceneAheadOfEvent('evt_sydney_2027', m - DAY)).toBe(true);
    expect(sceneAheadOfEvent('evt_sydney_2027', m - STREAM_LEADS_MS.celebration - 1_000)).toBe(true);
    expect(sceneAheadOfEvent('evt_sydney_2027', m - STREAM_LEADS_MS.webcam)).toBe(false);
    expect(sceneAheadOfEvent('evt_sydney_2027', 0)).toBe(false);
    expect(farAhead(m, m - 9 * DAY, false)).toBe(false); // демо й передстарт — як було
    expect(WAITING_SCREEN_MS).toBe(DAY);
  });

  it.each(LIVE_SOURCE_EVENTS)('%s за 9 днів: сцена набору, а не відео «Наживо»', async (eventId) => {
    const now = data.eventsById.get(eventId)!.midnightMs - 9 * DAY;
    const { container } = renderCountry(eventId, now);
    const area = container.querySelector('[data-video-area="countdown-scene"]');
    await waitFor(() => expect(area?.querySelector('[data-kit-scene]')).not.toBeNull());
    expect(container.querySelector('[data-player-block]')?.getAttribute('data-video-area-kind')).toBe('countdown-scene');
    expect(container.querySelector('[data-player-slot]')?.getAttribute('data-player-state')).toBe('fallback');
    expect(container.querySelector('[data-player-block]')).not.toHaveTextContent('Наживо');
  });
});

describe('відео вантажиться чи не вдалося — сцена під плеєром', () => {
  afterEach(() => {
    yt.handlers = null;
  });

  it('за 9 хв до півночі Ріо (вебкамера): під хостом — сцена набору; хост прозорий, поки відео не заграло', async () => {
    const eventId = 'evt_rio-de-janeiro_2027';
    const now = data.eventsById.get(eventId)!.midnightMs - 9 * 60_000;
    const { container } = renderCountry(eventId, now);
    const slot = container.querySelector('[data-player-slot]')!;
    await waitFor(() => expect(slot.getAttribute('data-player-state')).toBe('video'));
    await waitFor(() => expect(slot.querySelector('[data-video-under] [data-kit-scene]')).not.toBeNull());
    const host = container.querySelector<HTMLElement>('[data-player-host]')!;
    await waitFor(() => expect(host.dataset.veiled).toBe(''));
    expect(host.style.opacity).toBe('0');
    // Заграло — хост видно; сцена лишається під ним.
    await waitFor(() => expect(yt.handlers).not.toBeNull());
    act(() => yt.handlers!.onStateChange?.(1));
    await waitFor(() => expect(host.dataset.veiled).toBeUndefined());
    expect(host.style.opacity).toBe('');
  });

  it('усі джерела відмовили (вбудовування заборонено) — сцена відліку на місці плеєра', async () => {
    const eventId = 'evt_rio-de-janeiro_2027';
    const now = data.eventsById.get(eventId)!.midnightMs - 9 * 60_000;
    const { container } = renderCountry(eventId, now);
    await waitFor(() => expect(yt.handlers).not.toBeNull());
    for (let i = 0; i < chains.get(eventId)!.sources.length; i++) act(() => yt.handlers!.onError?.(150));
    await waitFor(() => expect(container.querySelector('[data-player-slot]')?.getAttribute('data-player-state')).toBe('fallback'));
    await waitFor(() => expect(container.querySelector('[data-video-area] [data-kit-scene]')).not.toBeNull());
  });
});

describe('«за твоїм часом»: поки пояс невідомий — заповнювач', () => {
  const tokyo = data.eventsById.get('evt_tokyo_2027')!;
  afterEach(() => {
    holdViewerTimeZoneUtc(false);
    setViewerZoneChoice(null);
  });

  it('formatClock / formatTimeForViewer: до гідратації — «––:––», після — час глядача; явний пояс — завжди час', () => {
    setViewerZoneChoice({ timeZone: 'Europe/Kyiv', label: 'Київ' });
    holdViewerTimeZoneUtc(true);
    expect(formatClock(tokyo.midnightMs)).toBe(VIEWER_TIME_PLACEHOLDER);
    expect(formatTimeForViewer(tokyo.midnightMs, { now: tokyo.midnightMs - 9 * DAY }).text).toBe(`${VIEWER_TIME_PLACEHOLDER} за вашим часом`);
    expect(formatClock(tokyo.midnightMs, { timeZone: 'UTC' })).toBe('15:00');
    holdViewerTimeZoneUtc(false);
    expect(formatClock(tokyo.midnightMs)).toBe('17:00');
  });

  it('сцена відліку Японії: у статичному HTML — без 15:00, у браузері — 17:00 за Києвом', () => {
    setViewerZoneChoice({ timeZone: 'Europe/Kyiv', label: 'Київ' });
    const country = data.countriesByIso.get('JP')!;
    const scene = (
      <CountdownScene country={country} cityName="Токіо" midnightMs={tokyo.midnightMs} offsetMinutes={540} variant="no-stream" />
    );
    const now = tokyo.midnightMs - 9 * DAY;
    const html = renderToString(wrap(scene, now));
    expect(html).toContain(VIEWER_TIME_PLACEHOLDER);
    expect(html).not.toMatch(/>15:00</); // лише в атрибуті dateTime (UTC), не в тексті
    holdViewerTimeZoneUtc(false);
    const { container } = render(wrap(scene, now));
    expect(container).toHaveTextContent('17:00');
    expect(container).not.toHaveTextContent(VIEWER_TIME_PLACEHOLDER);
  });
});

describe('трансляція не заграла за 12 с — недоступна', () => {
  const eventId = 'evt_rio-de-janeiro_2027';
  const near = () => data.eventsById.get(eventId)!.midnightMs - 9 * 60_000;
  beforeEach(() => {
    yt.stallMs = 150;
  });
  afterEach(() => {
    yt.handlers = null;
    yt.loads = [];
    yt.stallMs = 60_000;
  });

  it('сторож: 12 с; заграло, пауза чи «грати» — знято; плеєр без місця — чекає далі', async () => {
    expect(STALL_TIMEOUT_MS).toBe(12_000);
    const { createStallWatch } = await vi.importActual<typeof import('@/lib/player/stall')>('@/lib/player/stall');
    vi.useFakeTimers();
    try {
      const onStall = vi.fn();
      const w = createStallWatch(onStall, { ms: 12_000 });
      w.arm();
      vi.advanceTimersByTime(11_999);
      expect(onStall).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onStall).toHaveBeenCalledTimes(1);
      w.arm();
      w.clear();
      vi.advanceTimersByTime(20_000);
      expect(onStall).toHaveBeenCalledTimes(1);
      let slot = false;
      const held = createStallWatch(onStall, { ms: 1_000, canFail: () => slot });
      held.arm();
      vi.advanceTimersByTime(3_000);
      expect(onStall).toHaveBeenCalledTimes(1);
      slot = true;
      vi.advanceTimersByTime(1_000);
      expect(onStall).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('усі джерела мовчать без помилки — по черзі наступне, далі сцена; «Наживо» так і не з’явилось', async () => {
    const { container } = renderCountry(eventId, near());
    await waitFor(() => expect(yt.handlers).not.toBeNull());
    expect(container.querySelector('[data-player-block]')).not.toHaveTextContent('Наживо');
    await waitFor(() => expect(container.querySelector('[data-player-slot]')?.getAttribute('data-player-state')).toBe('fallback'), {
      timeout: 3_000,
    });
    expect(yt.loads).toContain(chains.get(eventId)!.sources[1]!.videoId); // друге джерело пробували
    await waitFor(() => expect(container.querySelector('[data-video-area] [data-kit-scene]')).not.toBeNull());
  });

  it('автозапуск заблоковано — не провал: плеєр видно (кнопка «грати» YouTube), джерело те саме', async () => {
    yt.muted = true;
    const { container } = renderCountry(eventId, near());
    await waitFor(() => expect(yt.handlers).not.toBeNull());
    act(() => (yt.handlers as { onAutoplayBlocked?: () => void }).onAutoplayBlocked?.());
    await new Promise((r) => setTimeout(r, 500));
    expect(container.querySelector('[data-player-slot]')?.getAttribute('data-player-state')).toBe('video');
    expect(container.querySelector<HTMLElement>('[data-player-host]')!.dataset.veiled).toBeUndefined();
    expect(new Set(yt.loads)).toEqual(new Set([chains.get(eventId)!.sources[0]!.videoId])); // без перемикання
    expect(container.querySelector('[data-player-block]')).not.toHaveTextContent('Наживо');
  });

  it('заграло — «Наживо»; пауза людини — не провал, «Наживо» зникає', async () => {
    const { container } = renderCountry(eventId, near());
    await waitFor(() => expect(yt.handlers).not.toBeNull());
    act(() => yt.handlers!.onStateChange?.(1));
    await waitFor(() => expect(container.querySelector('[data-player-block]')).toHaveTextContent('Наживо'));
    act(() => yt.handlers!.onStateChange?.(2));
    await new Promise((r) => setTimeout(r, 500));
    expect(container.querySelector('[data-player-slot]')?.getAttribute('data-player-state')).toBe('video');
    expect(new Set(yt.loads)).toEqual(new Set([chains.get(eventId)!.sources[0]!.videoId])); // без перемикання
    expect(container.querySelector('[data-player-block]')).not.toHaveTextContent('Наживо');
  });
});

describe('вікна кімнати (мультиперегляд) — те саме правило сцени', () => {
  const eventId = 'evt_rio-de-janeiro_2027';
  const chain = () => chains.get(eventId)!;
  afterEach(() => {
    yt.handlers = null;
    yt.loads = [];
    yt.stallMs = 60_000;
  });
  function renderRoom(now: number) {
    return render(
      wrap(
        <RoomWindowPlayer
          slot={2}
          eventId={eventId}
          sources={chain().sources}
          preferredSourceId={chain().sources[0]!.id}
          auto
          title="Ріо-де-Жанейро"
          started
          hasSound={false}
          soundAllowed={false}
          onStart={() => undefined}
        />,
        now,
      ),
    );
  }

  it('за 9 днів до півночі — сцена набору, без iframe', async () => {
    const { container } = renderRoom(data.eventsById.get(eventId)!.midnightMs - 9 * DAY);
    await waitFor(() => expect(container.querySelector('[data-room-scene] [data-kit-scene]')).not.toBeNull());
    expect(container.querySelector('[data-player-slot]')?.getAttribute('data-player-state')).toBe('fallback');
  });

  it('вантажиться — індикатор (не сцена) під прозорим плеєром; не заграло й без помилки — далі сцена на місці плеєра', async () => {
    yt.stallMs = 150;
    const { container } = renderRoom(data.eventsById.get(eventId)!.midnightMs - 9 * 60_000);
    const slot = container.querySelector('[data-player-slot]')!;
    await waitFor(() => expect(slot.querySelector('[data-video-loading]')).not.toBeNull());
    expect(slot.querySelector('[data-kit-scene]')).toBeNull();
    expect(slot.querySelector('[data-veiled]')).not.toBeNull();
    await waitFor(() => expect(container.querySelector('[data-room-scene]')).not.toBeNull(), { timeout: 3_000 });
    expect(slot.getAttribute('data-player-state')).toBe('fallback');
  });
});
