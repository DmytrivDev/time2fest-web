/**
 * SPEC-22b паритет: сторінка країни повного сайту до першої трансляції — як time2fest.com (`components/prelaunch/CountryPage`):
 * крихти, заголовок «Новий рік у …», ряд дій `CountryActions`, «Трансляції - очікуються» (`ExpectedCards`), сусіди поясу.
 * Ті самі компоненти й тексти `prelaunch.country.*`; адреси — без мовного префікса (`basePath` додає `next/link`).
 */
import { readFileSync } from 'node:fs';
import { screen, within } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CountryActions,
  CountryNeighbours,
  CountryPrefestCrumbs,
  ExpectedCards,
  zoneNeighbours,
} from '@/components/country/CountryPrefest';
import { countryHeading, countryKit, prefestCountryState } from '@/lib/data/countryKit';
import { getData } from '@/lib/data/load';
import { countryPagesOf, mainPage } from '@/lib/pages/countryPages';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import messages from '@/messages/uk.json';
import { renderApp, stubBrowserApis } from '../us1/render';

beforeAll(() => {
  stubBrowserApis();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })));
});

const data = getData();
const FIRST = Math.min(...data.zones.map((z) => z.midnightMs));
const PRE = FIRST - 3 * 24 * 3_600_000;
const t = createTranslator({ locale: 'uk', messages: messages as never, namespace: 'prelaunch.country' as never }) as unknown as (
  key: string,
  values?: Record<string, string>,
) => string;
const tr = (k: 'title' | 'titleIn', v: Record<string, string>) => t(k, v);

const jp = data.countriesByIso.get('JP')!;
const jpPage = mainPage(countryPagesOf(data, jp))!;
const jpZone = data.zonesById.get(jpPage.zoneId)!;

describe('стан сторінки «як time2fest.com»', () => {
  it('до першої півночі — так, навіть коли в країни вже є джерела', () => {
    expect(prefestCountryState({ minute: PRE, firstMidnightMs: FIRST, after: false, streams: 3 })).toEqual({ on: true, beforeFest: true });
  });
  it('час ще невідомий (статичний HTML) — так', () => {
    expect(prefestCountryState({ minute: 0, firstMidnightMs: FIRST, after: false, streams: 3 }).on).toBe(true);
  });
  it('у ніч свята: без трансляцій — так; з трансляціями — живі картки; після півночі країни — ні', () => {
    expect(prefestCountryState({ minute: FIRST + 60_000, firstMidnightMs: FIRST, after: false, streams: 0 })).toEqual({ on: true, beforeFest: false });
    expect(prefestCountryState({ minute: FIRST + 60_000, firstMidnightMs: FIRST, after: false, streams: 2 }).on).toBe(false);
    expect(prefestCountryState({ minute: FIRST + 60_000, firstMidnightMs: FIRST, after: true, streams: 0 }).on).toBe(false);
  });
});

describe('заголовок, як на time2fest.com', () => {
  it('основна сторінка — «Новий рік у Японії» (форма «у країні» з набору), H1 той самий', () => {
    const kit = countryKit('JP', jpPage, 'uk', jp.name.uk, jp.name.uk);
    expect(kit.countryIn).toBeTruthy();
    const h = countryHeading(tr, kit, { main: true, countryName: jp.name.uk, pageTitle: jp.name.uk, season: SEASON_VALUES });
    expect(h.heading).toBe(t('titleIn', { ...SEASON_VALUES, inCountry: kit.countryIn! }));
    expect(h.heading).toContain('Новий рік');
    expect(h.h1).toBe(h.heading);
  });

  it('без форми «у …» — заголовок з назвою країни, у H1 неосновної сторінки ще й назва сторінки', () => {
    const h = countryHeading(tr, {}, { main: false, countryName: 'Країна', pageTitle: 'Місто', season: SEASON_VALUES });
    expect(h.heading).toBe(t('title', { ...SEASON_VALUES, country: 'Країна' }));
    expect(h.h1).toBe(`${h.heading} · Місто`);
  });
});

