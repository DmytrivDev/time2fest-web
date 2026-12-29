import type { Metadata } from 'next';
import { HomeGames } from '@/components/home/HomeGames';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { getData } from '@/lib/data/load';
import { railScenes } from '@/lib/scene/railScenes';
import { siteData } from '@/lib/prelaunch/siteData';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/HomePage') as typeof import('@/components/prelaunch/HomePage')).HomePage : null;
const Live = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/home/HomeLive') as typeof import('@/components/home/HomeLive')).HomeLive;
/* eslint-enable @typescript-eslint/no-require-imports */

export function generateMetadata(): Promise<Metadata> {
  return sitePageMetadata('home', fullSiteMetadata('/'));
}

/** Головна: до свята - відлік і карта, на свято - ефір і ті самі блоки під ним. */
export default function HomePage() {
  return (
    <>
      <SiteJsonLd page="home" />
      {Prefest ? <Prefest site={siteData(SITE_LOCALE)} games={<HomeGames />} railScenes={railScenes(getData())} /> : null}
      {Live ? <Live festive={FULL_SITE_BUILD ? siteData(SITE_LOCALE) : null} games={FULL_SITE_BUILD ? <HomeGames /> : null} /> : null}
    </>
  );
}
