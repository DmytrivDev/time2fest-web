'use client';

/**
 * Підпис «У графіку · нагадаємо за 15 хв». Нагадування йде один раз, за 15 хв до півночі: якщо лишилося менше, обіцяти його
 * вже не можна - «У графіку · вже скоро, лишайся» (рішення власника 2026-12-28).
 */
import { isInReminderWindow } from '@time2fest/rules/time';
import { useTranslations } from 'next-intl';
import { useNow } from '@/lib/time/TimeProvider';

export function useScheduledLabel(midnightMs: number): string {
  const t = useTranslations('liveMap.country');
  const now = useNow({ granularity: 'minute' });
  return t(isInReminderWindow(now, midnightMs) ? 'scheduleOnSoon' : 'scheduleOn');
}
