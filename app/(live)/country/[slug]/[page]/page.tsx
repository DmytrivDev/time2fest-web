import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getData } from '@/lib/data/load';
import { countryBySlugParam, urlSlugOf } from '@/lib/i18n/countrySlug';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { countrySeo, SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { countryPagesOf, hasZonePages, pageBySlug, pageTitleOf } from '@/lib/pages/countryPages';
import { countryIndexable, siteData, unitIndexable } from '@/lib/prelaunch/siteData';
import { countryKit } from '@/lib/data/countryKit';
import { IS_DEMO_BUILD } from '@/lib/env';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/CountryPage') as typeof import('@/components/prelaunch/CountryPage')).CountryPage : null;
const Live = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/country/CountryLive') as typeof import('@/components/country/CountryLive')).CountryLive;
/* eslint-enable @typescript-eslint/no-require-imports */

/**
 * Сторінка поясу/регіону країни з кількома поясами (SPEC-24, AC-1, AC-4): `/country/<urlSlug>/<слаг>/` — склад той самий,
 * що в сторінки країни (`CountryLive`), пояс — з адреси. Демо лишає каталожний slug країни (SPEC-25 D5), слаг поясу — той
 * самий. Невідомий слаг — 404 (`dynamicParams = false`, AC-5).
 */
export const dynamicParams = false;

export function generateStaticParams() {
  const data = getData();
  return data.countries.flatMap((c) => {
    const pages = countryPagesOf(data, c);
    return hasZonePages(pages) ? pages.map((p) => ({ slug: urlSlugOf(c), page: p.slug! })) : [];
  });
}

type Params = { params: Promise<{ slug: string; page: string }> };

function resolve(slug: string, pageSlug: string) {
  const data = getData();
  const country = data.countriesBySlug.get(countryBySlugParam(slug) ?? '');
  if (!country) return null;
  const page = pageBySlug(countryPagesOf(data, country), pageSlug);
  if (!page || page.slug === null) return null;
  const title = pageTitleOf(page, SITE_LOCALE, (id) => data.citiesById.get(id)?.name.uk ?? '');
  // Основна сторінка — назва країни (як було); інші — «Сідней · Австралія».
  const name = page.main ? country.name.uk : `${title} · ${country.name.uk}`;
  return { country, page, name, title };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, page: pageSlug } = await params;
  const r = resolve(slug, pageSlug);
  if (!r) return {};
  // SPEC-22b M2: повний сайт — теги передстарту (`countryMetadata` для основної сторінки, `zoneMetadata` для решти).
  const seo = !IS_DEMO_BUILD ? countrySeo(slug, pageSlug) : null;
  if (seo) return seo.metadata();
  const t = await getTranslations('siteMeta.country');
  // hreflang — за правилом передстарту (AC-16, В14): основна сторінка — як країна, інші — лише з власним набором одиниці.
  return fullSiteMetadata(r.page.path, { title: t('title', { country: r.name }) }, {
    alternates: r.page.main ? countryIndexable(r.country.iso) : unitIndexable(r.page.unitKey),
  });
}

export default async function CountryZonePage({ params }: Params) {
  const { slug, page: pageSlug } = await params;
  const r = resolve(slug, pageSlug);
  if (!r) notFound();
  const seo = !IS_DEMO_BUILD ? countrySeo(slug, pageSlug) : null;
  // Повний сайт (SPEC-22b паритет): розповідь поясу й фото набору, як на time2fest.com; демо — без змін.
  const kit = FULL_SITE_BUILD ? countryKit(r.country.iso, r.page, SITE_LOCALE, r.title, r.country.name.uk) : undefined;
  return (
    <>
      {seo ? <SiteJsonLd page="country" crumb={seo.crumb} /> : null}
      {Prefest ? <Prefest site={siteData(SITE_LOCALE, r.country.iso)} iso={r.country.iso} pageSlug={r.page.slug} /> : null}
      {Live ? <Live iso={r.country.iso} pageSlug={r.page.slug} kit={kit} /> : null}
    </>
  );
}
