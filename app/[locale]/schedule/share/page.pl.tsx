import type { Metadata } from 'next';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { SharedSchedulePrelaunch } from '@/components/prelaunch/SchedulePrelaunch';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** Чужий графік за посиланням (`?r=…&n=…&c=…`, рішення власника 2026-12-18): лише перегляд; закрита (`noindex`). */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'scheduleShare');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="schedule" page="S-SCHEDULE-SHARE" solo pinned>
      <SharedSchedulePrelaunch />
    </SiteShell>
  );
}
