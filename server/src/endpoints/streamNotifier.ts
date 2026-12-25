/**
 * The wiring of the stream notifications (SPEC-21b, `notifications/streams.ts`) over the process deps and its ticker.
 * Every process runs the ticker; the lease in the fast store lets one of them work.
 */
import { rightsDbOf } from '../auth/pool';
import { publicChains } from '../domain/live/chain';
import type { LiveCountry } from '../notifications/live';
import { createStreamNotifier, STREAM_NOTIF_TICK_MS, type StreamNotifDeps, type StreamNotifier } from '../notifications/streams';
import { startTicker, type Ticker } from '../unattended/ticker';
import { catalogViewOf } from './catalogView';
import { bootIdOf, liveOf, notificationsOf, seasonCtxOf } from './deps';
import type { Deps } from './types';

/** The catalog country of an ISO code as the notifications link to it; `undefined` when unknown. */
export async function notifCountryOf(deps: Deps, iso: string, now: number): Promise<LiveCountry | undefined> {
  const cat = await catalogViewOf(deps, now);
  const c = cat.country(iso);
  return c === undefined || c.slug === '' ? undefined : { slug: c.slug, urlSlug: c.urlSlug, mainPageSlug: c.mainPageSlug, pageSlugOf: cat.eventPageSlug, flagCode: c.flagCode || c.iso };
}

/** `overrides` is for tests (own events, chains or fast store). */
export function streamNotifierOf(deps: Deps, overrides: Partial<StreamNotifDeps> = {}): StreamNotifier {
  const live = liveOf(deps);
  return createStreamNotifier({
    db: () => rightsDbOf(deps),
    createMany: (rows) => notificationsOf(deps).service.createMany(rows),
    season: () => seasonCtxOf(deps),
    version: async () => (await live.store.state()).version,
    events: () => live.events.events(),
    async chains(events, now) {
      // The state first: what is read after it is at least as new (`live/snapshot.ts`).
      const { zoneLive } = await live.store.state();
      const sources = await live.store.sources({ eventIds: events.map((e) => e.eventId) });
      return publicChains(events, sources, { now, cfg: live.cfg, zoneLive });
    },
    countryOf: (iso, now) => notifCountryOf(deps, iso, now),
    fast: () => deps.redis,
    holderId: bootIdOf('notif-streams'),
    log: { info: (f) => deps.log.info(f) },
    ...overrides,
  });
}

/** A failing pass (database or fast store down) writes one warn line without ids; the next one repeats the work. */
export function startStreamNotifTicker(deps: Deps, intervalMs: number = STREAM_NOTIF_TICK_MS): Ticker {
  const notifier = streamNotifierOf(deps);
  return startTicker({
    tick: () => notifier.tick(deps.clock.now()),
    onError: () => deps.log.warn({ event: 'notif_streams', result: 'failed' }),
    intervalMs,
  });
}
