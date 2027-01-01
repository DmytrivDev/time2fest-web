'use client';

/**
 * «Весь світ у 2027» (власник 2027-01-01): після останньої півночі на місці плеєра — один обрій із пам'ятками всіх боків
 * світу (`world-2027.webp`, складено з намальованих сцен наборів), великий рік і подяка. Головна й режим вечірки.
 * Салют — один раз по відкритті, без звуку; зі «зменшеним рухом» його немає.
 */
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { cn } from '@/components/primitives/cn';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { Fireworks } from './Fireworks';
import fx from './scene.module.css';

const ART = { src: '/scenes/world-2027.webp', srcSet: '/scenes/world-2027-small.webp 960w, /scenes/world-2027.webp 1920w' };

export function WorldScene({ year, sizes = '100vw', className }: { year: number; sizes?: string; className?: string }) {
  const t = useTranslations('player.scene');
  const reduced = useReducedMotion();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} data-scene="world" className={cn('@container relative size-full min-h-player-min-height overflow-hidden bg-surface-raised', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний растр сцени (статичний експорт, без next/image) */}
      <img src={ART.src} srcSet={ART.srcSet} sizes={sizes} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover" style={{ objectPosition: 'center bottom' }} />
      {reduced ? null : <Fireworks silent className="pointer-events-none absolute inset-0 size-full" />}
      <div className="absolute inset-x-0 top-0 flex flex-col items-center justify-center gap-1 px-4 text-center @lg:gap-2" style={{ height: '64%' }}>
        <span className="text-label-sm uppercase tracking-wide text-text-secondary">{t('yearLabel')}</span>
        <span className={cn('font-extrabold leading-none tabular-nums text-highlight', fx.glow)} style={{ fontSize: 'max(3rem, 14cqw)' }} data-scene-year={year}>
          {year}
        </span>
        <h2 id={titleId} className="text-headline-sm text-text @lg:text-headline-lg">
          {t('worldTitle', { year })}
        </h2>
        <p className="text-caption text-text @lg:text-body">{t('worldThanks')}</p>
      </div>
    </section>
  );
}
