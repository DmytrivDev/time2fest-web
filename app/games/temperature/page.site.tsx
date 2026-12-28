import type { Metadata } from 'next';
import { GameArt } from '@/components/games/GameArt';
import { GameTexts } from '@/components/games/GameTexts';
import { TemperatureGame } from '@/components/games/TemperatureGame';
import { MoreGames } from '@/components/games/MoreGames';
import { SiteFrame } from '@/components/site/SiteFrame';
import { gamePage } from '@/lib/games/page';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'gamesTemperature');
}

export default function Page() {
  const { texts, units, packed, crumb } = gamePage('temperature');
  return (
    <>
      <SiteJsonLd page="gamesTemperature" crumb={crumb} />
      <SiteFrame page="gamesTemperature">
        <GameTexts messages={texts}>
          <TemperatureGame packed={packed} art={<GameArt game="temperature" units={units} eager />} more={<MoreGames game="temperature" names={texts.names} explore={texts.common.explore} units={units} />} />
        </GameTexts>
      </SiteFrame>
    </>
  );
}
