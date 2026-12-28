import NextLink from 'next/link';
import { GameArt } from '@/components/games/GameArt';
import p from '@/components/prefest/prefest.module.css';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { homeGames } from '@/lib/games/page';
import { GAME_IDS, gamePath } from '@/lib/games/types';
import { PREFEST } from '@/lib/site/status';
import g from './HomeGames.module.css';

/** «Чекаєш на наступну північ?» - ігри на головній (власник 28.12.2026). Малюється на сервері: коду й стилів ігор тут немає. */
export function HomeGames() {
  const { texts: t, units } = homeGames();
  return (
    <section className={cn(p.sec, p.wrap, g.box)} id="games" aria-labelledby="home-games-h">
      <div className={cn(p.secHead, g.head)}>
        <h2 className={p.h2} id="home-games-h">
          {PREFEST ? t.home.titleBefore : t.home.titleLive}
        </h2>
        <NextLink href="/games/" className={cn('t2f-focus', p.link, g.all)}>
          {t.home.all}
          <Icon name="chevron-right" size={16} />
        </NextLink>
      </div>
      <p className={p.intro}>{t.home.intro}</p>
      <ul className={g.cards}>
        {GAME_IDS.map((id) => (
          <li key={id}>
            <NextLink href={gamePath(id)} className={cn('t2f-focus', g.card)} data-home-game={id}>
              <GameArt game={id} units={units} small cls={g as never} />
              <span className={g.text}>
                <span className={g.name}>{t.names[id]}</span>
                <span className={g.about}>{t.about[id]}</span>
                <span className={g.play}>
                  {t.play}
                  <Icon name="chevron-right" size={16} />
                </span>
              </span>
            </NextLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
