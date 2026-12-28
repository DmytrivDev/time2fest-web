import NextLink from 'next/link';
import { Icon } from '@/components/primitives/Icon';
import { GAME_IDS, gamePath, type GameUnit } from '@/lib/games/types';
import { GameArt } from './GameArt';
import { GamesStyle } from './GamesStyle';
import { styles as s } from './styles.gen';

export interface HubTexts {
  hub: { title: string; intro: string; note: string; play: string };
  names: Record<string, string>;
  about: Record<string, string>;
}

/** «Ігри»: чотири картки. Сторінка без власного скрипта. */
export function GamesHub({ texts, units }: { texts: HubTexts; units: readonly GameUnit[] }) {
  return (
    <div className={s.hubHub}>
      <GamesStyle />
      <h1 className={s.hubTitle}>{texts.hub.title}</h1>
      <p className={s.hubIntro}>{texts.hub.intro}</p>
      <ul className={s.hubCards}>
        {GAME_IDS.map((id, i) => (
          <li key={id}>
            <NextLink href={gamePath(id)} className={`t2f-focus ${s.hubCard}`} data-game-card={id}>
              <GameArt game={id} units={units} eager={i < 2} />
              <span className={s.hubText}>
                <span className={s.hubName}>{texts.names[id]}</span>
                <span className={s.hubAbout}>{texts.about[id]}</span>
                <span className={s.hubPlay}>
                  {texts.hub.play}
                  <Icon name="chevron-right" size={18} />
                </span>
              </span>
            </NextLink>
          </li>
        ))}
      </ul>
      <p className={s.hubNote}>{texts.hub.note}</p>
    </div>
  );
}
