'use client';

/** Вміст вікна «Поділитися» грою чи результатом - окремим шматком, коли вікно відкрили. Тексти готові: вікно стоїть поза текстами гри. */
import { ShareContent } from '@/components/stamp/Share';
import { gameArtSrc, gameCardSvg, type GameCardText } from '@/lib/games/shareCard';
import { gamePath, type GameId } from '@/lib/games/types';
import { withBasePath } from '@/lib/i18n/basePath';
import { useCardAssets } from '@/lib/share/useCardAssets';

export function GameShareContent({ game, query, card, shareText, previewAlt }: { game: GameId; query: string; card: GameCardText; shareText: string; previewAlt: string }) {
  const src = gameArtSrc(game);
  const { ready, at, assets } = useCardAssets([src]);
  const art = at(src);
  return (
    <ShareContent
      url={`${window.location.origin}${withBasePath(gamePath(game))}?${query}`}
      svgFor={(ratio) => gameCardSvg(ratio, card, art, assets(ratio))}
      ready={ready}
      previewAlt={previewAlt}
      shareText={shareText}
      fileStem={`time2fest-${card.score ? 'result' : 'game'}-${game}`}
      track={{ contentType: card.score ? 'game_result' : 'game', itemId: game }}
    />
  );
}
