import type { Metadata } from 'next';
import { GameArt } from '@/components/games/GameArt';
import { GameTexts } from '@/components/games/GameTexts';
import { WeatherGame } from '@/components/games/WeatherGame';
import { MoreGames } from '@/components/games/MoreGames';
import { SiteFrame } from '@/components/site/SiteFrame';
import { gamePage } from '@/lib/games/page';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'gamesWeather');
}

export default function Page() {
  const { texts, units, packed, crumb } = gamePage('weather');
  return (
    <>
      <SiteJsonLd page="gamesWeather" crumb={crumb} />
      <SiteFrame page="gamesWeather">
        <GameTexts messages={texts}>
          <WeatherGame packed={packed} art={<GameArt game="weather" units={units} eager />} more={<MoreGames game="weather" names={texts.names} explore={texts.common.explore} units={units} />} />
        </GameTexts>
      </SiteFrame>
    </>
  );
}
