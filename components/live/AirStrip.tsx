'use client';

/**
 * Смуга під плеєром головної (варіант В, рішення власника 2026-12-30): людина сама обрала іншу трансляцію чи сцену -
 * «Наступна північ: Кіритіматі 1:00:02:36 · Перейти» повертає до ефіру. Від півночі ефіру до передачі - «Лондон зустрічає
 * Новий рік». Замінила плашку 2026-12-28, що з'являлась лише за 10 хв.
 */
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import type { Ms } from '@/lib/data/types';
import { formatCountdown } from '@/lib/i18n/time';
import { useNow } from '@/lib/time/TimeProvider';
// Стилі колишньої плашки: демо звіряється з master правило в правило (`demo-unchanged`), тож файл лишається в збірці.
import './airHint.module.css';
import s from './airStrip.module.css';

/** `many` - назва місця в множині. */
export interface AirHint {
  place: string;
  many: boolean;
  flagCode?: string | undefined;
  midnightMs: Ms;
  onSwitch(): void;
}

export function AirStrip({ hint }: { hint: AirHint }) {
  const t = useTranslations('player');
  const common = useTranslations('common');
  const left = hint.midnightMs - useNow();
  return (
    <div data-air-hint="" className={s.strip}>
      {hint.flagCode ? <Flag code={hint.flagCode} size="md" decorative /> : null}
      <p className={s.text}>
        {left > 0 ? (
          <>
            <span className={s.label}>{t('nextMidnight')}</span>
            <span className={s.row}>
              <b className={s.place}>{hint.place}</b>
              <span role="timer" aria-live="off" className={s.timer}>
                {formatCountdown(left)}
              </span>
            </span>
          </>
        ) : (
          <b className={s.place}>{t('airMeets', { place: hint.place, many: hint.many ? 'yes' : 'no' })}</b>
        )}
      </p>
      <button type="button" onClick={hint.onSwitch} className={cn('t2f-focus t2f-press', s.go)}>
        {common('goTo')}
      </button>
    </div>
  );
}
