/**
 * SEO сторінок повного сайту для домену (SPEC-22b M2): ті самі title, опис, canonical, hreflang, robots, Open Graph,
 * Twitter і JSON-LD, що й у передстартового сайту для тієї самої адреси, — тими самими помічниками `lib/prelaunch/seo.ts`
 * (`pageMetadata`, `countryMetadata`, `zoneMetadata`, `JsonLd`) мовою збірки (`SITE_LOCALE`). Індексацію вмикає лише
 * збірка `prod` (`SITE_INDEX_BUILD` → `INDEX_BUILD`); тестові збірки повного сайту — ті самі теги з `noindex`.
 * Демо — без змін: сторінка отримує рівно ті метадані, що мала (`fallback`), JSON-LD немає.
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JsonLd } from '@/components/prelaunch/JsonLd';
import { getData } from '@/lib/data/load';
import { IS_DEMO_BUILD } from '@/lib/env';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { countryPagesOf, mainPage, pageBySlug, pageTitleOf } from '@/lib/pages/countryPages';
import { loadLegal, type LegalId } from '@/lib/prelaunch/legal';
import { countryMetadata, pageMetadata, zoneMetadata, type MetaPage } from '@/lib/prelaunch/seo';
import { inCountryOf, isoByUrlSlug } from '@/lib/prelaunch/site';
import { countryIndexable, describedIsos, siteData, unitIndexable } from '@/lib/prelaunch/siteData';
import type { Locale } from '@/i18n/locales';

/** Сторінки повного сайту з відповідником на передстарті (`/pricing/` — окремо: `app/pricing/page.full.tsx` бере `pageMetadata` сам). */
export type SitePage = Exclude<MetaPage, 'country' | 'notFound' | 'pricing'>;

/** Ланки хлібних крихт (`jsonLdFor`). */
export interface Crumb {
  name: string;
  path: string;
  parent?: { name: string; path: string };
}

/** Метадані сторінки: повний сайт — як на передстарті; демо — `fallback` (те, що сторінка мала до SPEC-22b). */
export async function sitePageMetadata(
  page: SitePage,
  fallback: Metadata | Promise<Metadata>,
  opts: { full?: boolean; locale?: Locale } = {},
): Promise<Metadata> {
  if (!(opts.full ?? !IS_DEMO_BUILD)) return fallback;
  return pageMetadata(opts.locale ?? SITE_LOCALE, page);
}

/**
 * Метадані сторінки одним рядком: сайт (обидва статуси) - `pageMetadata` мовою збірки; демо - назва й опис зі словника `text`
 * (`getTranslations` тут ледачий: до свята демо-текстів у наборі немає).
 */
export async function siteMeta(
  page: SitePage,
  demo: { text: string; title?: string; description?: boolean; closed?: boolean },
): Promise<Metadata> {
  if (!IS_DEMO_BUILD) return pageMetadata(SITE_LOCALE, page);
  const t = await getTranslations(demo.text as 'siteMeta.pass');
  return {
    title: t((demo.title ?? 'title') as 'title'),
    ...(demo.description ? { description: t('description' as 'title') } : {}),
    ...(demo.closed ? { robots: { index: false, follow: false } } : {}),
  };
}

/** Службовий документ (`/terms/` …): метадані й крихта — як на передстарті. */
export function legalCrumb(id: LegalId, locale: Locale = SITE_LOCALE): Crumb {
  return { name: loadLegal(id, locale).title, path: `/${id}/` };
}

/**
 * Сторінка країни з одним поясом `/country/<urlSlug>/` або сторінка поясу `/country/<urlSlug>/<слаг>/` — те саме, що
 * `resolve` + `generateMetadata` сторінок `app/[locale]/country/**` (`page.pl.tsx`). `null` — адреси немає.
 */
export function countrySeo(
  slug: string,
  pageSlug: string | null = null,
  locale: Locale = SITE_LOCALE,
): { metadata: () => Promise<Metadata>; crumb: Crumb } | null {
  const iso = isoByUrlSlug(slug);
  if (!iso) return null;
  const data = getData();
  const country = data.countriesByIso.get(iso);
  const site = siteData(locale, iso);
  const name = site.names?.countries[iso] ?? country?.name.uk ?? iso;
  const described = describedIsos(locale).includes(iso);
  const indexable = countryIndexable(iso);
  if (pageSlug === null) {
    return {
      metadata: () =>
        countryMetadata(locale, iso, name, slug, described, indexable, inCountryOf(site, iso), site.stories[iso]?.meta),
      crumb: { name, path: `/country/${slug}/` },
    };
  }
  if (!country) return null;
  const pages = countryPagesOf(data, country, slug);
  const page = pageBySlug(pages, pageSlug);
  if (!page || page.slug === null) return null;
  const cityName = (id: string) => site.names?.cities[id] ?? data.citiesById.get(id)?.name.uk ?? id;
  const title = pageTitleOf(page, locale, cityName);
  const mainSlug = mainPage(pages)?.slug ?? page.slug;
  const path = `${slug}/${page.slug}`;
  return {
    metadata: () =>
      page.main
        ? countryMetadata(locale, iso, name, path, described, indexable, inCountryOf(site, iso), site.stories[iso]?.meta)
        : zoneMetadata(locale, {
            path,
            place: title,
            country: name,
            open: unitIndexable(page.unitKey),
            kitMeta: site.stories[page.unitKey]?.meta,
          }),
    crumb: {
      name: page.main ? name : title,
      path: `/country/${slug}/${page.slug}/`,
      ...(page.main ? {} : { parent: { name, path: `/country/${slug}/${mainSlug}/` } }),
    },
  };
}

/** Крихта сторінки «Як працює кімната» (`/room/`) — як на передстарті. */
export async function roomCrumb(locale: Locale = SITE_LOCALE): Promise<Crumb> {
  const t = await getTranslations({ locale, namespace: 'prelaunch.roomInfo' });
  return { name: t('title'), path: '/room/' };
}

/** JSON-LD сторінки (`jsonLdFor`) — лише в повному сайті; демо — без нього, як було. */
export async function SiteJsonLd({
  page,
  crumb,
  full = !IS_DEMO_BUILD,
}: {
  page: MetaPage;
  crumb?: Crumb | Promise<Crumb>;
  full?: boolean;
}) {
  if (!full) return null;
  return <JsonLd locale={SITE_LOCALE} page={page} crumb={await crumb} />;
}
