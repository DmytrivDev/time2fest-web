import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { RatingPage } from '@/components/rating/RatingPage';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.rating');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('rating', fullSiteMetadata('/rating/', { title: t('title') }));
}

/** «Рейтинг святкувань» — у макеті `(live)` з чатом праворуч (рішення власника 2026-11-07). */
export default function Rating() {
  // SPEC-22b: повний сайт до першої півночі — «Оцінювання ще не почалось» з відліком, як time2fest.com (`RatingPage` сам
  // вимикає це з першою північчю). Демо — як було.
  return <RatingPage preStart={FULL_SITE_BUILD} />;
}
