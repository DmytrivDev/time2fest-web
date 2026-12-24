import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { SharedSchedulePage } from '@/components/schedule/SharedSchedulePage';
import { KitScheduleArt } from '@/components/schedule/KitScheduleArt';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { LiveFrame } from '@/components/site/LiveFrame';

/** Чужий графік за посиланням (`/s/<id>`, 2026-12-18): лише перегляд, `noindex`. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.scheduleShare');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('scheduleShare', fullSiteMetadata('/s/', { title: t('title'), robots: { index: false, follow: false } }));
}

export default function ScheduleShare() {
  // SPEC-22b: повний сайт — сцени наборів у картках вікон поясу й заміни, як time2fest.com; демо — як було.
  return (
    <LiveFrame page="scheduleShare">
      {FULL_SITE_BUILD ? <KitScheduleArt /> : null}
      <SharedSchedulePage />
    </LiveFrame>
  );
}
