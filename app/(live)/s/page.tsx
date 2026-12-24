import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { SharedSchedulePage } from '@/components/schedule/SharedSchedulePage';
import { KitScheduleArt } from '@/components/schedule/KitScheduleArt';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { LiveFrame } from '@/components/site/LiveFrame';

/** Чужий графік за посиланням (`/s/<id>`, 2026-12-18): лише перегляд, `noindex`. */
export const generateMetadata = (): Promise<Metadata> => siteMeta('scheduleShare', { text: 'siteMeta.scheduleShare', closed: true });

export default function ScheduleShare() {
  // SPEC-22b: повний сайт — сцени наборів у картках вікон поясу й заміни, як time2fest.com; демо — як було.
  return (
    <LiveFrame page="scheduleShare">
      {FULL_SITE_BUILD ? <KitScheduleArt /> : null}
      <SharedSchedulePage />
    </LiveFrame>
  );
}
