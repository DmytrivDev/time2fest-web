/**
 * SPEC-25 W16 (AC-13…AC-16): canonical і hreflang повного сайту — ті самі, що дають помічники передстартового сайту для
 * тієї самої адреси; закриті сторінки — без hreflang; усе `noindex`; OG-мова — мова збірки; демо — метадані як були.
 */
import { describe, expect, it } from 'vitest';
import { fullSiteAlternates, fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { PRIVATE_ROUTES } from '@/lib/prelaunch/pages.mjs';
import { absoluteUrl, alternatesFor } from '@/lib/prelaunch/seo';
import { countryIndexable } from '@/lib/prelaunch/siteData';

describe('fullSiteMetadata', () => {
  it('es: /country/japan/ — canonical на себе, hreflang uk/en/es/fr + x-default = en, як у передстарту', () => {
    const m = fullSiteMetadata('/country/japan/', { title: 'Japón' }, { locale: 'es', full: true });
    expect(m.title).toBe('Japón');
    expect(m.alternates?.canonical).toBe('https://time2fest.com/es/country/japan/');
    expect(m.alternates?.canonical).toBe(absoluteUrl('es', '/country/japan/'));
    expect(m.alternates?.languages).toEqual(alternatesFor('/country/japan/'));
    expect(m.alternates?.languages).toEqual({
      en: 'https://time2fest.com/country/japan/',
      uk: 'https://time2fest.com/uk/country/japan/',
      es: 'https://time2fest.com/es/country/japan/',
      fr: 'https://time2fest.com/fr/country/japan/',
      'x-default': 'https://time2fest.com/country/japan/',
    });
    expect(m.robots).toEqual({ index: false, follow: false });
    expect(m.openGraph).toEqual({ locale: 'es_ES' });
  });

  it('es: /account/ — закрита: canonical є, hreflang немає, noindex', () => {
    const m = fullSiteMetadata('/account/', { title: 'Cuenta' }, { locale: 'es', full: true });
    expect(m.alternates).toEqual({ canonical: 'https://time2fest.com/es/account/' });
    expect(m.robots).toEqual({ index: false, follow: false });
  });

  it('кожна закрита сторінка (PRIVATE_ROUTES) — без hreflang', () => {
    for (const p of PRIVATE_ROUTES) expect(fullSiteMetadata(p, {}, { locale: 'fr', full: true }).alternates).not.toHaveProperty('languages');
  });

  it('en — без префікса; OG-мова за збіркою', () => {
    const m = fullSiteMetadata('/', {}, { locale: 'en', full: true });
    expect(m.alternates?.canonical).toBe('https://time2fest.com/');
    expect(m.openGraph).toEqual({ locale: 'en_US' });
    expect(fullSiteMetadata('/', {}, { locale: 'uk', full: true }).openGraph).toEqual({ locale: 'uk_UA' });
    expect(fullSiteMetadata('/', {}, { locale: 'fr', full: true }).openGraph).toEqual({ locale: 'fr_FR' });
  });

  it('robots сторінки (schedule, tv) замінюється тим самим noindex; title й опис лишаються', () => {
    const m = fullSiteMetadata('/schedule/', { title: 'T', description: 'D', robots: { index: false, follow: false } }, { locale: 'uk', full: true });
    expect(m).toMatchObject({ title: 'T', description: 'D', robots: { index: false, follow: false } });
  });

  it('демо: метадані рівно ті, що сторінка мала', () => {
    const base = { title: 'Rating — Time2Fest' };
    expect(fullSiteMetadata('/rating/', base, { full: false })).toBe(base);
    expect(fullSiteMetadata('/', undefined, { full: false })).toEqual({});
  });

  it('збірка юніт-тестів (uk, повний сайт) — за замовчуванням /uk/', () => {
    expect(fullSiteMetadata('/rating/').alternates?.canonical).toBe('https://time2fest.com/uk/rating/');
    expect(fullSiteAlternates('/rating/')['x-default']).toBe('https://time2fest.com/rating/');
  });

  it('alternates: false — відкрита сторінка без hreflang, canonical лишається (країна «лише факти»)', () => {
    const m = fullSiteMetadata('/country/niue/', { title: 'Niue' }, { locale: 'fr', full: true, alternates: false });
    expect(m.alternates).toEqual({ canonical: 'https://time2fest.com/fr/country/niue/' });
    expect(m.robots).toEqual({ index: false, follow: false });
    expect(fullSiteMetadata('/country/niue/', {}, { locale: 'fr', full: true, alternates: true }).alternates).toHaveProperty('languages');
  });

  it('країни «лише факти» за правилом передстарту (countryIndexable) — без hreflang', () => {
    // З 2026-12-11 набір є в кожної з 246 країн; «лише факти» лишається для коду без набору (ZZ).
    for (const iso of ['ZZ']) {
      expect(countryIndexable(iso)).toBe(false);
      const m = fullSiteMetadata(`/country/${iso}/`, {}, { locale: 'en', full: true, alternates: countryIndexable(iso) });
      expect(m.alternates).not.toHaveProperty('languages');
    }
  });
});
