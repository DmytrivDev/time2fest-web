import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CountryPage } from '@/components/prelaunch/CountryPage';
import { JsonLd } from '@/components/prelaunch/JsonLd';
import { isLocale } from '@/i18n/locales';
import { getData } from '@/lib/data/load';
import { countryPagesOf, hasZonePages, pageBySlug, pageTitleOf, regionOf } from '@/lib/pages/countryPages';
import { countryMetadata } from '@/lib/prelaunch/seo';
import { COUNTRY_EXTRAS, inCountryOf, isoByUrlSlug } from '@/lib/prelaunch/site';
import { countryIndexable, describedIsos, siteData } from '@/lib/prelaunch/siteData';

type Params = Promise<{ locale: string; slug: string; page: string }>;

/**
 * Сторінка поясу/регіону країни з кількома поясами (SPEC-24 AC-1, AC-4): `/<мова>/country/<urlSlug>/<слаг>/`, слаг однаковий
 * для всіх мов (`pageSlug` міста в даних). Мови — з макета `[locale]`. Невідомий слаг — 404 (`dynamicParams = false`, AC-5).
 */
export function generateStaticParams() {
  const data = getData();
  return Object.entries(COUNTRY_EXTRAS).flatMap(([iso, c]) => {
    const country = data.countriesByIso.get(iso);
    const pages = country ? countryPagesOf(data, country, c.urlSlug) : [];
    return hasZonePages(pages) ? pages.map((p) => ({ slug: c.urlSlug, page: p.slug! })) : [];
  });
}
export const dynamicParams = false;

async function resolve(params: Params) {
  const { locale, slug, page: pageSlug } = await params;
  const iso = isoByUrlSlug(slug);
  if (!isLocale(locale) || !iso) notFound();
  const data = getData();
  const country = data.countriesByIso.get(iso);
  const page = country ? pageBySlug(countryPagesOf(data, country, slug), pageSlug) : undefined;
  if (!country || !page || page.slug === null) notFound();
  const site = siteData(locale, iso);
  const name = site.names?.countries[iso] ?? country.name.uk ?? iso;
  const cityName = (id: string) => site.names?.cities[id] ?? data.citiesById.get(id)?.name.uk ?? id;
  const title = pageTitleOf(page, locale, cityName);
  return {
    locale,
    iso,
    slug,
    page,
    site,
    name,
    title,
    described: describedIsos(locale).includes(iso),
    indexable: countryIndexable(iso),
  };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, iso, name, slug, page, title, described, indexable, site } = await resolve(params);
  const path = `${slug}/${page.slug}`;
  // Основна сторінка — як сторінка країни досі (meta набору країни / шаблон). Інші — meta одиниці, якщо є; інакше шаблон
  // «лише факти» з назвою поясу/регіону, `noindex` (власні набори поясів і шаблон `prelaunch.meta.zone.*` — SPEC-24 R2).
  if (page.main) {
    return countryMetadata(locale, iso, name, path, described, indexable, inCountryOf(site, iso), site.stories[iso]?.meta);
  }
  const unitMeta = site.stories[page.unitKey]?.meta;
  const region = regionOf(page.regionId);
  return countryMetadata(
    locale,
    iso,
    `${title} · ${name}`,
    path,
    Boolean(unitMeta),
    false,
    region?.in[locale],
    unitMeta,
  );
}

export default async function Page({ params }: { params: Params }) {
  const { locale, iso, site, name, slug, page } = await resolve(params);
  return (
    <>
      <JsonLd locale={locale} page="country" crumb={{ name, path: `/country/${slug}/${page.slug}/` }} />
      <CountryPage site={site} iso={iso} pageSlug={page.slug} />
    </>
  );
}
