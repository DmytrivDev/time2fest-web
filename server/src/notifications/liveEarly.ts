/**
 * SPEC-19 W49 — the early `live` item (AC-57, [А13]), application ring. On `live.changed {version, eventIds}`: for every
 * event whose MAIN source (the first of its public chain) is live now, before the event's midnight, the same
 * `live:<season>:<eventId>` item as the T−15 job is created for the subjects whose schedule holds the event and who hold
 * an active pass (the query of `live.ts`, settings gate in SQL). The key is shared, so the T−15 job adds nothing for
 * those who already have it, and a second `live.changed` of the same event adds nothing either.
 */
import { notifKeys } from '../domain/notifications/keys';
import { firstOpenSeason, type SeasonCtx } from '../domain/rights/passSeason';
import type { EventSubscriber, InternalEvent } from '../events/ports';
import { LIVE_CHANGED_TOPIC } from '../live/poller';
import type { RightsQuery } from '../rights/ports';
import { NOTIF_RETRY_DELAYS_MS, retryNotif } from './passport';
import { liveHref, notifyScheduled, type LiveCountry } from './live';
import type { NewNotif } from './ports';

export interface LiveEarlyDeps {
  db(): Promise<RightsQuery>;
  createMany(rows: readonly { subject: string; item: NewNotif }[]): Promise<number>;
  season(): SeasonCtx;
  /** The event's country ISO and effective midnight, or `null` when unknown or hidden. */
  eventOf(eventId: string): Promise<{ countryIso: string; moment: number } | null>;
  /** True when the first source of the event's public chain is live at `now`. */
  mainLive(eventId: string, now: number): Promise<boolean>;
  countryOf(iso: string, now: number): Promise<LiveCountry | undefined>;
  now(): number;
  log: { warn(fields: Record<string, unknown>): void };
  retryDelaysMs?: readonly number[];
}

export async function deliverEarlyLive(deps: LiveEarlyDeps, eventIds: readonly string[]): Promise<number> {
  const now = deps.now();
  const season = firstOpenSeason(now, deps.season());
  let created = 0;
  for (const eventId of new Set(eventIds)) {
    const ev = await deps.eventOf(eventId);
    // After the midnight there is nothing to remind of (AC-36); the T−15 job owns the rest.
    if (ev === null || now >= ev.moment) continue;
    if (!(await deps.mainLive(eventId, now))) continue;
    const iso = ev.countryIso.toUpperCase();
    const country = await deps.countryOf(iso, now);
    const flagCode = country?.flagCode || iso;
    const item: NewNotif = {
      id: notifKeys.live(season, eventId),
      kind: 'live',
      season,
      params: { eventId, flagCode, midnight: ev.moment },
      href: liveHref(country, eventId),
      createdAt: now,
      ...(flagCode ? { flag: flagCode } : {}),
    };
    created += await notifyScheduled(deps, item, eventId, season);
  }
  return created;
}

function eventIdsOf(payload: unknown): string[] | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const ids = (payload as { eventIds?: unknown }).eventIds;
  return Array.isArray(ids) ? ids.filter((e): e is string => typeof e === 'string' && e !== '') : null;
}

export function createLiveEarlySubscriber(depsOf: () => Promise<LiveEarlyDeps>): EventSubscriber {
  return {
    key: 'notif-live-early',
    topic: LIVE_CHANGED_TOPIC,
    async handle(event: InternalEvent) {
      const ids = eventIdsOf(event.payload);
      if (ids === null || ids.length === 0) return;
      let deps: LiveEarlyDeps | undefined;
      await retryNotif(
        async () => {
          deps = await depsOf();
          await deliverEarlyLive(deps, ids);
        },
        () => deps?.retryDelaysMs ?? NOTIF_RETRY_DELAYS_MS,
        (f) => {
          try {
            deps?.log.warn(f);
          } catch {
            // A logger never throws.
          }
        },
        'notif-live-early',
      );
    },
  };
}
