'use client';

/**
 * Листівка штампа події — єдина для всіх місць, де є штамп: паспорт, велика листівка, плашка «Новий штамп у паспорті» (головна,
 * країна, кімната), ТВ, рейтинг (правки власника 2026-12-27, пункти 8-9). Повний сайт — поточна сцена сторінки цієї події (країна з
 * кількома поясами — саме цього поясу чи міста) і печатка набору з піктограмою; печатка — в лівому верхньому куті, як на
 * затвердженій листівці набору (36 % ширини, відступ 3,5 %, поворот -12°): там тиха зона, пам'ятка праворуч. Демо й подія без
 * набору — намальована листівка `StampArt`, як було.
 */
import dynamic from 'next/dynamic';
import type { CSSProperties } from 'react';
import { eventKitScene, kitArt } from '@/components/player/KitArt';
import { cn } from '@/components/primitives/cn';
import { getData } from '@/lib/data/load';
import { kitUnitOfEvent } from '@/lib/scene/kitScene';
import { StampArt, type StampArtProps } from './StampArt';

// Умова — прямо зі змінних збірки, як у `KitArt`: демо й передстартова збірка шматка печатки не беруть.
const KitStampLazy =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1'
    ? dynamic(() => import('./KitStamp').then((m) => m.KitStamp), { ssr: false, loading: () => null })
    : null;

const ART: CSSProperties = { position: 'relative', aspectRatio: '3 / 2', overflow: 'hidden' };
const SEAL: CSSProperties = { position: 'absolute', left: '3.5%', top: '3.5%', width: '36%', aspectRatio: '1', transform: 'rotate(-12deg)' };

export interface EventStampProps extends Omit<StampArtProps, 'thumbnail'> {
  eventId: string | undefined;
  /** `sizes` картинки сцени. */
  sizes?: string;
}

/** Чи має штамп події сцену й печатку набору (іскри «удару» — ліворуч, де печатка). */
export const hasKitStamp = (eventId: string | undefined): boolean => !!KitStampLazy && !!eventKitScene(eventId);

export function EventStamp({ eventId, sizes = '(max-width: 767px) 100vw, 480px', ...art }: EventStampProps) {
  const scene = eventKitScene(eventId);
  const unit = scene && eventId ? kitUnitOfEvent(getData(), eventId) : undefined;
  if (!KitStampLazy || !scene || !unit) return <StampArt {...art} />;
  return (
    <div className={cn('relative rounded-md bg-text p-1.5', art.className)} data-stamp-art="" data-stamping={art.stamping ? 'true' : 'false'}>
      <div role="img" aria-label={art.stampText} className="rounded-sm" style={ART}>
        {kitArt(scene, sizes)}
        <span style={SEAL}>
          <KitStampLazy unit={unit} />
        </span>
      </div>
    </div>
  );
}
