'use client';

/**
 * PlayerSlot — порожнє місце потрібних розмірів (16:9, не менше 200×200 px) у потоці сторінки.
 * Плеєр не рендериться тут: `PlayerHost` з макета сідає над слотом (ІНВ 4.1).
 * `fallback` (сцена відліку, картка Facebook, скелетон) стоїть **на місці** плеєра, коли хост схований —
 * ніколи не поверх відео.
 * Відео Facebook (після згоди) — власний iframe прямо в слоті: пішло джерело чи сторінка — зник і він.
 */
import { useCallback, type ReactNode } from 'react';
import { useOptionalPlayer, useOptionalPlayerInternals } from '@/lib/player/PlayerProvider';
import type { PlayerSlotId } from '@/lib/player/types';
import { FacebookPlayer } from './FacebookPlayer';

export interface PlayerSlotProps {
  id?: PlayerSlotId;
  /** Вміст на місці плеєра, поки хост не показує відео. */
  fallback?: ReactNode;
  /**
   * Під хостом, коли він показує відео (святковий стан): сцена набору країни — видна, поки відео вантажиться чи хост
   * порожній, замість чорного прямокутника. Не поверх відео: хост стоїть вище (z-index).
   */
  under?: ReactNode;
  className?: string;
}

export function PlayerSlot({ id = 'main', fallback, under, className }: PlayerSlotProps) {
  const internals = useOptionalPlayerInternals();
  const registerSlot = internals?.registerSlot;
  const player = useOptionalPlayer();
  const videoId = player?.videoId ?? null;
  const facebookUrl = id === 'main' ? (player?.facebookUrl ?? null) : null;
  const ref = useCallback((el: HTMLDivElement) => registerSlot?.(id, el), [id, registerSlot]);
  const showsVideo = id === 'main' && videoId !== null;

  return (
    <div
      ref={ref}
      data-player-slot={id}
      data-player-state={showsVideo || facebookUrl ? 'video' : 'fallback'}
      className={[
        'relative aspect-video w-full min-h-player-min-height min-w-player-min-height overflow-hidden bg-surface',
        className ?? '',
      ].join(' ')}
    >
      {facebookUrl ? <FacebookPlayer url={facebookUrl} /> : showsVideo ? (under ?? null) : fallback}
    </div>
  );
}
