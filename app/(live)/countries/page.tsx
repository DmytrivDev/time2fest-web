import type { Metadata } from 'next';
import { SiteJsonLd, siteMeta } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/CountriesPage') as typeof import('@/components/prelaunch/CountriesPage')).CountriesPage : null;
const Live = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/countries/CountryList') as typeof import('@/components/countries/CountryList')).CountryList;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('countries', { text: 'siteMeta.countries', description: true });

/** Країни й міста (S-COUNTRIES / S-LIST, ІНВ C19): довідник країн за поясами — `components/countries/CountryList.tsx`. Плеєра немає; чат — як на головній. */
export default function CountriesPage() {
  return (
    <>
      <SiteJsonLd page="countries" />
      {Prefest ? <Prefest site={siteData(SITE_LOCALE)} /> : null}
      {Live ? <Live /> : null}
    </>
  );
}
