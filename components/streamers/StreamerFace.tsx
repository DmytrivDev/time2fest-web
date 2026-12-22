'use client';

/**
 * Картинка стрімера на місці прапора (SPEC-27) і галочка біля ніка. Немає картинки чи вона не відкрилась - прапор того ж
 * розміру: місце те саме, рядок не стрибає.
 */
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import s from './streamers.module.css';

export type FaceSize = 'xs' | 'row' | 'xl';
const DIAMETER: Record<FaceSize, number> = { xs: 16, row: 36, xl: 40 };

export function StreamerFace({ avatar, flagCode: code, size = 'xs', name }: { avatar?: string | null; flagCode: string; size?: FaceSize; name?: string }) {
  // Прапора людина не вказала (порожній код) - прапор ООН, як у гостя без країни.
  const flagCode = code || 'un';
  // Запам’ятовуємо саму адресу, що не відкрилась: нова картинка тієї ж людини спробує ще раз.
  const [broken, setBroken] = useState<string | null>(null);
  // Картинка дійшла - прапор під нею гасне, щоб його край не виглядав з-під кола.
  const [shown, setShown] = useState<string | null>(null);
  if (!avatar || avatar === broken) return <Flag code={flagCode} diameter={DIAMETER[size]} name={name} decorative={!name} />;
  return (
    <span className={s.face} style={{ width: DIAMETER[size], height: DIAMETER[size] }} data-size={size} data-streamer-face="">
      {/* Прапор під картинкою, доки вона завантажується. */}
      <Flag code={flagCode} diameter={DIAMETER[size]} name={name} decorative={!name} className={avatar === shown ? 'opacity-0' : undefined} />
      {/* eslint-disable-next-line @next/next/no-img-element -- картинка зі своєї адреси, експорт без оптимізації */}
      <img src={avatar} alt="" draggable={false} decoding="async" className={s.photo} onLoad={() => setShown(avatar)} onError={() => setBroken(avatar)} />
    </span>
  );
}

export function StreamerTick({ size = 'sm', className }: { size?: 'sm' | 'lg'; className?: string }) {
  const t = useTranslations('streamer.chat');
  return (
    <span role="img" aria-label={t('tick')} title={t('tick')} className={cn(s.mark, className)} data-size={size} data-streamer-tick="">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12 1.5l2.7 2 3.3-.3 1.3 3.1 2.9 1.7-.7 3.3.7 3.3-2.9 1.7-1.3 3.1-3.3-.3-2.7 2-2.7-2-3.3.3-1.3-3.1-2.9-1.7.7-3.3-.7-3.3 2.9-1.7L6 3.2l3.3.3z"
        />
        <path d="M7.8 11.6l2.9 2.9 5.5-5.6" stroke="var(--color-background)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
