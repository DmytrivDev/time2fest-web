/**
 * SPEC-22b M2: метадані й JSON-LD повного сайту — ті самі, що в передстарту для тієї самої адреси (помічники
 * `lib/prelaunch/seo.ts`); демо — рівно ті, що сторінка мала.
 */
import { describe, expect, it, vi } from 'vitest';

// Тексти з `prelaunch.*` — ключем: порівнюємо, що повний сайт кличе ті самі помічники з тими самими значеннями.
vi.mock('next-intl/server', () => ({
  getTranslations: async (o: { locale?: string; namespace?: string } | string) => {
    const ns = typeof o === 'string' ? o : `${o.locale}:${o.namespace}`;
    return (key: string, values?: Record<string, string>) => `${ns}.${key}${values ? JSON.stringify(values) : ''}`;
  },
}));

const { countrySeo, legalCrumb, sitePageMetadata } = await import('@/lib/i18n/fullSiteSeo');
const seo = await import('@/lib/prelaunch/seo');
const { countryPageModels } = await import('../../../scripts/prelaunch/zone-pages.mjs');
const { siteData, describedIsos, countryIndexable, unitIndexable } = await import('@/lib/prelaunch/siteData');
const { inCountryOf } = await import('@/lib/prelaunch/site');

describe('sitePageMetadata', () => {
  it('демо: метадані сторінки як були', async () => {
    const base = { title: 'Pass — Time2Fest' };
    expect(await sitePageMetadata('pass', base, { full: false })).toBe(base);
  });

  it('повний сайт: те саме, що pageMetadata передстарту мовою збірки (canonical, hreflang, robots, OG, Twitter)', async () => {
    for (const locale of ['en', 'uk', 'es', 'fr'] as const)
      for (const page of ['home', 'countries', 'pass', 'terms', 'credits', 'room', 'rating', 'gift', 'account'] as const)
        expect(await sitePageMetadata(page, {}, { full: true, locale })).toEqual(await seo.pageMetadata(locale, page));
    const m = await sitePageMetadata('pass', {}, { full: true, locale: 'es' });
    expect(m.alternates?.canonical).toBe('https://time2fest.com/es/pass/');
    expect(m.openGraph).toMatchObject({ url: 'https://time2fest.com/es/pass/', locale: 'es_ES' });
    // Тестова збірка (тут) — не для домену: noindex.
    expect(m.robots).toEqual({ index: false, follow: false });
    // Закрита сторінка — без hreflang.
    expect((await sitePageMetadata('gift', {}, { full: true, locale: 'en' })).alternates).toEqual({
      canonical: 'https://time2fest.com/gift/',
    });
  });

  it('крихта документа — назва документа мовою сторінки', () => {
    expect(legalCrumb('terms', 'en').path).toBe('/terms/');
    expect(legalCrumb('terms', 'en').name.length).toBeGreaterThan(0);
  });
});

describe('countrySeo', () => {
  it('країна з одним поясом: countryMetadata з тими самими аргументами, що на передстарті', async () => {
    const one = countryPageModels().find((m) => !m.multi && m.urlSlug === 'japan')!;
    const r = countrySeo(one.urlSlug, null, 'fr')!;
    const site = siteData('fr', one.iso);
    const name = site.names?.countries[one.iso] ?? one.iso;
    expect(r.crumb).toEqual({ name, path: '/country/japan/' });
    expect(await r.metadata()).toEqual(
      await seo.countryMetadata('fr', one.iso, name, 'japan', describedIsos('fr').includes(one.iso), countryIndexable(one.iso), inCountryOf(site, one.iso), site.stories[one.iso]?.meta),
    );
  });

  it('країна з кількома поясами: основна сторінка — як країна, інші — zoneMetadata з крихтою до основної', async () => {
    const m = countryPageModels().find((x) => x.multi && x.pages.length > 1)!;
    const main = m.pages.find((p) => p.main)!;
    const other = m.pages.find((p) => !p.main)!;
    const rMain = countrySeo(m.urlSlug, main.slug, 'en')!;
    const rOther = countrySeo(m.urlSlug, other.slug, 'en')!;
    expect(rMain.crumb.path).toBe(main.path);
    expect(rMain.crumb.parent).toBeUndefined();
    expect(rOther.crumb).toMatchObject({ path: other.path, parent: { path: main.path } });
    const meta = await rOther.metadata();
    expect(meta.alternates?.canonical).toBe(`https://time2fest.com${other.path}`);
    expect(Boolean(meta.alternates && 'languages' in meta.alternates)).toBe(unitIndexable(other.unitKey));
    expect((await rMain.metadata()).alternates?.canonical).toBe(`https://time2fest.com${main.path}`);
  });

  it('невідома адреса — null', () => {
    expect(countrySeo('no-such-country')).toBeNull();
    expect(countrySeo('japan', 'nowhere')).toBeNull();
  });
});
