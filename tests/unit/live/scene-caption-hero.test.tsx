/**
 * Рішення власника 2026-12-22 (раунд 4):
 * - підпис сцени за трьома статусами `broadcastStatus` (раунд 5), в обох станах і 4 мовами: `expected` - «трансляції - з 31
 *   грудня» · «Ближче до святкування тут з’явиться трансляція»; `tbc` (Кірітіматі) - «трансляція уточнюється» · «Якщо
 *   трансляція буде, вона з’явиться тут»; `countdown` (Росія, Білорусь) - «трансляції тут немає», без «з’явиться»;
 * - каталог каже `countdown-only`, а статус `tbc` - відвідувач бачить «уточнюється», не «Лише відлік»;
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
import { broadcastInfo, quietLabel } from '@/lib/prelaunch/broadcastStatus';
import { localeMessages } from '@/lib/prelaunch/messageSet.mjs';
import { CountdownScene } from '@/components/player/CountdownScene';
import { TvScene } from '@/components/tv/TvScene';
import { TimeProvider } from '@/lib/time/TimeProvider';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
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
  it('три статуси: Ріо - очікується, Кірітіматі - уточнюється (у каталозі countdown-only), Москва - лише відлік', () => {
    expect(broadcastInfo('BR', 'utc-0300').status).toBe('expected');
    expect(broadcastInfo('KI', 'utc+1400').status).toBe('tbc');
    expect(data.eventsById.get('evt_kiritimati_2027')!.type).toBe('countdown-only');
    expect(broadcastInfo('RU', 'utc+0300').status).toBe('countdown');
  });

  it('quietLabel: до півночі - статус; після - «Без трансляції», а Росія - «Лише відлік» завжди', () => {
    const ki = data.eventsById.get('evt_kiritimati_2027')!;
    expect(quietLabel('KI', 'utc+1400', ki.midnightMs, ki.midnightMs - DAY)).toBe('tbc');
    expect(quietLabel('KI', 'utc+1400', ki.midnightMs, 0)).toBe('tbc');
    expect(quietLabel('KI', 'utc+1400', ki.midnightMs, ki.midnightMs + 1)).toBe('none');
    expect(quietLabel('BR', 'utc-0300', ki.midnightMs, ki.midnightMs - DAY)).toBe('expected');
    expect(quietLabel('RU', 'utc+0300', ki.midnightMs, ki.midnightMs - DAY)).toBe('countdown');
    expect(quietLabel('RU', 'utc+0300', ki.midnightMs, ki.midnightMs + DAY)).toBe('countdown');
  });
});

describe('сцена до першої півночі сезону', () => {
  const now = firstMidnight - 9 * DAY;

  it('Ріо (очікується): «трансляції - з 31 грудня» і «Ближче до святкування тут з’явиться трансляція»', () => {
    const { container } = renderScene('evt_rio-de-janeiro_2027', now);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    expect(area).not.toBeNull();
    expect(area).toHaveTextContent('Сцена відліку Time2Fest · трансляції - з 31 грудня');
    expect(area).toHaveTextContent('сцена відліку · трансляції - з 31 грудня');
    expect(area).toHaveTextContent('Ближче до святкування тут з’явиться трансляція.');
    expect(area).not.toHaveTextContent('уточнюється');
  });

  it('Кірітіматі (уточнюється): «трансляція уточнюється» і «Якщо трансляція буде…», без обіцянки; смуги під плеєром немає', () => {
    const { container } = renderScene('evt_kiritimati_2027', now);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    expect(area).toHaveTextContent('Сцена відліку Time2Fest · трансляція уточнюється');
    expect(area).toHaveTextContent('сцена відліку · трансляція уточнюється');
    expect(area).toHaveTextContent('Якщо трансляція буде, вона з’явиться тут.');
    expect(area).not.toHaveTextContent('з 31 грудня');
    expect(area).not.toHaveTextContent('Ближче до святкування');
    expect(area).not.toHaveTextContent('трансляції тут немає');
    expect(container.querySelector('[data-player-bar]')).toBeNull();
  });

  it('Москва (Лише відлік): «трансляції тут немає» і без «з’явиться»', () => {
    const { container } = renderScene('evt_moscow_2027', now);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    expect(area).toHaveTextContent('Сцена відліку Time2Fest · трансляції тут немає');
    expect(area).not.toHaveTextContent('з’явиться');
    expect(area).not.toHaveTextContent('з 31 грудня');
    expect(area).not.toHaveTextContent('уточнюється');
  });
});

describe('передстартовий стан (time2fest.com): той самий підпис за статусом, 4 мовами', () => {
  const files = { uk, en, es, fr } as never;
  const now = firstMidnight - 9 * DAY;
  const scene = (locale: 'uk' | 'en' | 'es' | 'fr', eventId: string, status: 'expected' | 'tbc' | 'countdown') => {
    const p = placeOf(eventId);
    return render(
      <NextIntlClientProvider locale={locale} messages={localeMessages(locale, files) as never}>
        <TimeProvider override={{ at: now, frozen: true }}>
          <CountdownScene country={p.country!} cityName="X" midnightMs={p.event.midnightMs} offsetMinutes={data.zonesById.get(p.event.zoneId)!.offsetMinutes} variant="no-stream" traditions={false} streamStatus={status} />
        </TimeProvider>
      </NextIntlClientProvider>,
    ).container;
  };
  const cases = {
    uk: ['трансляції - з 31 грудня', 'Ближче до святкування', 'трансляція уточнюється', 'Якщо трансляція буде, вона з’явиться тут.', 'трансляції тут немає'],
    en: ['live streams from December 31', 'closer to the celebration', 'stream to be confirmed', 'If there is a stream, it will appear here.', 'no stream here'],
    es: ['desde el 31 de diciembre', '', 'transmisión por confirmar', 'Si hay transmisión, aparecerá aquí.', 'aquí no hay transmisión'],
    fr: ['dès le 31 décembre', '', 'diffusion à confirmer', 'S’il y a une diffusion, elle apparaîtra ici.', 'pas de diffusion ici'],
  } as const;
  for (const [locale, [expCap, expNote, tbcCap, tbcNote, none]] of Object.entries(cases) as [keyof typeof cases, readonly string[]][]) {
    it(`${locale}: expected / tbc / countdown`, () => {
      const exp = scene(locale, 'evt_rio-de-janeiro_2027', 'expected');
      if (expCap) expect(exp.textContent).toContain(expCap);
      if (expNote) expect(exp.textContent).toContain(expNote);
      expect(exp.textContent).not.toContain(tbcCap);
      const tbc = scene(locale, 'evt_kiritimati_2027', 'tbc');
      expect(tbc.textContent).toContain(tbcCap);
      expect(tbc.textContent).toContain(tbcNote);
      if (expNote) expect(tbc.textContent).not.toContain(expNote);
      const cd = scene(locale, 'evt_moscow_2027', 'countdown');
      expect(cd.textContent).toContain(none);
      expect(cd.textContent).not.toContain(tbcNote);
      if (expNote) expect(cd.textContent).not.toContain(expNote);
    });
  }
});

describe('ТБ: «Лише відлік» лише там, де трансляції точно не буде', () => {
  const now = firstMidnight - 9 * DAY;
  const chip = (eventId: string, at = now) => {
    const p = placeOf(eventId);
    const where = { iso: p.event.countryIso, zoneId: p.event.zoneId };
    const { container } = render(wrap(<TvScene country={p.country!} cityName="X" midnightMs={p.event.midnightMs} broadcastOf={where} />, at));
    return container.querySelector('[data-tv-scene]')!.textContent;
  };
  it('Кірітіматі - «Трансляція уточнюється · сцена Time2Fest»; Ріо - очікується; Москва - «Лише відлік»', () => {
    expect(chip('evt_kiritimati_2027')).toContain('Трансляція уточнюється · сцена Time2Fest');
    expect(chip('evt_kiritimati_2027')).not.toContain('Лише відлік');
    expect(chip('evt_rio-de-janeiro_2027')).toContain('Трансляція очікується · сцена Time2Fest');
    expect(chip('evt_moscow_2027')).toContain('Лише відлік · сцена Time2Fest');
  });
  it('після півночі: Кірітіматі - «Без трансляції · сцена Time2Fest»; Москва - «Лише відлік»', () => {
    const ki = data.eventsById.get('evt_kiritimati_2027')!;
    const mo = data.eventsById.get('evt_moscow_2027')!;
    expect(chip('evt_kiritimati_2027', ki.midnightMs + 3 * 3_600_000)).toContain('Без трансляції · сцена Time2Fest');
    expect(chip('evt_moscow_2027', mo.midnightMs + 3 * 3_600_000)).toContain('Лише відлік · сцена Time2Fest');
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
