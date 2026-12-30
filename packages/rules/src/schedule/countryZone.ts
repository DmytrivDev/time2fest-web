/**
 * Правило графіка «Мій графік» — одна чиста функція для сайту й сервера (SPEC-11 AC-37).
 * Працює над подіями { eventId, zoneId, countryIso }: без припущення «сторінка = країна» й «одне місто на пояс»
 * (SPEC-24: регіон — нова подія-місто тієї ж країни в поясі). Не залежить від набору даних сайту.
 *
 * Один запис = місце: країна в її поясі, а де країна поділена на регіони (США) - її регіон у поясі (рішення власника
 * 2026-12-30). Усі події місця додаються й прибираються разом. Ключ місця - `ISO` або `ISO@регіон` (`placeKey`).
 * У поясі до 4 місць: слотів стільки, скільки місць у поясі, але не більше 4. Порядок - порядок додавання.
 */

export interface ScheduleEvent {
  eventId: string;
  zoneId: string;
  countryIso: string;
  /** Регіон країни (США): окреме місце графіка. */
  regionId?: string;
  /** Приховані події не можна ставити в графік (validateScheduleIds). */
  hidden?: boolean;
}

export interface ScheduleCatalog {
  events: readonly ScheduleEvent[];
  /** Місця поясу (за містами поясу): ключі `placeKey`. */
  zoneCountryIsos(zoneId: string): readonly string[];
}

export const ZONE_SLOT_LIMIT = 4;

/** Ключ місця графіка: `FR`, `US@southeast`. */
export function placeKey(e: { countryIso: string; regionId?: string | undefined }): string {
  return e.regionId ? `${e.countryIso}@${e.regionId}` : e.countryIso;
}

/** Країна місця: `US@southeast` → `US`. */
export function placeIso(key: string): string {
  return key.split('@')[0]!;
}

export type ScheduleToggle = 'added' | 'removed' | 'full';

const byIdCache = new WeakMap<ScheduleCatalog, Map<string, ScheduleEvent>>();
function eventsById(cat: ScheduleCatalog): Map<string, ScheduleEvent> {
  let m = byIdCache.get(cat);
  if (!m) {
    m = new Map(cat.events.map((e) => [e.eventId, e]));
    byIdCache.set(cat, m);
  }
  return m;
}

/**
 * Графіки, збережені до 2026-12-30: «США» тягнули за собою всі регіони поясу, тож місць у поясі буває більше за слоти.
 * За новим правилом такого не буває, тому зайві регіони тут прибираються: лишається перший регіон країни в поясі.
 */
export function settleSchedule(schedule: readonly string[], cat: ScheduleCatalog): string[] {
  const byId = eventsById(cat);
  const perZone = new Map<string, Set<string>>();
  for (const id of schedule) {
    const e = byId.get(id);
    if (e) perZone.set(e.zoneId, (perZone.get(e.zoneId) ?? new Set()).add(placeKey(e)));
  }
  const keep = new Map<string, string>();
  return schedule.filter((id) => {
    const e = byId.get(id);
    if (!e?.regionId || perZone.get(e.zoneId)!.size <= ZONE_SLOT_LIMIT) return true;
    const k = `${e.zoneId}:${e.countryIso}`;
    if (!keep.has(k)) keep.set(k, e.regionId);
    return keep.get(k) === e.regionId;
  });
}

/** Усі події місця (країни чи її регіону) в поясі цієї події (сама подія — теж); невідома подія — лише вона. */
export function countryZoneEvents(eventId: string, cat: ScheduleCatalog): string[] {
  const e = eventsById(cat).get(eventId);
  if (!e) return [eventId];
  return cat.events.filter((x) => x.zoneId === e.zoneId && placeKey(x) === placeKey(e) && !x.hidden).map((x) => x.eventId);
}

/** Чи подія належить місцю: ключ місця або вся країна. */
export function isPlace(e: ScheduleEvent, place: string): boolean {
  return placeKey(e) === place || e.countryIso === place;
}

