import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { SchedulePage } from '@/components/schedule/SchedulePage';
import { KitScheduleArt } from '@/components/schedule/KitScheduleArt';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { LiveFrame } from '@/components/site/LiveFrame';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const PrefestArt = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/SchedulePrelaunch') as typeof import('@/components/prelaunch/SchedulePrelaunch')).PrefestScheduleArt : null;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('schedule', { text: 'siteMeta.schedule', closed: true });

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
