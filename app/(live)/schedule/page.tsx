import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SchedulePage } from '@/components/schedule/SchedulePage';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.schedule');
  return fullSiteMetadata('/schedule/', { title: t('title'), robots: { index: false, follow: false } });
}

/** «Мій графік»: `components/schedule/SchedulePage.tsx` (поки порожня сторінка). Плеєра немає; чат — як на «Країнах і містах». */
export default function Schedule() {
  return <SchedulePage />;
}
