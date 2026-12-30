/**
 * Режим вечірки: ефір іде за програмою (`partyProgram`) - одне місце на північ. У місці - найкраща трансляція з тих, що є:
 * головна, далі телеканали, вебкамери, Facebook (лише зі згодою) і сцена (рішення власника 2026-12-25, 2026-12-30).
 */
import { currentSlotIndex, handoverMoment, toRuntime } from '@time2fest/rules/time';
import { STREAM_LEADS_MS } from '@time2fest/rules/schedule';
import type { Dataset, Ms, ScheduledEvent, StreamChain } from '@/lib/data/types';
import { pickSlotEvent, type AirState } from '@/lib/engine/currentAirEvent';
import { firstPlayableSource } from '@/lib/engine/sourceStatus';
import { HEADLINE_AIR_AFTER, headlineSource } from '@/lib/live/headline';
import { PARTY_SCENE, partyChain, partyRankOfChain } from '@/lib/live/sourceRank';
import { partyStops, type PartyStop } from './partyProgram';

type Chains = ReadonlyMap<string, StreamChain>;

/** Місце цієї півночі. */
export function pickPartyEvent(now: Ms, stop: PartyStop, chains: Chains, facebookConsent: boolean): ScheduledEvent {
  const first = stop.events[0]!;
  if (stop.events.length === 1) return first;
  const rank = (e: ScheduledEvent) => partyRankOfChain(chains.get(e.id), now, facebookConsent);
  // Обране місце стоїть у програмі, доки воно може щось показати; запасне - лише біля самої півночі, доки вона в ефірі.
  const near = now >= stop.midnightMs - STREAM_LEADS_MS.tv && now < handoverMoment(stop.midnightMs);
  if (!stop.best && (!near || rank(first) < PARTY_SCENE)) return first;
  return stop.events.reduce((a, b) => (rank(b) < rank(a) ? b : a));
}

function onAir(now: Ms, stop: PartyStop, data: Dataset, chains: Chains, facebookConsent: boolean) {
  const event = pickPartyEvent(now, stop, chains, facebookConsent);
  const chain = chains.get(event.id);
  // Ланцюжок за пріоритетом і без Facebook, якого не можна показати: `pickSlotEvent` не вважає його трансляцією.
  const ranked: Chains = chain ? new Map([[event.id, partyChain(chain, now, facebookConsent)]]) : new Map();
  const pick = pickSlotEvent(now, [event], data.countriesByIso, ranked)!;
  const top = firstPlayableSource(ranked.get(event.id), now);
  return { event, view: pick.view, source: top ? (chain?.sources.find((s) => s.id === top.id) ?? null) : null };
}

/** Ефір режиму вечірки; `ids` - «Мій графік»: лише його півночі, після останньої на екрані лишається вона. */
export function partyAir(
  now: Ms,
  air: AirState,
  chains: Chains,
  data: Dataset,
  { facebookConsent, ids }: { facebookConsent: boolean; ids?: readonly string[] | null },
): AirState {
  if (!air.event) return air;
  const stops = partyStops(data, ids);
  if (!stops.length) return air;
  let i = currentSlotIndex(now, stops);
  if (i === -1) i = stops.length - 1;
  const early = (stop: PartyStop | undefined) => {
    const e = stop && pickPartyEvent(now, stop, chains, facebookConsent);
    return !!e && !!headlineSource(e.id, chains.get(e.id), now);
  };
  if (now >= stops[i]!.midnightMs + HEADLINE_AIR_AFTER && early(stops[i + 1])) i++;
  const stop = stops[i]!;
  const next = stops[i + 1];
  const cur = onAir(now, stop, data, chains, facebookConsent);
  return {
    event: toRuntime(now, cur.event),
    slotMidnightUtc: cur.event.midnightUtc,
    nextEvent: next ? toRuntime(now, pickPartyEvent(now, next, chains, facebookConsent)) : null,
    source: cur.source,
    view: cur.view,
    handoverAt: early(next) ? stop.midnightMs + HEADLINE_AIR_AFTER : handoverMoment(stop.midnightMs),
  };
}
