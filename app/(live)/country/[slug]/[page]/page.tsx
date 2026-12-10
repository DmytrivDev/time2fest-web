import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { CountryLive } from '@/components/country/CountryLive';
import { getData } from '@/lib/data/load';
import { countryBySlugParam, urlSlugOf } from '@/lib/i18n/countrySlug';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { countryPagesOf, hasZonePages, pageBySlug, pageTitleOf } from '@/lib/pages/countryPages';
import { countryIndexable, unitIndexable } from '@/lib/prelaunch/siteData';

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
  return { country, page, name };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, page: pageSlug } = await params;
  const r = resolve(slug, pageSlug);
  const t = await getTranslations('siteMeta.country');
  if (!r) return {};
  // hreflang — за правилом передстарту (AC-16, В14): основна сторінка — як країна, інші — лише з власним набором одиниці.
  return fullSiteMetadata(r.page.path, { title: t('title', { country: r.name }) }, {
    alternates: r.page.main ? countryIndexable(r.country.iso) : unitIndexable(r.page.unitKey),
  });
}

export default async function CountryZonePage({ params }: Params) {
  const { slug, page: pageSlug } = await params;
  const r = resolve(slug, pageSlug);
  if (!r) notFound();
  return <CountryLive iso={r.country.iso} pageSlug={r.page.slug} />;
}
