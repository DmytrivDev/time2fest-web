/**
 * Картка країни в поясі для «Мого графіка» (дошка `Desk-Schedule-New` v4): стан трансляції країни зараз — група в списку
 * країн поясу (наживо → головне святкування → вебкамера → лише відлік), підпис унизу картки, мініатюра.
 */
import { placeIso } from '@time2fest/rules/schedule';
import type { CelebrationType, Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { countryEventsInZone, countryStreamRows, type StreamRowData } from '@/lib/live/countryData';
// Чистий модуль (той самий `countryHref`, що перевидає BroadcastController): без плеєра й шва в графі імпортів.
import { countryHref } from '@/lib/live/countryHref';
import { broadcastInfo, quietLabel, type BroadcastStatus, type QuietLabel } from '@/lib/prelaunch/broadcastStatus';
import { regionOf } from '@/lib/pages/countryPages';
import { inSiteLocale } from '@/lib/i18n/siteLocale';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';

const PRELAUNCH_GROUP: Record<BroadcastStatus, CountryGroup> = { expected: 'main', tbc: 'tbc', countdown: 'countdown' };

/** `tbc` — «Трансляція уточнюється»: там, де групу дає `broadcastInfo` (передстарт 6.7; повний сайт — поки немає джерела). */
export type CountryGroup = 'live' | 'main' | 'webcam' | 'tbc' | 'countdown';
export const GROUP_ORDER: readonly CountryGroup[] = ['live', 'main', 'webcam', 'tbc', 'countdown'];

export interface ScheduleCountry {
  /** Ключ місця графіка: `FR`, регіон США - `US@southeast`. */
  key: string;
  iso: string;
  /** Пояс картки. */
  zoneId: string;
  /** Назва картки: країна, а в регіону - його місто («Лос-Анджелес»; рішення власника 2026-12-30). */
  name: string;
  /** Назва країни (картки регіонів стоять у списку поруч, під своєю країною). */
  countryName: string;
  /** Місто картки - для пошуку. */
  city: string;
  /** Регіон не головний у поясі: очікувану трансляцію країни (Нью-Йорк) йому не приписуємо - «уточнюється». */
  unconfirmed?: boolean;
  flagCode: string;
  href: string;
  /** Подія країни в поясі, яку додаємо в графік (головна — з трансляцією, інакше перша). */
  eventId: string;
  /** Головне місто (чи «місто · місце» трансляції); у регіону - «Каліфорнія й Невада · США». */
  place: string;
  group: CountryGroup;
  /** Група й підпис — зі статусу трансляції одного джерела (`lib/prelaunch/broadcastStatus`): «Очікується / Уточнюється / Лише відлік». */
  byStatus?: boolean;
  /**
   * Північ минула, а трансляції в даних немає (рішення 2026-12-22, `quietLabel`): «Лише відлік» (`countdown`: Росія,
   * Білорусь) чи «Без трансляції» (`none`, решта). Підпис - `prelaunch.broadcast.<quiet>`.
   */
  quiet?: Extract<QuietLabel, 'none' | 'countdown'> | null;
  /** Рядок трансляції для мініатюри й підпису; `null` — лише відлік. */
  row: StreamRowData | null;
  midnightMs: Ms;
  popularity: number;
}

const TYPE_RANK: Record<CelebrationType, number> = { main: 0, tv: 1, webcam: 2, 'countdown-only': 3 };

function mainEventOf(events: readonly ScheduledEvent[]): ScheduledEvent | undefined {
  return [...events].sort((a, b) => Number(b.isMainCelebration) - Number(a.isMainCelebration) || TYPE_RANK[a.type] - TYPE_RANK[b.type] || b.popularity - a.popularity)[0];
}

/** Місце в поясі (`placeKey`: країна чи регіон США; сама країна - головне її місце): група, подія, місто, рядок трансляції. */
export function scheduleCountry(data: Dataset, key: string, zoneId: string, now: Ms): ScheduleCountry | null {
  const iso = placeIso(key);
  const regionId = key.split('@')[1];
  const country = data.countriesByIso.get(iso);
  const all = countryEventsInZone(data, iso, zoneId);
  const events = regionId ? all.filter((e) => data.citiesById.get(e.cityId)?.regionId === regionId) : all;
  const main = mainEventOf(events);
  if (!country || !main) return null;
  const own = new Set(events.map((e) => e.id));
  const rows = countryStreamRows(data, iso, zoneId, now).filter((r) => own.has(r.eventId));
  const unconfirmed = !!regionId && all[0]?.id !== main.id;
  const live = rows.find((r) => r.status === 'live');
  const mainRow = rows.find((r) => r.kind === 'main');
  const row = live ?? mainRow ?? rows[0] ?? null;
  // Трансляції ще немає в даних, але подія — головне святкування чи телетрансляція: «Очікується» (правка власника
  // 2026-11-06: Аргентина не «Лише відлік»); подія-вебкамера — «Вебкамера»; лише відлік — тільки для `countdown-only`.
  const byType: CountryGroup = main.type === 'main' || main.type === 'tv' ? 'main' : main.type === 'webcam' ? 'webcam' : 'countdown';
  // Передстарт (6.7): група — зі статусу трансляції одного джерела (очікується → `main`, уточнюється → `tbc`, лише відлік).
  // Повний сайт (SPEC-22b паритет D): так само, поки в даних немає жодного джерела й північ ще попереду; є джерело — його стан.
  // Після півночі без трансляції в даних - `quietLabel`: «Лише відлік» лише для Росії й Білорусі, решта «Без трансляції».
  const label = quietLabel(iso, zoneId, main.midnightMs, now);
  const ahead = !(now > 0 && now >= main.midnightMs);
  const byStatus = (IS_PRELAUNCH_BUILD || (FULL_SITE_BUILD && rows.length === 0)) && ahead;
  const quiet = (IS_PRELAUNCH_BUILD || FULL_SITE_BUILD) && rows.length === 0 && !ahead ? (label === 'countdown' ? 'countdown' : 'none') : null;
  const group: CountryGroup = byStatus
    ? PRELAUNCH_GROUP[unconfirmed ? 'tbc' : broadcastInfo(iso, zoneId).status]
    : quiet
      ? 'countdown'
      : live ? 'live' : mainRow ? 'main' : rows.length ? 'webcam' : byType;
  const city = data.citiesById.get((row ? data.eventsById.get(row.eventId) : main)?.cityId ?? main.cityId);
  const cityName = city?.name.uk ?? '';
  const region = regionOf(regionId);
  return {
    key,
    iso,
    zoneId,
    name: region ? cityName : country.name.uk,
    countryName: country.name.uk,
    city: cityName,
    ...(unconfirmed ? { unconfirmed } : {}),
    flagCode: country.flagCode,
    href: countryHref(country, { eventId: row?.eventId ?? main.id }),
    eventId: row?.eventId ?? main.id,
    place: region ? `${inSiteLocale(region.names)} · ${country.name.uk}` : (row?.title ?? cityName),
    group,
    byStatus,
    quiet,
    row,
    midnightMs: main.midnightMs,
    popularity: country.popularity,
  };
}
