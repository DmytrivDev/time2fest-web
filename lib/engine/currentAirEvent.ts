import type {
  Country,
  EventRuntime,
  ISO,
  Ms,
  ScheduledEvent,
  SlotGroup,
  StreamChain,
  StreamSource,
} from '@/lib/data/types';
import { currentSlotIndex, handoverMoment, toRuntime } from '@time2fest/rules/time';
import { HEADLINE_AIR_AFTER, headlineSource } from '@/lib/live/headline';
import { chainStatus, firstPlayableSource } from './sourceStatus';
import { representativeAmong, representativePool } from '@/lib/prelaunch/zoneRepresentative';

export type AirView = 'stream' | 'countdown-scene' | 'expected-scene' | 'festival-over';

export interface AirState {
  event: EventRuntime | null;
  slotMidnightUtc: ISO | null;
  nextEvent: EventRuntime | null;
  source: StreamSource | null;
  view: AirView;
  handoverAt: Ms | null;
}

export interface AirSchedule {
  eventsBySlot: readonly SlotGroup[];
  countriesByIso: ReadonlyMap<string, Pick<Country, 'popularity'>>;
}

export type ChainIndex = ReadonlyMap<string, StreamChain>;

interface Pick_ {
  event: ScheduledEvent;
  source: StreamSource | null;
  view: Exclude<AirView, 'festival-over'>;
}

export interface AirSlot {
  midnightMs: Ms;
  midnightUtc: ISO;
  /** Події, з яких обирає ефір (`representativePool`: у спільному поясі — без Росії й Білорусі). */
  events: ScheduledEvent[];
  /** Обличчя поясу (`representativeAmong`): назва й сцена; ефір бере його, якщо ніхто інший не має придатного джерела. */
  faceId: string | null;
  /** Усі головні святкування слота (решта трансляцій поясу наживо, «Зараз і далі»). */
  allEvents: ScheduledEvent[];
}

/**
 * Слоти ефіру: унікальні моменти півночі з подіями `isMainCelebration`, за зростанням. Обличчя поясу — з
 * `lib/prelaunch/zoneRepresentative.ts` (одне джерело для time2fest.com і сайту свята).
 */
export function airSlots(schedule: AirSchedule): AirSlot[] {
  const out: AirSlot[] = [];
  for (const slot of schedule.eventsBySlot) {
    const allEvents = slot.events.filter((e) => e.isMainCelebration);
    if (!allEvents.length) continue;
    const events = representativePool(allEvents);
    const face = representativeAmong(slot.events, schedule.countriesByIso);
    const faceId = face && events.includes(face) ? face.id : null;
    out.push({ midnightMs: slot.midnightMs, midnightUtc: slot.midnightUtc, events, faceId, allEvents });
  }
  return out.sort((a, b) => a.midnightMs - b.midnightMs);
}

/**
 * Вибір події слота (FR-010, FR-015): спершу з придатним джерелом, потім з очікуваним,
 * потім без джерел; далі `popularity` ↓, `Country.popularity` ↓, `id` ↑.
 */
export function pickSlotEvent(
  now: Ms,
  events: readonly ScheduledEvent[],
  countriesByIso: AirSchedule['countriesByIso'],
  chains: ChainIndex,
  /** Обличчя поясу (`AirSlot.faceId`): обирається перед іншими, якщо в інших немає придатного джерела, а в нього — є чи нема. */
  faceId?: string | null,
): Pick_ | null {
  let best: (Pick_ & { rank: number; lead: boolean }) | null = null;
  for (const event of events) {
    const chain = chains.get(event.id);
    const source = firstPlayableSource(chain, now);
    const status = chainStatus(chain, now);
    const rank = source ? 2 : status === 'expected' ? 1 : 0;
    const view: Pick_['view'] = source ? 'stream' : rank === 1 ? 'expected-scene' : 'countdown-scene';
    const cand = { event, source, view, rank, lead: !!headlineSource(event.id, chain, now) };
    if (!best || better(cand, best, countriesByIso, faceId ?? null)) best = cand;
  }
  return best ? { event: best.event, source: best.source, view: best.view } : null;
}

function better(
  a: { event: ScheduledEvent; rank: number; lead: boolean },
  b: { event: ScheduledEvent; rank: number; lead: boolean },
  countries: AirSchedule['countriesByIso'],
  faceId: string | null,
): boolean {
  // Святкування одного з шести головних місць уже йде — воно (`lib/live/headline`).
  if (a.lead !== b.lead) return a.lead;
  // Придатне джерело — перше; далі обличчя поясу (назва й сцена поясу, `zoneRepresentative`); далі очікуване джерело.
  if ((a.rank === 2) !== (b.rank === 2)) return a.rank === 2;
  if (faceId && (a.event.id === faceId) !== (b.event.id === faceId)) return a.event.id === faceId;
  if (a.rank !== b.rank) return a.rank > b.rank;
  if (a.event.popularity !== b.event.popularity) return a.event.popularity > b.event.popularity;
  const ca = countries.get(a.event.countryIso)?.popularity ?? 0;
  const cb = countries.get(b.event.countryIso)?.popularity ?? 0;
  if (ca !== cb) return ca > cb;
  return a.event.id < b.event.id;
}

/** Чи йде в слоті святкування головного місця (`lib/live/headline`); `ids` — лише серед цих подій. */
function headlineLive(slot: AirSlot | undefined, streams: ChainIndex, now: Ms, ids: readonly string[] | null): boolean {
  return !!slot?.events.some((e) => (!ids || ids.includes(e.id)) && headlineSource(e.id, streams.get(e.id), now));
}

/**
 * `data-model.md` 3.1. Передача ефіру — через 15 хв після півночі (`HANDOVER_AFTER`), а коли в наступному поясі вже йде
 * святкування одного з шести головних місць — через 10 (`HEADLINE_AIR_AFTER`, рішення власника 2026-12-25); пішло пізніше —
 * одразу. `only` — «Мій графік»: раніше переходимо лише заради місця з нього.
 */
export function currentAirEvent(now: Ms, schedule: AirSchedule, streams: ChainIndex, only: readonly string[] | null = null): AirState {
  const slots = airSlots(schedule);
  let i = currentSlotIndex(now, slots);
  if (i !== -1 && now >= slots[i]!.midnightMs + HEADLINE_AIR_AFTER && headlineLive(slots[i + 1], streams, now, only)) i++;
  if (i === -1) {
    return { event: null, slotMidnightUtc: null, nextEvent: null, source: null, view: 'festival-over', handoverAt: null };
  }
  const slot = slots[i]!;
  const cur = pickSlotEvent(now, slot.events, schedule.countriesByIso, streams, slot.faceId)!;
  const nextSlot = slots[i + 1];
  const next = nextSlot ? pickSlotEvent(now, nextSlot.events, schedule.countriesByIso, streams, nextSlot.faceId) : null;
  return {
    event: toRuntime(now, cur.event),
    slotMidnightUtc: slot.midnightUtc,
    nextEvent: next ? toRuntime(now, next.event) : null,
    source: cur.source,
    view: cur.view,
    handoverAt: headlineLive(nextSlot, streams, now, only) ? slot.midnightMs + HEADLINE_AIR_AFTER : handoverMoment(slot.midnightMs),
  };
}
