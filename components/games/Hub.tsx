import NextLink from 'next/link';
import { Icon } from '@/components/primitives/Icon';
import { GAME_IDS, gamePath, type GameUnit } from '@/lib/games/types';
import { GameArt } from './GameArt';
import s from './hub.module.css';

export interface HubTexts {
  hub: { title: string; intro: string; note: string; play: string };
  names: Record<string, string>;
  about: Record<string, string>;
}

/** «Ігри»: чотири картки. Сторінка без власного скрипта. */
export function GamesHub({ texts, units }: { texts: HubTexts; units: readonly GameUnit[] }) {
  return (
    <div className={s.hub}>
      <h1 className={s.title}>{texts.hub.title}</h1>
      <p className={s.intro}>{texts.hub.intro}</p>
      <ul className={s.cards}>
        {GAME_IDS.map((id, i) => (
          <li key={id}>
            <NextLink href={gamePath(id)} className={`t2f-focus ${s.card}`} data-game-card={id}>
              <GameArt game={id} units={units} eager={i < 2} />
              <span className={s.text}>
                <span className={s.name}>{texts.names[id]}</span>
                <span className={s.about}>{texts.about[id]}</span>
                <span className={s.play}>
                  {texts.hub.play}
                  <Icon name="chevron-right" size={18} />
                </span>
              </span>
            </NextLink>
          </li>
        ))}
      </ul>
      <p className={s.note}>{texts.hub.note}</p>
    </div>
  );
}
