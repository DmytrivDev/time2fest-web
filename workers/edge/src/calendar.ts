// «Додати в календар» на iPhone (передстарт 1.8): `/calendar/<uid>.ics?t=…&s=…&d=…&m=…` → подія `.ics` з
// `Content-Type: text/calendar`. Safari на iOS показує таку адресу аркушем «Додати в календар»; файл з `blob:` він лише
// зберігає в «Файли». Подію складає той самий `buildIcs`, що й сайт (`lib/prefest/ics.ts`).
// Адреса — відкрита, тож вхід вузький: короткий текст без посилань (крім time2fest.com), час — у межах року від
// сьогодні; інакше 400. Сторінка не індексується.
import { buildIcs, type CalendarEvent } from '../../../lib/prefest/ics';

const DAY = 86_400_000;
const MAX_TITLE = 120;
const MAX_TEXT = 400;
/** Будь-яке ім'я домену в тексті; дозволено лише time2fest.com. */
const DOMAIN = /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

function safeText(s: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(s) || /:\/\/|www\./i.test(s)) return false;
  for (const m of s.matchAll(DOMAIN)) if (m[0].toLowerCase() !== 'time2fest.com') return false;
  return true;
}

/** Поля події з адреси або `null` (неприйнятна адреса). */
export function calendarEventFromUrl(url: URL, now: number): CalendarEvent | null {
  const m = url.pathname.match(/^\/calendar\/([a-z0-9-]{1,80})\.ics$/);
  if (!m) return null;
  const title = url.searchParams.get('t') ?? '';
  const description = url.searchParams.get('d') ?? '';
  const startRaw = url.searchParams.get('s') ?? '';
  const minutesRaw = url.searchParams.get('m');
  if (!title || title.length > MAX_TITLE || description.length > MAX_TEXT) return null;
  if (!safeText(title) || !safeText(description)) return null;
  if (!/^\d{1,15}$/.test(startRaw)) return null;
  const startMs = Number(startRaw);
  if (startMs < now - 2 * DAY || startMs > now + 400 * DAY) return null;
  let minutes = 30;
  if (minutesRaw !== null) {
    if (!/^\d{1,3}$/.test(minutesRaw)) return null;
    minutes = Number(minutesRaw);
    if (minutes < 1 || minutes > 240) return null;
  }
  return { uid: m[1]!, title, ...(description ? { description } : {}), startMs, minutes };
}

export function calendar(request: Request, url: URL, now: number = Date.now()): Response {
  const headers = new Headers({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'public, max-age=3600' });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    headers.set('Allow', 'GET, HEAD');
    return new Response(null, { status: 405, headers });
  }
  const event = calendarEventFromUrl(url, now);
  if (!event) {
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new Response(request.method === 'HEAD' ? null : 'Bad calendar link', { status: 400, headers });
  }
  headers.set('Content-Type', 'text/calendar; charset=utf-8');
  // Без `attachment`: Safari на iOS тоді відкриває подію, а не кладе файл у «Завантаження».
  headers.set('Content-Disposition', `inline; filename="time2fest-${event.uid}.ics"`);
  return new Response(request.method === 'HEAD' ? null : buildIcs(event, now), { status: 200, headers });
}
