import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { TvScreen } from '@/components/tv/TvScreen';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.tv');
  return fullSiteMetadata('/tv/', { title: t('title'), robots: { index: false, follow: false } });
}

/** Режим вечірки (S-TV): склад сторінки — `components/tv/TvScreen.tsx` (C22). */
export default function TvPage() {
  return <TvScreen />;
}
