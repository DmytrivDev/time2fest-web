import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ZoneRedirect } from '@/components/country/ZoneRedirect';
import { getData } from '@/lib/data/load';
import { countryBySlugParam, urlSlugOf } from '@/lib/i18n/countrySlug';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { countrySeo, SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { baseRedirectTargets, countryPagesOf, hasZonePages, mainPage } from '@/lib/pages/countryPages';
import { countryIndexable, siteData } from '@/lib/prelaunch/siteData';
import { countryKit } from '@/lib/data/countryKit';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { IS_DEMO_BUILD } from '@/lib/env';
import { PREFEST } from '@/lib/site/status';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/CountryPage') as typeof import('@/components/prelaunch/CountryPage')).CountryPage : null;
const Live = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/country/CountryLive') as typeof import('@/components/country/CountryLive')).CountryLive;
/* eslint-enable @typescript-eslint/no-require-imports */

/**
 * Сторінка країни, пульт (S-COUNTRY, US2): склад — `components/country/CountryLive.tsx` (ІНВ 4.3).
 * Статичні сторінки для всіх країн з `countries.json` за адресою `/country/<urlSlug>/` (`lib/i18n/countrySlug.ts`; демо — каталожний slug); невідомий slug — 404 (`dynamicParams = false`).
 * Перехід сюди з головної («Лишитися тут ›») — клієнтський у межах `(live)`: плеєр макета не перемонтовується (SC-003).
 * Країна з кількома поясами (SPEC-24 AC-8): тут лише запасна сторінка `noindex` з canonical на основний пояс, яка на клієнті
 * замінює адресу на сторінку поясу (`ZoneRedirect`); самі пояси — `[page]/page.tsx`.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  const data = getData();
  return data.countries
    // До свята основу країни з кількома поясами веде 301 (`_redirects`), на свято - запасна сторінка нижче.
    .filter((c) => !PREFEST || !hasZonePages(countryPagesOf(data, c)))
    .map((c) => ({ slug: urlSlugOf(c) }));
}

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const country = getData().countriesBySlug.get(countryBySlugParam(slug) ?? '');
  if (!country) return {};
  const pages = countryPagesOf(getData(), country);
  if (hasZonePages(pages)) {
    // Запасна сторінка основи: `noindex`, canonical — основна сторінка поясу, без hreflang.
    const main = mainPage(pages)!;
    const t = await getTranslations('siteMeta.country');
    const meta = fullSiteMetadata(main.path, { title: t('title', { country: country.name.uk }) }, { alternates: false });
    return { ...meta, robots: { index: false, follow: false } };
  }
  // SPEC-22b M2: повний сайт — title, опис, canonical, hreflang, robots, OG — як на передстарті (`countryMetadata`).
  const seo = !IS_DEMO_BUILD ? countrySeo(slug) : null;
  if (seo) return seo.metadata();
  const t = await getTranslations('siteMeta.country');
  // `country.name.uk` — назва в мові збірки: `getData()` підставляє словник мови (en/es/fr, демо — англійська), у uk — українська.
  // hreflang — як на передстарті: країна «лише факти» (не `countryIndexable`) — лише canonical (AC-13).
  return fullSiteMetadata(
    `/country/${urlSlugOf(country)}/`,
    { title: t('title', { country: country.name.uk }) },
    { alternates: countryIndexable(country.iso) },
  );
}

export default async function CountryPage({ params }: Params) {
  const { slug } = await params;
  const country = getData().countriesBySlug.get(countryBySlugParam(slug) ?? '');
  if (!country) notFound();
  const pages = countryPagesOf(getData(), country);
  if (hasZonePages(pages)) return <ZoneRedirect targets={baseRedirectTargets(getData(), pages)} />;
  const seo = !IS_DEMO_BUILD ? countrySeo(slug) : null;
  // Повний сайт (SPEC-22b паритет): фото набору в «Як святкувати», як на time2fest.com; демо — без змін.
  const page = mainPage(pages);
  const kit = FULL_SITE_BUILD && page ? countryKit(country.iso, page, SITE_LOCALE, country.name.uk, country.name.uk) : undefined;
  return (
    <>
      {seo ? <SiteJsonLd page="country" crumb={seo.crumb} /> : null}
      {Prefest ? <Prefest site={siteData(SITE_LOCALE, country.iso)} iso={country.iso} /> : null}
      {Live ? <Live iso={country.iso} kit={kit} /> : null}
    </>
  );
}
