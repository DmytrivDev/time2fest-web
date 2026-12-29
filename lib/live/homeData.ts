/**
 * Дані блоків головної з набору даних області (чисті функції, «зараз» — аргументом від `TimeSource`):
 * картки «Зараз і далі», прогрес свята, країни поясу, основні святкування, рядок графіка (FR-014).
 */
import type { EventCardData, EventCardStream } from '@/components/live/EventCard';
import type { FestProgressProps } from '@/components/live/Progress';
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { airSlots, pickSlotEvent } from '@/lib/engine/currentAirEvent';
import { pickPartyEvent } from '@/lib/tv/partyAir';
import { mainCardStream, mainSourceOf } from '@/lib/engine/mainCelebration';
import { chainStatus, sourceStatus } from '@/lib/engine/sourceStatus';
// Чистий модуль (той самий `countryHref`, що перевидає BroadcastController): без плеєра й шва в графі імпортів.
import { countryHref } from '@/lib/live/countryHref';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { viewerZoneChoice, zoneOffsetMinutes } from '@/lib/i18n/time';
import { streamTitleOf } from '@/lib/live/streamTitle';

const HOUR = 3_600_000;

function streamOf(data: Dataset, event: ScheduledEvent, now: Ms): EventCardStream {
  const st = chainStatus(data.chainsByEventId.get(event.id), now);
  return st === 'none' ? 'countdown-only' : st;
}

/** Чи північ події збігається з північчю глядача (той самий зсув від UTC у момент півночі). */
function isOwnMidnight(data: Dataset, event: ScheduledEvent): boolean {
  const zone = data.zonesById.get(event.zoneId);
  if (!zone) return false;
  // Повний сайт: пояс, обраний у кабінеті («Країна й часовий пояс»), — над поясом браузера.
  const chosen = FULL_SITE_BUILD ? viewerZoneChoice() : null;
  if (chosen) return zoneOffsetMinutes(event.midnightMs, chosen.timeZone) === zone.offsetMinutes;
  // Лише зсув поясу браузера в момент півночі (не «зараз» пристрою).
  return -new Date(event.midnightMs).getTimezoneOffset() === zone.offsetMinutes;
}

/** Мініатюра першого джерела YouTube події (картки «Зараз і далі»). */
function thumbOfEvent(data: Dataset, event: ScheduledEvent): string | undefined {
  const src = data.chainsByEventId.get(event.id)?.sources.find((x) => x.platform === 'youtube' && x.videoId);
  return src?.videoId ? `https://i.ytimg.com/vi/${src.videoId}/mqdefault.jpg` : undefined;
}

/**
 * Картка події. `main` (головна й сторінка країни, 2026-11-13): подія слота ефіру з головним святкуванням (`kind: 'main'`) —
 * картка «Головне святкування» зі статусом самого головного джерела («Очікується», поки не почалось) і його мініатюрою.
 */
export function eventCard(data: Dataset, event: ScheduledEvent, now: Ms, schedule: readonly string[], opts: { main?: boolean } = {}): EventCardData {
  const country = data.countriesByIso.get(event.countryIso);
  const city = data.citiesById.get(event.cityId);
  const main = opts.main ? mainSourceOf(data.chainsByEventId.get(event.id)) : null;
  const stream = main ? mainCardStream(main, now) : streamOf(data, event, now);
  const thumb = main?.videoId ? `https://i.ytimg.com/vi/${main.videoId}/mqdefault.jpg` : stream === 'countdown-only' ? undefined : thumbOfEvent(data, event);
  // «+» у кімнату — лише трансляції, що йдуть наживо: перше джерело в стані «наживо».
  const liveSource = stream === 'live' ? data.chainsByEventId.get(event.id)?.sources.find((x) => sourceStatus(x, now) === 'live') : undefined;
  return {
    id: event.id,
    title: city?.name.uk ?? event.id,
    countryName: country?.name.uk,
    flagCode: country?.flagCode ?? event.countryIso,
    midnightMs: event.midnightMs,
    celebrationType: main ? 'main' : FULL_SITE_BUILD ? (liveSource?.kind ?? event.type) : event.type,
    stream,
    ...(main ? { main: true } : {}),
    ...(thumb ? { thumb } : {}),
    ...(liveSource ? { liveSourceId: liveSource.id, liveTitle: streamTitleOf(liveSource) } : {}),
    illustrationId: country?.illustrationId ?? 'generic',
    href: country ? countryHref(country, { eventId: event.id }) : '/',
    inSchedule: schedule.includes(event.id),
    isOwnMidnight: isOwnMidnight(data, event),
  };
}

