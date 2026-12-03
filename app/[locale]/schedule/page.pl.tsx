import type { Metadata } from 'next';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { SchedulePage } from '@/components/schedule/SchedulePage';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** «Мій графік» — наявна сторінка (`components/schedule/SchedulePage`, мапа шляху `PathMap`) без чату; закрита (`noindex`). */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'schedule');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="schedule" page="S-SCHEDULE" solo pinned>
      <SchedulePage />
    </SiteShell>
  );
}
