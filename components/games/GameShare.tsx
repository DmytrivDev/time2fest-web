'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Button } from '@/components/primitives/Button';
import { Skeleton } from '@/components/primitives/Skeleton';
import { useHasOverlayManager, useOverlay } from '@/components/shell/OverlayManager';
import { SideDialog } from '@/components/shell/SideDialog';
import type { GameId } from '@/lib/games/types';
import { useGameT } from './GameTexts';

const Content = dynamic(() => import('./GameShareContent').then((m) => m.GameShareContent), { ssr: false, loading: () => <Skeleton variant="block" className="h-48 w-27 rounded-md" /> });

/** «Поділитися»: до гри - посилання на гру, після неї - ще й результат. */
export function GameShareButton({ game, query, result }: { game: GameId; /** Налаштування гри для посилання. */ query: string; result?: { points: number; max: number } }) {
  const t = useGameT('common');
  const name = useGameT('names')(game);
  const overlay = useOverlay();
  // На свято ігри стоять у каркасі без менеджера вікон (`FestiveSitePage`): вікно показуємо самі, як сторінка подарунка.
  const managed = useHasOverlayManager();
  const [shown, setShown] = useState(false);
  const title = t(result ? 'shareTitle' : 'shareGameTitle');
  const content = (
    <Content
      game={game}
      query={query}
      card={{
        title: name,
        ask: t(result ? 'cardAsk' : 'cardAskGame'),
        ...(result ? { score: { mine: t('cardMine'), points: String(result.points), max: t('levelScore', { points: result.points, max: result.max }) } } : {}),
      }}
      shareText={result ? t('shareText', { game: name, ...result }) : t('shareGameText', { game: name })}
      previewAlt={t('shareAlt', { game: name })}
    />
  );
  const open = () => (managed ? overlay.open({ id: 'O-GAME-SHARE', kind: 'form', title, content }) : setShown(true));
  return (
    <>
      <Button variant={result ? 'secondary' : 'ghost'} size="lg" iconLeft="share" onClick={open} data-action="game-share">
        {t('share')}
      </Button>
      {managed ? null : (
        <SideDialog open={shown} onOpenChange={setShown} title={title}>
          <div className="p-2">{content}</div>
        </SideDialog>
      )}
    </>
  );
}
