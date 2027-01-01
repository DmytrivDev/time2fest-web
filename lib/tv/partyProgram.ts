/**
 * Програма режиму вечірки (рішення власника 2026-12-30): на кожну північ - рівно одне місце.
 * - «Усе свято» - список власника нижче: 38 півночей, від Кірітіматі до острова Бейкер;
 * - «Мій графік» - лише півночі з графіка людини, одна за одною; кілька місць однієї півночі - перше додане.
 * З цього самого списку беруться і ефір (`partyAir`), і таймлайн (`tvTimeline`), тож вони не розходяться.
 */
import type { Dataset, Ms, ScheduledEvent } from '@/lib/data/types';
import { airSlots } from '@/lib/engine/currentAirEvent';

export interface PartyStop {
  midnightMs: Ms;
  /** Місця за порядком: перше - обране, решта - запасні. */
  events: ScheduledEvent[];
  /** Обране місце невідоме наперед: беремо те, де трансляція краща; однаково - перше. */
  best: boolean;
}

/**
 * Пояс → міста каталогу за порядком. `best` - власник доручив дивитись, звідки буде трансляція; без нього запасне місце
 * береться лише тоді, коли обраному перед північчю показати нічого.
 */
export const PARTY_PLACES: Readonly<Record<string, { cities: readonly string[]; best?: true }>> = {
  'utc+1400': { cities: ['kiritimati'] },
  'utc+1345': { cities: ['chatham'] },
  'utc+1300': { cities: ['auckland'] },
  'utc+1200': { cities: ['suva'] },
  'utc+1100': { cities: ['sydney', 'melbourne'] },
  'utc+1030': { cities: ['adelaide'] },
  'utc+1000': { cities: ['brisbane'] },
  'utc+0930': { cities: ['darwin'] },
  'utc+0900': { cities: ['tokyo', 'seoul'] },
  'utc+0845': { cities: ['eucla'] },
  'utc+0800': { cities: ['taipei', 'hong-kong', 'singapore', 'manila'] },
  'utc+0700': { cities: ['bangkok', 'jakarta'] },
  'utc+0630': { cities: ['yangon'] },
  'utc+0600': { cities: ['dhaka', 'bishkek'], best: true },
  'utc+0545': { cities: ['kathmandu'] },
  'utc+0530': { cities: ['new-delhi'] },
  'utc+0500': { cities: ['almaty', 'karachi'] },
  'utc+0430': { cities: ['kabul'] },
  'utc+0400': { cities: ['dubai'] },
  'utc+0330': { cities: ['tehran'] },
  'utc+0300': { cities: ['doha', 'istanbul'] },
  'utc+0200': { cities: ['kyiv', 'johannesburg', 'cairo', 'athens'], best: true },
  'utc+0100': { cities: ['paris', 'berlin'] },
  'utc+0000': { cities: ['london', 'dublin'] },
  'utc-0100': { cities: ['praia', 'azores'], best: true },
  'utc-0200': { cities: ['nuuk'] },
  'utc-0300': { cities: ['rio-de-janeiro', 'buenos-aires'] },
  'utc-0330': { cities: ['st-johns'] },
  'utc-0400': { cities: ['willemstad', 'san-juan', 'manaus', 'havana', 'caracas', 'la-paz'], best: true },
  'utc-0500': { cities: ['new-york', 'toronto', 'miami'] },
  'utc-0600': { cities: ['mexico-city', 'chicago'] },
  'utc-0700': { cities: ['vancouver', 'denver', 'phoenix'], best: true },
  'utc-0800': { cities: ['los-angeles', 'las-vegas'], best: true },
  'utc-0900': { cities: ['anchorage'] },
  'utc-0930': { cities: ['marquesas'] },
  'utc-1000': { cities: ['honolulu'] },
  'utc-1100': { cities: ['pago-pago'] },
  'utc-1200': { cities: ['baker-island'] },
};

/** Півночі програми за часом; `ids` - «Мій графік» (порожній чи `null` - «Усе свято»). */
export function partyStops(data: Dataset, ids: readonly string[] | null = null): PartyStop[] {
  if (ids?.length) {
    const byMidnight = new Map<Ms, ScheduledEvent[]>();
    for (const id of ids) {
      const e = data.eventsById.get(id);
      if (e) byMidnight.set(e.midnightMs, [...(byMidnight.get(e.midnightMs) ?? []), e]);
    }
    return [...byMidnight].map(([midnightMs, events]) => ({ midnightMs, events, best: false })).sort((a, b) => a.midnightMs - b.midnightMs);
  }
  return airSlots(data).flatMap((slot) => {
    const all = data.eventsBySlot.find((s) => s.midnightMs === slot.midnightMs)?.events ?? [];
    const places = PARTY_PLACES[slot.events[0]?.zoneId ?? ''];
    const events = (places?.cities ?? []).flatMap((city) => all.find((e) => e.cityId === city) ?? []);
    // Місця списку немає в каталозі - обличчя поясу, як на головній: північ із програми не зникає.
    const face = all.find((e) => e.id === slot.faceId) ?? slot.events[0];
    if (!events.length) return face ? [{ midnightMs: slot.midnightMs, events: [face], best: false }] : [];
    return [{ midnightMs: slot.midnightMs, events, best: !!places?.best }];
  });
}
