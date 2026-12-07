import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CountryList } from '@/components/countries/CountryList';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.countries');
  return { title: t('title'), description: t('description') };
}

/** Країни й міста (S-COUNTRIES / S-LIST, ІНВ C19): довідник країн за поясами — `components/countries/CountryList.tsx`. Плеєра немає; чат — як на головній. */
export default function CountriesPage() {
  return <CountryList />;
}
