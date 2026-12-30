/**
 * Смуга головної «Наступна північ: Лондон · Перейти» (рішення власника 2026-12-28 і 2026-12-30): людина сама обрала інше
 * місце, а ефір іде своїм. Саме нічого не перемикається.
 */
import type { Ms } from '@/lib/data/types';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';

/** За скільки до півночі ефіру про неї чує читач екрана. */
export const AIR_HINT_FROM_MS = 10 * 60_000;

/** Чи є до чого повертатись: північ ефіру попереду або він ще не передав слово далі. */
export function airAway(airMidnightMs: Ms, handoverAt: Ms | null, now: Ms): boolean {
  return now > 0 && (now < airMidnightMs || (handoverAt !== null && now < handoverAt));
}

/** Назви міст у множині: «Азорські острови зустрічають». */
const PLURAL = new Set(['cocos', 'maldives', 'canary', 'azores', 'marquesas']);
export const pluralPlace = (cityId: string): boolean => PLURAL.has(cityId) || (SITE_LOCALE === 'uk' && cityId === 'athens');
