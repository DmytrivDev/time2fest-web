/**
 * «Додати в календар» на головній «до свята»: файл події `.ics` (RFC 5545) і адреси календарів Google та Outlook.com з
 * готовою подією (передстарт 1.8). Час — у UTC (`…Z`), тож календар сам покаже його за часом відвідувача.
 * Без залежностей від браузера на рівні модуля: `buildIcs` бере й Worker передстартового сайту.
 */
import type { Ms } from '@/lib/data/types';

export interface CalendarEvent {
  /** Стабільний ідентифікатор (той самий файл — та сама подія в календарі). */
  uid: string;
  title: string;
  description?: string;
  startMs: Ms;
  /** Тривалість, хв (за замовчуванням 30). */
  minutes?: number;
  url?: string;
}

const SITE_URL = 'https://time2fest.com/';

/** UTC у базовому форматі ISO 8601 / RFC 5545: `20261231T100000Z`. */
export function stamp(ms: Ms): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** UTC у розширеному форматі без мілісекунд: `2026-12-31T10:00:00Z` (Outlook.com). */
function isoSeconds(ms: Ms): string {
  return new Date(ms).toISOString().replace(/\.\d{3}/, '');
}

function endOf(event: CalendarEvent): Ms {
  return event.startMs + (event.minutes ?? 30) * 60_000;
}

/** Google Календар: сторінка нової події з усім заповненим (час — UTC). */
export function googleCalendarUrl(event: CalendarEvent): string {
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${stamp(event.startMs)}/${stamp(endOf(event))}`,
    details: event.description ?? '',
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** Outlook.com: сторінка нової події з усім заповненим (час — UTC). */
export function outlookCalendarUrl(event: CalendarEvent): string {
  const q = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: event.title,
    startdt: isoSeconds(event.startMs),
    enddt: isoSeconds(endOf(event)),
    body: event.description ?? '',
  });
  return `https://outlook.live.com/calendar/0/action/compose?${q.toString()}`;
}

/** Шлях файлу події на передстартовому сайті (Worker `t2f-prelaunch`, `workers/prelaunch/src/calendar.ts`). */
export const ICS_ROUTE = '/calendar/';

/**
 * Справжня адреса `.ics` (`Content-Type: text/calendar`) — для iPhone: Safari відкриває її аркушем «Додати в
 * календар», а файл з `blob:` лише зберігає в «Файли». Подію складає Worker з цих параметрів (`buildIcs`).
 */
export function icsUrl(event: CalendarEvent, origin: string): string {
  const q = new URLSearchParams({ t: event.title, s: String(event.startMs) });
  if (event.description) q.set('d', event.description);
  if (event.minutes) q.set('m', String(event.minutes));
  return `${origin.replace(/\/$/, '')}${ICS_ROUTE}${icsSlug(event.uid)}.ics?${q.toString()}`;
}

/** Ім'я файлу в адресі: лише `a-z0-9-` (пояс `utc+0530` → `utcp0530`, щоб не збігся з `utc-…`), до 80 знаків. */
export function icsSlug(uid: string): string {
  return uid.toLowerCase().replace(/\+/g, 'p').replace(/[^a-z0-9-]+/g, '-').slice(0, 80) || 'time2fest';
}

/** Хости, де є маршрут `/calendar/*.ics` (Worker передстартового сайту); деінде — файл з `blob:`. */
export function hasIcsRoute(hostname: string): boolean {
  return hostname === 'time2fest.com' || hostname.endsWith('.time2fest.com') || hostname.endsWith('.workers.dev');
}

/** Екранування тексту за RFC 5545 (3.3.11). */
function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function buildIcs(event: CalendarEvent, nowMs: Ms = Date.now()): string {
  const end = endOf(event);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Time2Fest//Prefest//UK',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.uid}@time2fest.com`,
    `DTSTAMP:${stamp(nowMs)}`,
    `DTSTART:${stamp(event.startMs)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
    `URL:${event.url ?? SITE_URL}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(event.title)}`,
    'TRIGGER:-PT10M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/** Завантажити подію файлом (браузер сам запропонує календар). */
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
