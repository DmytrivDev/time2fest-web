import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { CountryLive } from '@/components/country/CountryLive';
import { getData } from '@/lib/data/load';
import { countryBySlugParam, urlSlugOf } from '@/lib/i18n/countrySlug';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';

/**
 * Сторінка країни, пульт (S-COUNTRY, US2): склад — `components/country/CountryLive.tsx` (ІНВ 4.3).
 * Статичні сторінки для всіх країн з `countries.json` за адресою `/country/<urlSlug>/` (`lib/i18n/countrySlug.ts`; демо — каталожний slug); невідомий slug — 404 (`dynamicParams = false`).
 * Перехід сюди з головної («Лишитися тут ›») — клієнтський у межах `(live)`: плеєр макета не перемонтовується (SC-003).
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return getData().countries.map((c) => ({ slug: urlSlugOf(c) }));
}

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const country = getData().countriesBySlug.get(countryBySlugParam(slug) ?? '');
  const t = await getTranslations('siteMeta.country');
  return country ? fullSiteMetadata(`/country/${urlSlugOf(country)}/`, { title: t('title', { country: country.name.uk }) }) : {};
}

export default async function CountryPage({ params }: Params) {
  const { slug } = await params;
  const country = getData().countriesBySlug.get(countryBySlugParam(slug) ?? '');
  if (!country) notFound();
  return <CountryLive iso={country.iso} />;
}
