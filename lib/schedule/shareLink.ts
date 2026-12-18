/**
 * «Поділитись маршрутом» (рішення власника 2026-12-18): графік, нік і прапор — в адресі сторінки чужого графіка, бо
 * передстартовий сайт статичний (сервера немає). Формат стабільний, маркетинг складає маршрути вручну
 * (`docs/site/schedule.md`, «Формат посилання»):
 *
 *   /schedule/share/?r=<місто>,<місто>,...&n=<нік>&c=<ISO>
 *
 * - `r` — id міст (`data/schedule.json`); місто = країна цього міста в його поясі (як «Додати в графік»). Пояс — до 4
 *   країн (не більше, ніж країн у поясі); невідомі й повтори пропускаються; у поясі порядок як в адресі.
 * - `n` — нік за правилом ніку сайту (до 20 знаків, без посилань, службових слів і невидимих символів), інакше — немає.
 * - `c` — код прапора (ISO alpha-2), лише разом із ніком.
 */
import type { Dataset } from '@/lib/data/types';
import flagColors from '@/lib/flags/colors.json';
import { hasInvisible, NICK_MAX, NICK_MIN, validateNick } from '@time2fest/rules/text';
import { countryZoneEvents, scheduledCountries, zoneSlotCount } from './countryZone';

export const SHARE_ROUTE_PATH = '/schedule/share/';

export interface SharedRoute {
  /** Події, як у графіку на сайті (усі події країни в поясі), у порядку додавання. */
  schedule: string[];
  /** Нік, придатний до показу, або `null` («Traveller»). */
  nick: string | null;
  /** Код круглого прапора (малими), лише з ніком. */
  flagCode: string | null;
}

const FLAG_CODES = new Set(Object.keys(flagColors as Record<string, unknown>));

/** Нік з адреси: обрізаний до правила ніку сайту; непридатний — `null`. */
export function cleanNick(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Невидимі символи прибираємо (а не відкидаємо весь нік): адресу могли зіпсувати месенджери.
  let nick = [...raw.replace(/[\p{Cf}\p{Cc}\u2028\u2029]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NICK_MAX).join('').trim();
  if (hasInvisible(nick)) nick = '';
  if (nick.length < NICK_MIN) return null;
  return validateNick(nick) === null ? nick : null;
}

export function cleanFlag(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toLowerCase();
  return /^[a-z]{2}$/.test(code) && FLAG_CODES.has(code) ? code : null;
}

function mainEventByCity(data: Dataset): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of data.events) if (!out.has(e.cityId) || e.isMainCelebration) out.set(e.cityId, e.id);
  return out;
}

/** Адреса → графік. `search` — `location.search` або параметри. */
export function decodeSharedRoute(search: string | URLSearchParams, data: Dataset): SharedRoute {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search;
  const byCity = mainEventByCity(data);
  const schedule: string[] = [];
  const seen = new Set<string>();
  const perZone = new Map<string, number>();
  for (const raw of (q.get('r') ?? '').split(',')) {
    const id = raw.trim().toLowerCase();
    const eventId = id ? byCity.get(id) : undefined;
    const e = eventId ? data.eventsById.get(eventId) : undefined;
    if (!e) continue;
    const key = `${e.zoneId}:${e.countryIso}`;
    if (seen.has(key)) continue;
    const n = perZone.get(e.zoneId) ?? 0;
    if (n >= zoneSlotCount(e.zoneId, data)) continue;
    seen.add(key);
    perZone.set(e.zoneId, n + 1);
    // Інші міста цієї країни в поясі — як на сайті: першою йде названа подія (вона — точка на мапі).
    schedule.push(e.id, ...countryZoneEvents(e.id, data).filter((x) => x !== e.id));
  }
  const nick = cleanNick(q.get('n'));
  return { schedule, nick, flagCode: nick ? cleanFlag(q.get('c')) : null };
}

/** Графік → рядок параметрів (`r=…&n=…&c=…`), пояси за північчю. */
export function encodeSharedRoute(schedule: readonly string[], data: Dataset, who?: { nick?: string | null; flagCode?: string | null }): string {
  const cities: string[] = [];
  const zones = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs);
  for (const z of zones) {
    for (const iso of scheduledCountries(schedule, z.id, data)) {
      const eventId = schedule.find((id) => {
        const e = data.eventsById.get(id);
        return e?.zoneId === z.id && e.countryIso === iso;
      });
      const e = eventId ? data.eventsById.get(eventId) : undefined;
      if (e) cities.push(e.cityId);
    }
  }
  // Кому лишаємо як є — адреса читається й складається вручну.
  let out = `r=${cities.map(encodeURIComponent).join(',')}`;
  const nick = cleanNick(who?.nick);
  if (nick) {
    out += `&n=${encodeURIComponent(nick)}`;
    const flag = cleanFlag(who?.flagCode);
    if (flag) out += `&c=${flag.toUpperCase()}`;
  }
  return out;
}
