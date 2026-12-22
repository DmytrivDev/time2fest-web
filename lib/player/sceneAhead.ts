/**
 * Святковий стан (SPEC-22b): time2fest.com — еталон вигляду. Поки до півночі місця (подія плеєра) доба й більше, на місці
 * відео — сцена відліку набору країни, як на time2fest.com, навіть коли в ланцюжку є вебкамера чи інша жива трансляція
 * (дефект 2026-12-22: Бразилія, Австралія — чорний прямокутник «Наживо» за 9 днів до свята). Демо й передстарт — як було.
 */
import { getData } from '@/lib/data/load';
import type { Ms } from '@/lib/data/types';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';

/** Від скількох мс до початку (трансляції чи півночі місця) показуємо сцену відліку замість відео й екрана очікування. */
export const WAITING_SCREEN_MS = 24 * 3_600_000;

/** До `at` (початок трансляції чи північ) доба й більше; `now` ≤ 0 — час ще невідомий (гідратація): ні. */
export function farAhead(at: Ms | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): boolean {
  return full && typeof at === 'number' && Number.isFinite(at) && now > 0 && at - now >= WAITING_SCREEN_MS;
}

/** Північ події (місця) ще за добу й більше — плеєр не вантажить відео, на його місці сцена відліку. */
export function sceneAheadOfEvent(eventId: string | null | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): boolean {
  if (!full || !eventId) return false;
  return farAhead(getData().eventsById.get(eventId)?.midnightMs, now, full);
}
