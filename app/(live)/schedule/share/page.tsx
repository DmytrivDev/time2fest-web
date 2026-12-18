import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SharedSchedulePage } from '@/components/schedule/SharedSchedulePage';

/** Чужий графік за посиланням (`?r=…&n=…&c=…`, 2026-12-18): лише перегляд, `noindex`. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.scheduleShare');
  return fullSiteMetadata('/schedule/share/', { title: t('title'), robots: { index: false, follow: false } });
}

export default function ScheduleShare() {
  return <SharedSchedulePage />;
}
