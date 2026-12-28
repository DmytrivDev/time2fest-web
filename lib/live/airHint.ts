/**
 * Підказка головної «Лондон зустрічає Новий рік · Перемкнути» (рішення власника 2026-12-28): людина сама обрала місце, чиє
 * свято ще попереду, а ефір тим часом зустрічає Новий рік деінде. Саме нічого не перемикається.
 */
import type { Ms } from '@/lib/data/types';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';

/** За скільки до півночі ефіру з'являється підказка; зникає з передачею ефіру. */
export const AIR_HINT_FROM_MS = 10 * 60_000;

export function airMeets(airMidnightMs: Ms, watchedMidnightMs: Ms, handoverAt: Ms, now: Ms): boolean {
  return now > 0 && watchedMidnightMs !== airMidnightMs && airMidnightMs - now <= AIR_HINT_FROM_MS && now < handoverAt;
}

/** Назви міст у множині: «Азорські острови зустрічають». */
const PLURAL = new Set(['cocos', 'maldives', 'canary', 'azores', 'marquesas']);
export const pluralPlace = (cityId: string): boolean => PLURAL.has(cityId) || (SITE_LOCALE === 'uk' && cityId === 'athens');
