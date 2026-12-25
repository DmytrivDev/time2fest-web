/**
 * Режим вечірки: що показує автопілот у слоті ефіру (рішення власника 2026-12-25) — головна трансляція, далі телеканали,
 * вебкамери, Facebook (лише зі згодою) і сцена. Спершу пріоритет серед усіх подій півночі, далі — звичайний порядок ефіру
 * (обличчя поясу, популярність). Головна сторінка цим не користується.
 */
import type { Dataset, Ms, ScheduledEvent, StreamChain } from '@/lib/data/types';
import { airSlots, pickSlotEvent, type AirSchedule, type AirState } from '@/lib/engine/currentAirEvent';
import { isPlayable } from '@/lib/engine/sourceStatus';
import { partyChain, partyRankOfChain } from '@/lib/live/sourceRank';
import { toRuntime } from '@time2fest/rules/time';

type Chains = ReadonlyMap<string, StreamChain>;

export function pickPartyEvent(
  now: Ms,
  events: readonly ScheduledEvent[],
  countriesByIso: AirSchedule['countriesByIso'],
  chains: Chains,
  faceId: string | null,
  facebookConsent: boolean,
): ReturnType<typeof pickSlotEvent> {
  const ranks = new Map(events.map((e) => [e.id, partyRankOfChain(chains.get(e.id), now, facebookConsent)]));
  const best = Math.min(...ranks.values());
  const pool = events.filter((e) => ranks.get(e.id) === best);
  // Ланцюжки вже за пріоритетом і без Facebook, якого не можна показати: `pickSlotEvent` не вважає його трансляцією.
  const ranked: Chains = new Map(pool.flatMap((e) => (chains.has(e.id) ? [[e.id, partyChain(chains.get(e.id)!, now, facebookConsent)] as const] : [])));
  const pick = pickSlotEvent(now, pool, countriesByIso, ranked, faceId);
  if (!pick) return null;
  const top = ranked.get(pick.event.id)?.sources.find((s) => isPlayable(s, now));
  return { ...pick, source: top ? (chains.get(pick.event.id)?.sources.find((s) => s.id === top.id) ?? null) : null };
}

/** Ефір режиму вечірки: `ids` — «Мій графік» (поза графіком — увесь слот). */
export function partyAir(
  now: Ms,
  air: AirState,
  chains: Chains,
  data: Dataset,
  { facebookConsent, ids }: { facebookConsent: boolean; ids?: readonly string[] | null },
): AirState {
  if (!air.event) return air;
  const slots = airSlots(data);
  const i = slots.findIndex((s) => s.midnightMs === air.event!.midnightMs);
  const slot = slots[i];
  if (!slot) return air;
  const all = data.eventsBySlot.find((s) => s.midnightMs === slot.midnightMs)?.events ?? [];
  const mine = ids?.length ? all.filter((e) => ids.includes(e.id)) : [];
  const pick = pickPartyEvent(now, mine.length ? mine : slot.events, data.countriesByIso, chains, mine.length ? null : slot.faceId, facebookConsent);
  if (!pick) return air;
  const nextSlot = slots[i + 1];
  const next = nextSlot ? pickPartyEvent(now, nextSlot.events, data.countriesByIso, chains, nextSlot.faceId, facebookConsent) : null;
  return { ...air, event: toRuntime(now, pick.event), source: pick.source, view: pick.view, nextEvent: next ? toRuntime(now, next.event) : null };
}
