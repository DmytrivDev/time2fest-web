import type { Metadata } from 'next';
import { GameArt } from '@/components/games/GameArt';
import { GameTexts } from '@/components/games/GameTexts';
import { SceneGame } from '@/components/games/SceneGame';
import { MoreGames } from '@/components/games/MoreGames';
import { SiteFrame } from '@/components/site/SiteFrame';
import { gamePage } from '@/lib/games/page';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'gamesScene');
}

export default function Page() {
  const { texts, units, packed, crumb } = gamePage('scene');
  return (
    <>
      <SiteJsonLd page="gamesScene" crumb={crumb} />
      <SiteFrame page="gamesScene">
        <GameTexts messages={texts}>
          <SceneGame packed={packed} art={<GameArt game="scene" units={units} eager />} more={<MoreGames game="scene" names={texts.names} explore={texts.common.explore} units={units} />} />
        </GameTexts>
      </SiteFrame>
    </>
  );
}
