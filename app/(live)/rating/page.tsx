import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { LiveFrame } from '@/components/site/LiveFrame';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const RatingPrefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/RatingPrelaunch') as typeof import('@/components/prelaunch/RatingPrelaunch')).RatingPrelaunch : null;
const RatingLive = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? () => null : (require('@/components/rating/RatingPage') as typeof import('@/components/rating/RatingPage')).RatingPage;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('rating', { text: 'siteMeta.rating' });

/** «Рейтинг святкувань» — у макеті `(live)` з чатом праворуч (рішення власника 2026-11-07). */
export default function Rating() {
  // SPEC-22b: повний сайт до першої півночі — «Оцінювання ще не почалось» з відліком, як time2fest.com (`RatingPage` сам
  // вимикає це з першою північчю). Демо — як було.
  return <LiveFrame page="rating">{RatingPrefest ? <RatingPrefest /> : <RatingLive preStart={FULL_SITE_BUILD} />}</LiveFrame>;
}
