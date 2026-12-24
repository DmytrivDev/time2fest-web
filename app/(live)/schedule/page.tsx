import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { SchedulePage } from '@/components/schedule/SchedulePage';
import { KitScheduleArt } from '@/components/schedule/KitScheduleArt';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { LiveFrame } from '@/components/site/LiveFrame';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const PrefestArt = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/SchedulePrelaunch') as typeof import('@/components/prelaunch/SchedulePrelaunch')).PrefestScheduleArt : null;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.schedule');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('schedule', fullSiteMetadata('/schedule/', { title: t('title'), robots: { index: false, follow: false } }));
}

/** «Мій графік»: `components/schedule/SchedulePage.tsx` (поки порожня сторінка). Плеєра немає; чат — як на «Країнах і містах». */
export default function Schedule() {
  // SPEC-22b: повний сайт — сцени наборів у картках вікон поясу й заміни, як time2fest.com; демо — як було.
  return (
    <LiveFrame page="schedule">
      {PrefestArt ? <PrefestArt /> : null}
      {FULL_SITE_BUILD ? <KitScheduleArt /> : null}
      <SchedulePage />
    </LiveFrame>
  );
}