describe('блоки сторінки до першої трансляції', () => {
  it('крихти: Головна › Країни › Японія — адреси без мовного префікса', () => {
    renderApp(<CountryPrefestCrumbs countryName={jp.name.uk} />, PRE);
    const nav = screen.getByRole('navigation', { name: t('breadcrumbLabel') });
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href')?.replace(/(.)\/$/, '$1'))).toEqual(['/', '/countries']);
    expect(within(nav).getByText(jp.name.uk)).toHaveAttribute('aria-current', 'page');
  });

  it('крихти неосновної сторінки: країна — посиланням на основну сторінку', () => {
    renderApp(<CountryPrefestCrumbs countryName="Австралія" pageTitle="Перт" mainPath="/country/australia/sydney/" />, PRE);
    const nav = screen.getByRole('navigation');
    expect(within(nav).getByRole('link', { name: 'Австралія' })).toHaveAttribute('href', expect.stringMatching(/^\/country\/australia\/sydney\/?$/));
    expect(within(nav).getByText('Перт')).toHaveAttribute('aria-current', 'page');
  });

  it('ряд дій time2fest.com: графік, інші країни поясу, кімната, поділитись — без PrefestProvider', () => {
    renderApp(<CountryActions iso="JP" zoneId={jpZone.id} midnightMs={jpZone.midnightMs} title={jp.name.uk} />, PRE);
    const row = document.querySelector('[data-country-actions]');
    expect(row).not.toBeNull();
    const actions = [...row!.querySelectorAll('[data-country-action]')].map((e) => e.getAttribute('data-country-action'));
    expect(actions).toEqual(['schedule', 'zone', 'room', 'share']);
    expect(row!.querySelector('[data-country-action="room"]')).toHaveAttribute('href', expect.stringMatching(/^\/room\/?$/));
  });

  it('«Трансляції - очікуються» з фото набору замість порожніх карток', () => {
    const kit = countryKit('JP', jpPage, 'uk', jp.name.uk, jp.name.uk);
    renderApp(
      <ExpectedCards
        country={jp.name.uk}
        kinds={kit.expectedKinds}
        city={data.citiesById.get(jpPage.cityIds[0]!)!.name.uk}
        photo={kit.photo}
        illustrationId={jp.illustrationId}
        midnightMs={jpZone.midnightMs}
      />,
      PRE,
    );
    const section = document.querySelector('[data-expected-cards]');
    expect(section).not.toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(jp.name.uk);
    expect(section!.querySelectorAll('[data-expected-card]').length).toBeGreaterThan(0);
    if (kit.photo) expect(section!.querySelector('img')).toHaveAttribute('src', kit.photo.src);
  });

  it('«Того ж часу Новий рік зустрічають»: країни поясу, без самої країни, посилання на їхні сторінки', () => {
    const list = zoneNeighbours(data, 'JP', jpZone.id);
    expect(list.some((c) => c.iso === 'JP')).toBe(false);
    renderApp(<CountryNeighbours data={data} iso="JP" zoneId={jpZone.id} />, PRE);
    expect(screen.getByRole('heading', { name: t('neighborsTitle') })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(list.length);
  });
});

describe('сторінка країни повного сайту підключає блоки', () => {
  it('CountryLive: крихти, заголовок набору, ряд дій і «очікуються» — лише з набором (повний сайт), демо — як було', () => {
    const src = readFileSync('components/country/CountryLive.tsx', 'utf8');
    expect(src).toContain('CountryPrefestCrumbsLazy');
    expect(src).toContain('CountryActionsLazy');
    expect(src).toContain('ExpectedCardsLazy');
    expect(src).toContain('displayName: title2fest.heading');
    const lazy = readFileSync('components/country/CountryPrefestLazy.tsx', 'utf8');
    expect(lazy).toContain("process.env.NEXT_PUBLIC_DEMO === '1'");
    expect(lazy).toContain("process.env.NEXT_PUBLIC_PRELAUNCH !== '1'");
  });
});
