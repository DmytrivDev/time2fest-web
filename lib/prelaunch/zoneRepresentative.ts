/**
 * Представник (обличчя) поясу — ЄДИНЕ джерело для обох станів сайту (time2fest.com і сайт свята) і демо: назва й сцена
 * поясу в режимі вечірки, «Зараз і далі», «Наступному штампі» паспорта, листівці кімнати, «Наступних північ» пропозицій.
 * Порядок (рішення власника, `docs/decision.md`, графік святкувань 2026-12-02):
 * 1. місто графіка святкувань (`PRELAUNCH_CELEBRATIONS`, `lib/prelaunch/celebrations.ts`) — за ідентифікатором міста
 *    каталогу (`ZONE_FACE_CITY`), тож назва береться з каталогу мовою сторінки;
 * 2. винятки оркестратора: UTC+12 — Фіджі · Сува (2026-12-03), бо без Камчатки пояс узяв би Кірибаті, що вже є UTC+14;
 * 3. найпопулярніше головне святкування без Росії й Білорусі (вони ніколи не представляють пояс, який ділять інші країни).
 *
 * Обличчя вирішує лише назву й сцену. Ефір (`pickSlotEvent`) бере трансляцію: є придатне джерело в обличчя — воно; нема,
 * а в іншого міста поясу є — те місто (підпис — місто, яке справді показуємо); без трансляцій — обличчя. Росія й Білорусь
 * в ефір спільного поясу не потрапляють (`representativePool`).
 */
import type { Country, Dataset, ScheduledEvent } from '@/lib/data/types';

export const NEVER_REPRESENT: ReadonlySet<string> = new Set(['RU', 'BY']);

/** Пояс → місто-обличчя (ідентифікатор міста каталогу): 18 міст графіка святкувань + винятки. */
export const ZONE_FACE_CITY: Readonly<Record<string, string>> = {
  'utc+1400': 'kiritimati',
  'utc+1300': 'auckland',
  'utc+1200': 'suva',
  'utc+1100': 'sydney',
  'utc+0900': 'tokyo',
  'utc+0800': 'hong-kong',
  'utc+0700': 'bangkok',
  'utc+0530': 'new-delhi',
  'utc+0400': 'dubai',
  'utc+0300': 'istanbul',
  'utc+0200': 'kyiv',
  'utc+0100': 'paris',
  'utc+0000': 'london',
  'utc-0100': 'praia',
  'utc-0300': 'rio-de-janeiro',
  'utc-0500': 'new-york',
  'utc-0600': 'mexico-city',
  'utc-0800': 'los-angeles',
  'utc-1000': 'honolulu',
};

/** Події, з яких може обирати ефір спільного поясу: без Росії й Білорусі, якщо лишається хоч одна; інакше — як є. */
export function representativePool<E extends Pick<ScheduledEvent, 'countryIso'>>(events: readonly E[]): E[] {
  const others = events.filter((e) => !NEVER_REPRESENT.has(e.countryIso));
  return others.length ? others : [...events];
}

type CountryPopularity = ReadonlyMap<string, Pick<Country, 'popularity'>>;

/** Порядок без трансляцій — той самий, що в `pickSlotEvent`: `popularity` ↓, `Country.popularity` ↓, `id` ↑. */
function byPopularity(countriesByIso: CountryPopularity) {
  return (a: ScheduledEvent, b: ScheduledEvent) =>
    b.popularity - a.popularity ||
    (countriesByIso.get(b.countryIso)?.popularity ?? 0) - (countriesByIso.get(a.countryIso)?.popularity ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Обличчя серед подій ОДНОГО поясу (слот ефіру чи всі події поясу). */
export function representativeAmong(events: readonly ScheduledEvent[], countriesByIso: CountryPopularity): ScheduledEvent | undefined {
  const zoneId = events[0]?.zoneId;
  const cityId = zoneId ? ZONE_FACE_CITY[zoneId] : undefined;
  const main = events.filter((e) => e.isMainCelebration);
  if (cityId) {
    const own = main.find((e) => e.cityId === cityId) ?? events.find((e) => e.cityId === cityId);
    if (own) return own;
  }
  return [...representativePool(main.length ? main : events)].sort(byPopularity(countriesByIso))[0];
}

/** Обличчя поясу за набором даних. */
export function zoneRepresentative(data: Pick<Dataset, 'events' | 'countriesByIso'>, zoneId: string): ScheduledEvent | undefined {
  return representativeAmong(
    data.events.filter((e) => e.zoneId === zoneId),
    data.countriesByIso,
  );
}

/**
 * Вигляд каталогу для режиму вечірки передстарту: у слотах, де є інші країни, немає подій Росії й Білорусі. Обличчя
 * слота ефір і так бере з `representativeAmong`; головне святкування лише Росії чи Білорусі — слот як є.
 */
export function withoutRuByRepresentatives(data: Dataset): Dataset {
  let changed = false;
  const eventsBySlot = data.eventsBySlot.map((slot) => {
    const others = slot.events.filter((e) => !NEVER_REPRESENT.has(e.countryIso));
    // Головне святкування лише Росії чи Білорусі — слот лишається як є (інакше пояс зник би з програми).
    if (others.length === slot.events.length || !others.some((e) => e.isMainCelebration)) return slot;
    changed = true;
    return { ...slot, events: others };
  });
  return changed ? { ...data, eventsBySlot } : data;
}
