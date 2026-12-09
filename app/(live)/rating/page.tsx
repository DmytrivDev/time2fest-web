import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { RatingPage } from '@/components/rating/RatingPage';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.rating');
  return fullSiteMetadata('/rating/', { title: t('title') });
}

/** «Рейтинг святкувань» — у макеті `(live)` з чатом праворуч (рішення власника 2026-11-07). */
export default function Rating() {
  return <RatingPage />;
}
