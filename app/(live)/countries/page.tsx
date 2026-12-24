import type { Metadata } from 'next';
import { SiteJsonLd, siteMeta } from '@/lib/i18n/fullSiteSeo';
import { LiveFrame } from '@/components/site/LiveFrame';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Countries = process.env.NEXT_PUBLIC_PRELAUNCH === '1'
  ? (require('@/components/countries/CountriesPrefest') as typeof import('@/components/countries/CountriesPrefest')).CountriesPrefest
  : (require('@/components/countries/CountryList') as typeof import('@/components/countries/CountryList')).CountryList;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('countries', { text: 'siteMeta.countries', description: true });

/** Країни й міста (S-COUNTRIES / S-LIST, ІНВ C19): довідник країн за поясами — `components/countries/CountryList.tsx`. Плеєра немає; чат — як на головній. */
export default function CountriesPage() {
  return (
    <>
      <SiteJsonLd page="countries" />
      <LiveFrame page="countries">
        <Countries />
      </LiveFrame>
    </>
  );
}
