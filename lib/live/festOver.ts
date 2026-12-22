/**
 * «Свято завершено» (рішення власника 2026-12-22): після останньої півночі сезону рядки «свято триває» (паспорт) змінюються
 * на «свято завершено». Час — лише з годинника сайту (`useNow`), не `Date.now()`.
 */
import { getData } from '@/lib/data/load';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import type { MidnightLike, Ms } from '@time2fest/rules/time';

/** Остання північ сезону (мс); поясів немає — `null`. */
export function lastMidnightMs(zones: readonly MidnightLike[]): Ms | null {
  let last: Ms | null = null;
  for (const z of zones) if (last === null || z.midnightMs > last) last = z.midnightMs;
  return last;
}

/** Остання північ уже настала. Невідомий час (`0`) чи немає поясів — ні. */
export function isFestOver(now: Ms, zones: readonly MidnightLike[]): boolean {
  const last = lastMidnightMs(zones);
  return now > 0 && last !== null && now >= last;
}

/** `isFestOver` за годинником сайту; до готовності часу (сервер, гідратація) — `false`. */
export function useFestOver(): boolean {
  const ready = useTimeReady();
  const now = useNow({ granularity: 'minute' });
  return ready && isFestOver(now, getData().zones);
}
