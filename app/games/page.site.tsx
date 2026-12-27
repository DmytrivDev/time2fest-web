import type { Metadata } from 'next';
import { GamesHub } from '@/components/games/Hub';
import { SiteFrame } from '@/components/site/SiteFrame';
import { hubPage } from '@/lib/games/page';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

/** «Ігри»: одна сторінка на обидва статуси. Розширення `.site.tsx` бачить лише сайт, не демо (`pageExtensions`). */
export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'games');
}

export default function Page() {
  const { texts, units, crumb } = hubPage();
  return (
    <>
      <SiteJsonLd page="games" crumb={crumb} />
      <SiteFrame page="games">
        <GamesHub texts={texts} units={units} />
      </SiteFrame>
    </>
  );
}
