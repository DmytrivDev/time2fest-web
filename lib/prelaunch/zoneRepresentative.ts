/**
 * Представник (обличчя) поясу — ЄДИНЕ джерело для обох станів сайту (time2fest.com і сайт свята) і демо: місто, прапор і
 * сцена поясу в режимі вечірки, «Зараз і далі», ефірі «Усе свято», «Наступному штампі» паспорта, листівці кімнати,
 * «Наступних північ» пропозицій. Правило власника: Росія й Білорусь ніколи не представляють пояс, який ділять інші країни
 * (у переліках вони останні — `LAST_ISO`, `lib/prefest/model.ts`); UTC+12 — Фіджі · Сува (рішення оркестратора
 * 2026-12-03): без Камчатки за популярністю пояс узяв би Кірибаті, що вже представляє UTC+14.
 *
 * Слот ефіру (`airSlots`, `lib/engine/currentAirEvent.ts`) бере події лише з `representativePool`; рушій
 * (`pickSlotEvent`) далі обирає серед них: спершу з придатним джерелом, потім з очікуваним, далі за популярністю. Без
 * трансляцій (до свята) це рівно `zoneRepresentative`.
 */
import type { Dataset, ScheduledEvent } from '@/lib/data/types';

export const NEVER_REPRESENT: ReadonlySet<string> = new Set(['RU', 'BY']);

/** Пояс → країна-представник там, де правило популярності дало б країну, що вже представляє інший пояс. */
const ZONE_COUNTRY: Readonly<Record<string, string>> = { 'utc+1200': 'FJ' };

/**
 * Кандидати в обличчя серед головних святкувань одного поясу (`events` — події `isMainCelebration` одного слота):
 * країна з `ZONE_COUNTRY`, якщо вона є; інакше без Росії й Білорусі, якщо лишається хоч одна подія; інакше — як є.
 */
export function representativePool<E extends Pick<ScheduledEvent, 'zoneId' | 'countryIso'>>(events: readonly E[]): E[] {
  const zoneId = events[0]?.zoneId;
  const own = zoneId ? ZONE_COUNTRY[zoneId] : undefined;
  const chosen = own ? events.filter((e) => e.countryIso === own) : [];
  if (chosen.length) return chosen;
  const others = events.filter((e) => !NEVER_REPRESENT.has(e.countryIso));
  return others.length ? others : [...events];
}

/** Порядок без трансляцій — той самий, що в `pickSlotEvent`: `popularity` ↓, `Country.popularity` ↓, `id` ↑. */
function byPopularity(data: Pick<Dataset, 'countriesByIso'>) {
  return (a: ScheduledEvent, b: ScheduledEvent) =>
    b.popularity - a.popularity ||
    (data.countriesByIso.get(b.countryIso)?.popularity ?? 0) - (data.countriesByIso.get(a.countryIso)?.popularity ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Обличчя поясу: головне святкування з `representativePool`, найпопулярніше. Поясу без головних святкувань — найпопулярніша
 * подія поясу за тим самим правилом (Росія й Білорусь — лише коли інших немає).
 */
export function zoneRepresentative(data: Pick<Dataset, 'events' | 'countriesByIso'>, zoneId: string): ScheduledEvent | undefined {
  const inZone = data.events.filter((e) => e.zoneId === zoneId);
  const main = inZone.filter((e) => e.isMainCelebration);
  const pool = representativePool(main.length ? main : inZone);
  return [...pool].sort(byPopularity(data))[0];
}

/**
 * Вигляд каталогу для режиму вечірки передстарту: у слотах лишаються лише кандидати в обличчя (`representativePool`;
 * неголовні події Росії й Білорусі теж прибрано). Головне святкування лише Росії чи Білорусі — слот як є.
 */
export function withoutRuByRepresentatives(data: Dataset): Dataset {
  let changed = false;
  const eventsBySlot = data.eventsBySlot.map((slot) => {
    const own = ZONE_COUNTRY[slot.zoneId];
    const chosen = own ? slot.events.filter((e) => e.countryIso === own && e.isMainCelebration) : [];
    if (chosen.length) {
      changed = true;
      return { ...slot, events: chosen };
    }
    const others = slot.events.filter((e) => !NEVER_REPRESENT.has(e.countryIso));
    // Головне святкування лише Росії чи Білорусі — слот лишається як є (інакше пояс зник би з програми).
    if (others.length === slot.events.length || !others.some((e) => e.isMainCelebration)) return slot;
    changed = true;
    return { ...slot, events: others };
  });
  return changed ? { ...data, eventsBySlot } : data;
}