/**
 * «Зараз і далі»: подія кожного слота ефіру (та сама, що бере ефір); у слоті, де трансляції вже йдуть, — ще й решта
 * подій поясу з трансляцією наживо (правка власника 2026-11-11: «зараз» — не лише Париж, а й Берлін, Мадрид, Рим…),
 * за популярністю (`liveOthers`; програма режиму вечірки — по одній події на слот). `mainCards` (головна й сторінка
 * країни, 2026-11-13): подія слота — картка головного святкування, навіть коли воно ще не почалось («Очікується»).
 * `scheduled` (головна повного сайту, 2026-12-29): «Зараз і далі на головній» - лише графік головної, а решта подій графіка людини
 * позначені `mineOnly` і видно їх тільки у «Мій графік».
 */
export function nowNextItems(
  data: Dataset,
  now: Ms,
  schedule: readonly string[],
  opts: { liveOthers?: boolean; scheduled?: boolean; mainCards?: boolean; party?: { facebookConsent: boolean } } = {},
): EventCardData[] {
  const out: EventCardData[] = [];
  for (const slot of airSlots(data)) {
    const pick = opts.party
      ? pickPartyEvent(now, slot.events, data.countriesByIso, data.chainsByEventId, slot.faceId, opts.party.facebookConsent)
      : pickSlotEvent(now, slot.events, data.countriesByIso, data.chainsByEventId, slot.faceId);
    if (!pick) continue;
    out.push(eventCard(data, pick.event, now, schedule, { main: !!opts.mainCards }));
    if (opts.scheduled) {
      for (const e of slot.allEvents) if (e.id !== pick.event.id && schedule.includes(e.id)) out.push({ ...eventCard(data, e, now, schedule), mineOnly: true });
    }
    if (!opts.liveOthers) continue;
    const liveOthers = slot.allEvents
      .filter((e) => e.id !== pick.event.id && chainStatus(data.chainsByEventId.get(e.id), now) === 'live')
      .sort((a, b) => b.popularity - a.popularity || (data.countriesByIso.get(b.countryIso)?.popularity ?? 0) - (data.countriesByIso.get(a.countryIso)?.popularity ?? 0));
    for (const e of liveOthers) out.push(eventCard(data, e, now, schedule));
  }
  return out;
}

/** «Минуло 13 год із 26 · Новий рік зустріли 23 пояси з 38». */
export function festProgress(data: Dataset, now: Ms): FestProgressProps {
  const zones = data.zones;
  const first = zones[0]?.midnightMs ?? now;
  const last = zones[zones.length - 1]?.midnightMs ?? now;
  const hoursTotal = Math.round((last - first) / HOUR);
  const hoursPassed = Math.min(hoursTotal, Math.max(0, Math.floor((now - first) / HOUR)));
  return {
    hoursPassed,
    hoursTotal,
    zonesDone: zones.filter((z) => z.midnightMs <= now).length,
    zonesTotal: zones.length,
  };
}

/** Країна поясу (чип під плеєром). */
export interface CountryChipItem {
  iso: string;
  /** Назва країни, як є (без відмінювання). */
  name: string;
  flagCode: string;
}

/** Країни поясу події (чипи під плеєром). */
export function zoneCountries(data: Dataset, zoneId: string): CountryChipItem[] {
  return data.countries
    .filter((c) => c.zoneIds.includes(zoneId))
    .sort((a, b) => b.popularity - a.popularity)
    .map((c) => ({ iso: c.iso, name: c.name.uk, flagCode: c.flagCode }));
}

/** Основні святкування: головні події з трансляцією або вебкамерою, найпопулярніші. */
export function mainCelebrations(data: Dataset, now: Ms, schedule: readonly string[], limit = 16): EventCardData[] {
  return data.events
    .filter((e) => e.isMainCelebration && e.type !== 'countdown-only')
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, limit)
    .map((e) => eventCard(data, e, now, schedule));
}

/**
 * FR-014: подія з графіка гостя, у якої північ у тому самому слоті ефіру, що й поточна, але в плеєрі не вона.
 * `null` — графік порожній або в ньому немає нічого «зараз».
 */
export function scheduleNow(
  data: Dataset,
  schedule: readonly string[],
  current: Pick<ScheduledEvent, 'id' | 'midnightMs'> | null,
): { place: string; href: string } | null {
  if (!current || schedule.length === 0) return null;
  for (const id of schedule) {
    if (id === current.id) continue;
    const event = data.eventsById.get(id);
    if (!event || event.midnightMs !== current.midnightMs) continue;
    const country = data.countriesByIso.get(event.countryIso);
    const city = data.citiesById.get(event.cityId);
    if (!country || !city) continue;
    return { place: city.name.uk, href: countryHref(country, { eventId: event.id }) };
  }
  return null;
}
