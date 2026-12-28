import NextLink from 'next/link';
import { GAME_IDS, gamePath, type GameId, type GameUnit } from '@/lib/games/types';
import { GameArt } from './GameArt';
import { styles as s } from './styles.gen';

/** Після результату: решта ігор і країни - картками, 4 в ряд (телефон - 2 × 2; рішення власника 28.12.2026). */
export function MoreGames({ game, names, explore, units }: { game: GameId; names: Record<GameId, string>; explore: string; units: readonly GameUnit[] }) {
  const cards = [...GAME_IDS.filter((id) => id !== game).map((id) => ({ id, href: gamePath(id), name: names[id] })), { id: 'countries' as const, href: '/countries/', name: explore }];
  return (
    <ul className={s.more} data-testid="games-more">
      {cards.map((c) => (
        <li key={c.id}>
          <NextLink href={c.href} className={`t2f-focus ${s.moreCard}`}>
            <GameArt game={c.id} units={units} small />
            <span className={s.moreName}>{c.name}</span>
          </NextLink>
        </li>
      ))}
    </ul>
  );
}
