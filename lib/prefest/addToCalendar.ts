/**
 * «Додати в календар» (передстарт 1.8): одна дія для всіх кнопок головної й мапи.
 * - Android, Windows — Google Календар з готовою подією в новій вкладці.
 * - iPhone, iPad — справжня адреса `.ics` (`text/calendar`, маршрут Worker'а): Safari показує аркуш «Додати в
 *   календар». Там, де маршруту немає (локально, демо), — файл з `blob:`.
 * - Mac — файл `.ics` (як було): Safari й Chrome кладуть його в «Завантаження», «Календар» відкриває одним кліком.
 * - Інше — меню (Google, Outlook.com, Apple / `.ics`) біля кнопки: `CalendarMenuHost`.
 */
import { calendarAction, currentCalendarPlatform } from './calendarPlatform';
import { trackEvent } from '@/lib/analytics/track';
import { buildIcs, googleCalendarUrl, hasIcsRoute, icsUrl, outlookCalendarUrl, type CalendarEvent } from './ics';

export interface CalendarMenuRequest {
  event: CalendarEvent;
  fileName: string;
  /** Кнопка, біля якої відкрити меню (і куди повернути фокус). */
  anchor: HTMLElement | null;
}

let menu: CalendarMenuRequest | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Меню «куди додати» (для `useSyncExternalStore`). */
export const calendarMenuStore = {
  get: (): CalendarMenuRequest | null => menu,
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  close(): void {
    if (!menu) return;
    menu = null;
    emit();
  },
};

function openUrl(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Файл події для «Календаря» Apple: на iPhone / iPad — адреса `.ics`, деінде — файл. */
export function addToAppleCalendar(event: CalendarEvent, fileName: string): void {
  if (typeof window === 'undefined') return;
  if (currentCalendarPlatform() === 'ios' && hasIcsRoute(window.location.hostname)) {
    window.location.assign(icsUrl(event, window.location.origin));
    return;
  }
  downloadIcs(event, fileName);
}

export function addToGoogleCalendar(event: CalendarEvent): void {
  if (typeof window !== 'undefined') openUrl(googleCalendarUrl(event));
}

export function addToOutlookCalendar(event: CalendarEvent): void {
  if (typeof window !== 'undefined') openUrl(outlookCalendarUrl(event));
}

/** Що передати в GA4 `add_to_calendar`: країна (ISO), пояс (`zoneId`), місто й місце кнопки (без особистих даних). */
export interface CalendarTrack {
  country?: string;
  zone?: string;
  city?: string;
  location: string;
}

/** Кнопка «Додати в календар»: дія за платформою (див. вище). */
export function addToCalendar(event: CalendarEvent, fileName: string, anchor: HTMLElement | null = null, track?: CalendarTrack): void {
  if (typeof window === 'undefined') return;
  const action = calendarAction(currentCalendarPlatform());
  if (track) trackEvent('add_to_calendar', { ...track, method: action });
  if (action === 'google') addToGoogleCalendar(event);
  else if (action === 'apple') addToAppleCalendar(event, fileName);
  else {
    menu = { event, fileName, anchor };
    emit();
  }
}

/**
 * Завантажити подію файлом (браузер сам запропонує календар). Тут, а не в `ics.ts`: той модуль бере й Worker
 * передстартового сайту, де немає DOM.
 */
export function downloadIcs(event: CalendarEvent, fileName = 'time2fest.ics'): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([buildIcs(event)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * «Додати в календар» країни в поясі (вікно країни на мапі): північ поясу, назва й опис — мовою сторінки (`prefest.map`:
 * `calendarTitle`, `calendarText`). Одна дія для мапи «до свята» (`PrefestMap`) і мапи повного сайту (`CountryPanel`).
 */
export function addCountryToCalendar(
  zone: { id: string; midnightMs: number },
  country: { iso: string; name: string },
  text: { title: string; description: string },
  anchor: HTMLElement | null,
): void {
  addToCalendar(
    {
      uid: `time2fest-${zone.id}-${country.iso.toLowerCase()}`,
      title: text.title,
      description: text.description,
      startMs: zone.midnightMs,
    },
    `time2fest-${country.iso.toLowerCase()}.ics`,
    anchor,
    { country: country.iso, zone: zone.id, location: 'map' },
  );
}
