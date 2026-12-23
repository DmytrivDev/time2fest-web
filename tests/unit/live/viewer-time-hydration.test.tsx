/**
 * Заповнювач часу й дати глядача (`––:––`, порожня дата з U+2007) не застрягає: у статичному HTML пояс глядача невідомий —
 * заповнювач; після гідратації (пояс відомий) у сторінці країни, вікні кімнати, «Розкладі свята» й блоках головної його
 * немає (дефект 2026-12-22, другий круг). У vitest `FULL_SITE_BUILD` = true.
 */
import { act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CountryHeader } from '@/components/country/CountryHeader';
import { FestiveSections } from '@/components/home/FestiveHome';
import { CountdownScene } from '@/components/player/CountdownScene';
import { RoomWindowPlayer } from '@/components/room/parts/RoomWindowPlayer';
import { getStreamChains } from '@/lib/api/hooks/live';
import { getData } from '@/lib/data/load';
import { fullSiteMessages } from '@/lib/i18n/messages';
import { formatViewerDate, holdViewerTimeZoneUtc, setViewerZoneChoice, VIEWER_DATE_BLANK, VIEWER_TIME_PLACEHOLDER } from '@/lib/i18n/time';
import { dayMonth } from '@/lib/prefest/format';
import { siteData } from '@/lib/prelaunch/siteData';
import { TimeProvider } from '@/lib/time/TimeProvider';
import en from '@/messages/en.json';
import uk from '@/messages/uk.json';
import { stubBrowserApis } from '../us1/render';

const messages = fullSiteMessages('uk', { uk: uk as never, en: en as never });
const data = getData();
const tokyo = data.eventsById.get('evt_tokyo_2027')!;
const japan = data.countriesByIso.get('JP')!;
const DAY = 24 * 3_600_000;
const NOW = tokyo.midnightMs - 9 * DAY;

beforeAll(() => {
  stubBrowserApis();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready: Promise.resolve(), load: () => Promise.resolve([]) },
  });
});

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  holdViewerTimeZoneUtc(false);
  setViewerZoneChoice(null);
});

function wrap(ui: ReactElement) {
  return (
    <NextIntlClientProvider locale="uk" messages={messages as never}>
      <TimeProvider override={{ at: NOW, frozen: true }}>{ui}</TimeProvider>
    </NextIntlClientProvider>
  );
}

/** Статичний HTML (як збирання) → гідратація в браузері; повертає HTML і вузол після гідратації. */
async function hydrate(ui: ReactElement): Promise<{ html: string; el: HTMLElement }> {
  const html = renderToString(wrap(ui));
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.appendChild(el);
  await act(async () => {
    root = hydrateRoot(el, wrap(ui), { onRecoverableError: () => undefined });
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return { html, el };
}

const stuck = (text: string) => (text.includes(VIEWER_TIME_PLACEHOLDER) || text.includes(VIEWER_DATE_BLANK) ? text : false);

describe('заповнювач лише до гідратації', () => {
  it('формат дати: поки пояс невідомий — порожнє місце тієї ж довжини; потім дата', () => {
    setViewerZoneChoice({ timeZone: 'Pacific/Honolulu', label: 'Гонолулу' });
    holdViewerTimeZoneUtc(true);
    const blank = dayMonth(tokyo.midnightMs);
    expect(blank).toMatch(/^[\u2007 ]+$/);
    expect(blank.length).toBe(formatViewerDate(tokyo.midnightMs, { timeZone: 'UTC' }).length);
    holdViewerTimeZoneUtc(false);
    expect(dayMonth(tokyo.midnightMs)).toBe('31 грудня');
    expect(formatViewerDate(tokyo.midnightMs, { timeZone: 'UTC' })).toBe('31 грудня');
  });

  it('сторінка країни (шапка й сцена відліку Японії): після гідратації — 17:00 за Києвом, без заповнювача', async () => {
    setViewerZoneChoice({ timeZone: 'Europe/Kyiv', label: 'Київ' });
    const { html, el } = await hydrate(
      <main>
        <CountryHeader country={japan} midnightMs={tokyo.midnightMs} after={false} />
        <CountdownScene country={japan} cityName="Токіо" midnightMs={tokyo.midnightMs} offsetMinutes={540} variant="no-stream" />
      </main>,
    );
    expect(html).toContain(VIEWER_TIME_PLACEHOLDER);
    expect(stuck(el.textContent ?? '')).toBe(false); // інакше — текст із заповнювачем
    expect(el.textContent).toContain('17:00');
  });

  it('вікно кімнати (Токіо за 9 днів — сцена відліку): без заповнювача після гідратації', async () => {
    setViewerZoneChoice({ timeZone: 'Europe/Kyiv', label: 'Київ' });
    const chain = getStreamChains().get(tokyo.id)!;
    const { el } = await hydrate(
      <RoomWindowPlayer
        slot={2}
        eventId={tokyo.id}
        sources={chain.sources}
        preferredSourceId={chain.sources[1]!.id}
        title="Токіо"
        started
        hasSound={false}
        soundAllowed={false}
        onStart={() => undefined}
      />,
    );
    expect(el.querySelector('[data-room-scene]')).not.toBeNull();
    expect(stuck(el.textContent ?? '')).toBe(false); // інакше — текст із заповнювачем
    expect(el.textContent).toContain('17:00');
  });

  it('головна: «Розклад свята», «Моя північ», країни, FAQ — без заповнювача часу й дати після гідратації', async () => {
    setViewerZoneChoice({ timeZone: 'Europe/Kyiv', label: 'Київ' });
    const { el } = await hydrate(<FestiveSections site={siteData('uk')} map={<div />} />);
    expect(el.querySelector('[data-section="schedule"]')).not.toBeNull();
    expect(stuck(el.textContent ?? '')).toBe(false); // інакше — текст із заповнювачем
  }, 30_000);
});
