/**
 * Представник поясу на передстартовому сайті (правило власника): Росія й Білорусь ніколи не представляють пояс —
 * у переліках вони останні (`LAST_ISO`, `lib/prefest/model.ts`). Рушій ефіру (`pickSlotEvent`) обирає подію слота за
 * популярністю й на сайті свята не змінюється; режим вечірки передстарту бере програму з цього вигляду каталогу:
 * у слотах, де є інші країни, подій Росії й Білорусі немає (UTC+5 — не Єкатеринбург). UTC+12 — Фіджі · Сува (рішення
 * оркестратора 2026-12-03): без Камчатки за популярністю пояс узяв би Кірибаті, що вже представляє UTC+14.
 */
import type { Dataset } from '@/lib/data/types';

export const NEVER_REPRESENT: ReadonlySet<string> = new Set(['RU', 'BY']);

/** Пояс → країна-представник там, де правило популярності дало б країну, що вже представляє інший пояс. */
const ZONE_COUNTRY: Readonly<Record<string, string>> = { 'utc+1200': 'FJ' };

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
