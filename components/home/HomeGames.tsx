import NextLink from 'next/link';
import p from '@/components/prefest/prefest.module.css';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { homeGames } from '@/lib/games/page';
import { PREFEST } from '@/lib/site/status';
import { GamesDemo } from './GamesDemo';
import g from './GamesDemo.module.css';
import { GAME_ART } from './gamesDemoArt';

/** «Чекаєш на наступний Новий рік?» - чотири ігри на головній короткими демо (власник 28.12.2026). Повні ігри - на `/games/**`. */
export function HomeGames() {
  const { home, ...demo } = homeGames();
  return (
    <section className={cn(p.sec, p.wrap)} id="games" aria-labelledby="home-games-h">
      <div className={g.head}>
        <span className={g.pad} aria-hidden="true">
          {GAME_ART.pad}
        </span>
        <h2 className={p.h2} id="home-games-h">
          {PREFEST ? home.titleBefore : home.titleLive}
        </h2>
        <p className={g.intro}>{home.intro}</p>
        <NextLink href="/games/" className={cn('t2f-focus', p.link, g.all)}>
          {home.all}
          <Icon name="chevron-right" size={16} />
        </NextLink>
      </div>
      <GamesDemo {...demo} />
    </section>
  );
}