/** Скільки слотів у поясі: стільки, скільки місць, але не більше 4. */
export function zoneSlotCount(zoneId: string, cat: ScheduleCatalog): number {
  return Math.min(ZONE_SLOT_LIMIT, new Set(cat.zoneCountryIsos(zoneId)).size);
}

/** Місця поясу в графіку (`placeKey`) — у порядку додавання (за першою подією місця в масиві графіка). */
export function scheduledCountries(schedule: readonly string[], zoneId: string, cat: ScheduleCatalog): string[] {
  const byId = eventsById(cat);
  const out: string[] = [];
  for (const id of settleSchedule(schedule, cat)) {
    const e = byId.get(id);
    if (e && e.zoneId === zoneId && !out.includes(placeKey(e))) out.push(placeKey(e));
  }
  return out;
}

/** Що станеться після натиску календарика: прибрати, додати чи пояс уже повний. */
export function scheduleToggleResult(schedule: readonly string[], eventId: string, cat: ScheduleCatalog): ScheduleToggle {
  const group = countryZoneEvents(eventId, cat);
  const settled = settleSchedule(schedule, cat);
  if (group.some((id) => settled.includes(id))) return 'removed';
  const e = eventsById(cat).get(eventId);
  if (!e) return 'added';
  return scheduledCountries(settled, e.zoneId, cat).length >= zoneSlotCount(e.zoneId, cat) ? 'full' : 'added';
}

/** Новий графік після натискання: був запис країни в поясі — прибрати всі, інакше додати всі (повний пояс — без змін). */
export function toggleCountryZone(stored: readonly string[], eventId: string, cat: ScheduleCatalog): string[] {
  const schedule = settleSchedule(stored, cat);
  const group = countryZoneEvents(eventId, cat);
  const result = scheduleToggleResult(schedule, eventId, cat);
  if (result === 'removed') return schedule.filter((id) => !group.includes(id));
  if (result === 'full') return [...schedule];
  return [...new Set([...schedule, ...group])];
}

/** Замінити місце `outIso` (`placeKey`; лише країна - усі її регіони) у поясі події `eventId` на країну цієї події — на тому самому місці (слоті). */
export function replaceCountryZone(stored: readonly string[], outIso: string, eventId: string, cat: ScheduleCatalog): string[] {
  const schedule = settleSchedule(stored, cat);
  const e = eventsById(cat).get(eventId);
  if (!e) return [...schedule];
  const out = new Set(cat.events.filter((x) => x.zoneId === e.zoneId && isPlace(x, outIso)).map((x) => x.eventId));
  const group = countryZoneEvents(eventId, cat).filter((id) => !schedule.includes(id));
  const at = schedule.findIndex((id) => out.has(id));
  const kept = schedule.filter((id) => !out.has(id));
  if (at < 0) return [...new Set([...kept, ...group])];
  const pos = schedule.slice(0, at).filter((id) => !out.has(id)).length;
  return [...kept.slice(0, pos), ...group, ...kept.slice(pos)];
}

/**
 * Злиття графіків гостя й акаунта (AC-52): спершу події акаунта, далі країни гостя в порядку гостя,
 * доки в поясі є вільний слот. Країна, що вже є, не дублюється; невідомі події гостя відкидаються.
 */
export function mergeSchedules(accountIds: readonly string[], guestIds: readonly string[], cat: ScheduleCatalog): string[] {
  const byId = eventsById(cat);
  let out = settleSchedule([...new Set(accountIds)], cat);
  for (const id of guestIds) {
    if (!byId.has(id) || byId.get(id)!.hidden) continue;
    if (scheduleToggleResult(out, id, cat) === 'added') out = toggleCountryZone(out, id, cat);
  }
  return out;
}

/** Усі id — відомі, не приховані події каталогу? (невідома або прихована → false). */
export function validateScheduleIds(ids: readonly string[], cat: ScheduleCatalog): boolean {
  const byId = eventsById(cat);
  return ids.every((id) => {
    const e = byId.get(id);
    return !!e && !e.hidden;
  });
}
