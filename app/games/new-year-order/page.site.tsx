import type { Metadata } from 'next';
import { GameArt } from '@/components/games/GameArt';
import { GameTexts } from '@/components/games/GameTexts';
import { OrderGame } from '@/components/games/OrderGame';
import { MoreGames } from '@/components/games/MoreGames';
import { SiteFrame } from '@/components/site/SiteFrame';
import { gamePage } from '@/lib/games/page';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'gamesOrder');
}

export default function Page() {
  const { texts, units, packed, crumb } = gamePage('order');
  return (
    <>
      <SiteJsonLd page="gamesOrder" crumb={crumb} />
      <SiteFrame page="gamesOrder">
        <GameTexts messages={texts}>
          <OrderGame packed={packed} art={<GameArt game="order" units={units} eager />} more={<MoreGames game="order" names={texts.names} explore={texts.common.explore} units={units} />} />
        </GameTexts>
      </SiteFrame>
    </>
  );
}
