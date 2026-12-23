/**
 * Час для головної «до свята» — за часовим поясом відвідувача (браузер): «12:00», «31 грудня», «UTC+5:45».
 * Обгортки над `lib/i18n/time`, щоб блоки сторінки писали час однаково.
 */
import type { Ms } from '@/lib/data/types';
import { defaultTimeLocale, formatClock, formatViewerDate, utcLabel, viewerTimeZone, zoneOffsetMinutes } from '@/lib/i18n/time';
import { localeTag } from '@/lib/i18n/localeTag';

export { utcLabel };

/** «12:00» за часом відвідувача. */
export function clock(ms: Ms, timeZone?: string): string {
  return formatClock(ms, { locale: defaultTimeLocale(), ...(timeZone ? { timeZone } : {}) });
}

/** «31 грудня» за часом відвідувача. */
export function dayMonth(ms: Ms, timeZone?: string): string {
  // Пояс глядача ще невідомий (сайт свята, гідратація) — порожнє місце тієї ж ширини, не дата за UTC.
  return formatViewerDate(ms, { locale: localeTag(defaultTimeLocale()), ...(timeZone ? { timeZone } : {}) });
}

/** Зсув пояса відвідувача (хв) у мить `ms` — щоб знайти «свій» пояс у ніч свята (обраний у кабінеті — над браузерним). */
export function viewerOffsetMinutes(ms: Ms): number {
  return zoneOffsetMinutes(ms, viewerTimeZone());
}

/** Назва пояса браузера для підпису: «Europe/Kyiv» → «Europe/Kyiv» без підкреслень. */
export function viewerZoneName(): string {
  try {
    return viewerTimeZone().replace(/_/g, ' ');
  } catch {
    return '';
  }
}
