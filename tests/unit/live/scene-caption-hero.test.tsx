/**
 * Рішення власника 2026-12-22 (раунд 4):
 * - підпис сцени: де трансляція очікується - «трансляції - з 31 грудня» разом із «з’явиться трансляція»; де її точно не
 *   буде (Росія, Білорусь) - «трансляції тут немає» і без «з’явиться»; Кірітіматі - «уточнюється» (`tbc`), тобто очікується;
 * - телефон: на сцені смуги під плеєром (звук, прапор, «до півночі») немає - сцена сама показує місто й відлік;
 * - заголовок над плеєром: рядок «31 грудня - наживо» без крапки до трансляції, «Наживо - …» з крапкою в ефірі;
 *   рішення «показувати» - раз на монтуванні, до першої трансляції ефіру.
 */
import { act, render, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { captionPhase } from '@time2fest/rules/time';
import { FestiveHero } from '@/components/home/FestiveHome';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { PlayerHost } from '@/components/player/PlayerHost';
import { getData } from '@/lib/data/load';
import { currentAirEvent } from '@/lib/engine/currentAirEvent';
import { fullSiteMessages } from '@/lib/i18n/messages';
import { countryHref } from '@/lib/live/countryHref';
import { homeAirStarted, useHeroAtMount } from '@/lib/live/festiveHome';
import type { AirPlace } from '@/lib/player/BroadcastController';
import { PlayerProvider } from '@/lib/player/PlayerProvider';
import { broadcastInfo, streamExpected } from '@/lib/prelaunch/broadcastStatus';
import { TimeProvider } from '@/lib/time/TimeProvider';
import en from '@/messages/en.json';
import uk from '@/messages/uk.json';
import { stubBrowserApis, wrap } from '../us1/render';

const data = getData();
const DAY = 24 * 3_600_000;
const firstMidnight = Math.min(...data.zones.map((z) => z.midnightMs));

function placeOf(eventId: string): AirPlace {
  const event = data.eventsById.get(eventId)!;
  const country = data.countriesByIso.get(event.countryIso);
  return { event, city: data.citiesById.get(event.cityId), country, href: country ? countryHref(country, { eventId }) : null };
}

function renderScene(eventId: string, now: number) {
  const current = placeOf(eventId);
  const phase = captionPhase(now, current.event, 'remote', null);
  return render(
    wrap(
      <PlayerProvider>
        <main>
          <PlayerBlock mode="remote" dock ready videoArea="countdown-scene" phase={phase} current={current} next={null} timeZone="Europe/Kyiv" />
        </main>
        <PlayerHost />
      </PlayerProvider>,
      now,
    ),
  );
}

beforeAll(() => stubBrowserApis());

describe('«трансляція очікується» - broadcastStatus (expected-streams.json + Лише відлік)', () => {
  it('Кірітіматі: рядка в expected-streams.json немає - «уточнюється» (tbc), отже очікується; Росія - ні', () => {
    expect(broadcastInfo('KI', 'utc+1400').status).toBe('tbc');
    expect(streamExpected('KI', 'utc+1400')).toBe(true);
    expect(broadcastInfo('RU', 'utc+0300').status).toBe('countdown');
    expect(streamExpected('RU', 'utc+0300')).toBe(false);
    expect(streamExpected('BR', 'utc-0300')).toBe(true);
  });
});

describe('сцена до першої півночі сезону', () => {
  const now = firstMidnight - 9 * DAY;

  it('Кірітіматі: «трансляції - з 31 грудня» і «з’явиться трансляція», без «трансляції тут немає»; смуги під плеєром немає', () => {
    const { container } = renderScene('evt_kiritimati_2027', now);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    expect(area).not.toBeNull();
    expect(area).toHaveTextContent('Сцена відліку Time2Fest · трансляції - з 31 грудня');
    expect(area).toHaveTextContent('сцена відліку · трансляції - з 31 грудня');
    expect(area).toHaveTextContent('Ближче до святкування тут з’явиться трансляція.');
    expect(area).not.toHaveTextContent('трансляції тут немає');
    expect(container.querySelector('[data-player-bar]')).toBeNull();
  });

  it('Москва (Лише відлік): «трансляції тут немає» і без «з’явиться»', () => {
    const { container } = renderScene('evt_moscow_2027', now);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    expect(area).toHaveTextContent('Сцена відліку Time2Fest · трансляції тут немає');
    expect(area).not.toHaveTextContent('з’явиться');
    expect(area).not.toHaveTextContent('з 31 грудня');
  });
});

describe('заголовок над плеєром', () => {
  const messages = fullSiteMessages('uk', { uk: uk as never, en: en as never });
  const hero = (live: boolean) =>
    render(
      <NextIntlClientProvider locale="uk" messages={messages as never}>
        <TimeProvider override={{ at: firstMidnight - DAY, frozen: true }}>
          <FestiveHero on live={live} />
        </TimeProvider>
      </NextIntlClientProvider>,
    );

  it('до трансляції: «31 грудня - наживо» без червоної крапки', () => {
    const { container } = hero(false);
    const eyebrow = container.querySelector('[data-hero-eyebrow]')!;
    expect(eyebrow.getAttribute('data-hero-eyebrow')).toBe('soon');
    expect(eyebrow).toHaveTextContent('31 грудня - наживо');
    expect(eyebrow.querySelector('i')).toBeNull();
  });

  it('трансляція в ефірі: «Наживо - Новий рік іде світом» з крапкою', () => {
    const { container } = hero(true);
    const eyebrow = container.querySelector('[data-hero-eyebrow]')!;
    expect(eyebrow.getAttribute('data-hero-eyebrow')).toBe('live');
    expect(eyebrow).toHaveTextContent('Наживо - Новий рік іде світом');
    expect(eyebrow.querySelector('i')).not.toBeNull();
  });

  it('перша трансляція ефіру: до свята - ні; після кінця свята - так', () => {
    expect(homeAirStarted(null, data)).toBe(false);
    const before = currentAirEvent(firstMidnight - 9 * DAY, data, new Map());
    expect(before.view).not.toBe('stream');
    expect(homeAirStarted(before, data)).toBe(false);
    const after = currentAirEvent(Math.max(...data.zones.map((z) => z.midnightMs)) + 2 * DAY, data, data.chainsByEventId);
    expect(after.view).toBe('festival-over');
    expect(homeAirStarted(after, data)).toBe(true);
    // Поточний слот пізніший за перший слот із трансляціями - той уже відіграв.
    expect(homeAirStarted({ view: 'countdown-scene', event: { ...before.event!, midnightMs: Number.MAX_SAFE_INTEGER } }, data)).toBe(true);
  });

  it('рішення - раз на монтуванні: до першої трансляції заголовок є й лишається, коли вона почалась', () => {
    const { result, rerender } = renderHook(({ ready, started }) => useHeroAtMount(ready, started), {
      initialProps: { ready: false, started: false },
    });
    expect(result.current).toBeNull();
    rerender({ ready: true, started: false });
    expect(result.current).toBe(true);
    act(() => rerender({ ready: true, started: true }));
    expect(result.current).toBe(true);
  });

  it('після першої трансляції (монтування чи перехід на головну) заголовка немає й не з’являється', () => {
    const { result, rerender } = renderHook(({ ready, started }) => useHeroAtMount(ready, started), {
      initialProps: { ready: true, started: true },
    });
    expect(result.current).toBe(false);
    rerender({ ready: true, started: false });
    expect(result.current).toBe(false);
  });
});
