import type { Metadata } from 'next';
import { RatingPrelaunch } from '@/components/prelaunch/RatingPrelaunch';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** «Рейтинг святкувань» до першої півночі (пакет 3.5): `components/prelaunch/RatingPrelaunch`. */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'rating');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="rating" page="S-PL-RATING" solo pinned mainId={null}>
      <RatingPrelaunch />
    </SiteShell>
  );
}
