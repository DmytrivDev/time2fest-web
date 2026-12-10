/**
 * Subscriber registry of internal events (AC-40): sorted, unique rows, one line per domain.
 * `testOnly` rows are delivered to only in the `test` class (`startBackground`).
 */
import { processDeps } from '../adapters/processDeps';
import { createCatalogR2Subscriber } from '../catalog/copy';
import { modeStateOf } from '../chat/mode';
import { createTimePendingSubscriber, type TimePendingDeps, type TimePendingEventBase } from '../chat/timePending';
import { realClock } from '../clock';
import { rightsDbOf } from '../auth/pool';
import { catalogViewOf } from '../endpoints/catalogView';
import { chatOf, chatSystemOf, liveOf, notificationsOf, rightsOf, seasonCtxOf } from '../endpoints/deps';
import type { Deps } from '../endpoints/types';
import type { EventSubscriber, InternalEvent } from '../events/ports';
import { createLiveFanOutSubscribers } from '../live/fanout';
import { readChains } from '../live/snapshot';
import { createReplyNotifSubscriber } from '../notifications/chat';
import type { LiveCountry } from '../notifications/live';
import { countryPagePath } from '../notifications/zonePage';
import { createLiveEarlySubscriber } from '../notifications/liveEarly';
import { createPassportNotifSubscribers } from '../notifications/passport';
import { createPayNotifSubscriber } from '../notifications/payments';
import { assertRegistry } from '../platform/registry';
import { createSchedulerRecomputeSubscribers } from '../scheduler/recompute';
import { createSiteFanOutSubscribers } from '../site/fanout';
import { createRebuildSubscriber } from '../site/rebuild';
import { createClockRefreshSubscriber } from '../timekeeping/shared';
import { UNATTENDED_CHANGED_TOPIC } from '../unattended/service';

const RECORDED = Symbol.for('t2f.test.recordedEvents');

/** Events the test recorder received in this process (test class only). */
export function recordedEvents(): InternalEvent[] {
  const g = globalThis as unknown as Record<symbol, InternalEvent[] | undefined>;
  return (g[RECORDED] ??= []);
}

const testRecorder: EventSubscriber = {
  key: 'test-recorder',
  topic: '*',
  testOnly: true,
  handle(event) {
    recordedEvents().push(event);
  },
};

/** The R2 copy of the catalog (AC-72): its dependencies come from the process deps (`Deps.catalogCopy`). */
const catalogR2Copy = createCatalogR2Subscriber(async () => (await processDeps()).catalogCopy?.());

/** The clock cache of this process follows every committed clock change (SPEC-07 AC-49). */
const clockRefresh = createClockRefreshSubscriber(async () => (await processDeps()).sharedClock);

/** The scheduler's moment list follows every committed catalog change and correction (SPEC-07 AC-25, AC-74). */
const [schedulerRecomputeCatalog, schedulerRecomputePatch] = createSchedulerRecomputeSubscribers(async () => (await processDeps()).scheduler);

/** The `site` snapshot follows every committed site, catalog and correction change (SPEC-08 AC-5 … AC-7, AC-33 … AC-36). */
const [siteFanOutCatalog, siteFanOutPatch, siteFanOutSite] = createSiteFanOutSubscribers(async () => (await processDeps()).siteFanOut?.());

/** The live chains follow every committed live change and correction (SPEC-12 AC-5 … AC-7, AC-14, AC-15). */
const [liveFanOutChange, liveFanOutPatch] = createLiveFanOutSubscribers(async () => (await processDeps()).liveFanOut?.());

/** The catalog rebuild follows every committed catalog change, 150 s after the last (SPEC-08 AC-61). */
const siteRebuild = createRebuildSubscriber(async () => (await processDeps()).rebuild?.());

/** «Час уточнюється» follows every committed correction (SPEC-15 AC-37, AC-38): event bases are read at most once a minute. */
const BASES_TTL_MS = 60_000;
let timePendingDeps: Promise<TimePendingDeps> | undefined;
function processTimePendingDeps(): Promise<TimePendingDeps> {
  timePendingDeps ??= (async () => {
    const deps = await processDeps();
    // Like `registries/moments.ts`: the composition root is loaded lazily (it imports this registry).
    const [{ payloadOf }, { createPayloadCorrectionReader }] = await Promise.all([import('../container'), import('../adapters/payloadCorrections')]);
    const reader = createPayloadCorrectionReader(payloadOf(deps));
    let bases: { at: number; byId: Map<string, TimePendingEventBase> } | undefined;
    return {
      system: chatSystemOf(deps),
      now: () => deps.clock.now(),
      log: deps.log,
      async eventOf(eventId) {
        const now = realClock.now();
        if (bases === undefined || now - bases.at >= BASES_TTL_MS || !bases.byId.has(eventId)) {
          const all = await reader.allEvents();
          bases = { at: now, byId: new Map(all.map((b) => [b.eventId, { countryIso: b.countryIso, moment: b.moment }])) };
        }
        return bases.byId.get(eventId) ?? null;
      },
    };
  })();
  timePendingDeps.catch(() => {
    timePendingDeps = undefined;
  });
  return timePendingDeps;
}
const chatTimePending = createTimePendingSubscriber(processTimePendingDeps);

/**
 * The chat follows the unattended mode (SPEC-16 [П-6], [А8], AC-43, AC-44): the event's state goes to this process's
 * chat mode (an older version is ignored); the slow-mode ticker publishes the new effective values ≤ 3 s.
 */
export function createChatUnattendedSubscriber(depsOf: () => Promise<Deps>): EventSubscriber {
  return {
    key: 'chat-unattended',
    topic: UNATTENDED_CHANGED_TOPIC,
    async handle(event) {
      const state = modeStateOf(event.payload);
      if (state === null) return;
      chatOf(await depsOf()).mode.apply(state);
    },
  };
}
const chatUnattended = createChatUnattendedSubscriber(processDeps);

/** `pay` / `account` items from `payments.order-changed` (SPEC-19 W12, W18): the notifications service of the process root. */
const notifPay = createPayNotifSubscriber(async () => {
  const deps = await processDeps();
  return {
    service: notificationsOf(deps).service,
    accounts: rightsOf(deps).profiles,
    now: () => deps.clock.now(),
    alarm: { raise: (a) => deps.alarm.raise(a) },
    log: { warn: (f) => deps.log.warn(f) },
  };
});

/** The catalog country of an ISO code from the shared catalog view (`endpoints/catalogView.ts`); `undefined` when unknown. */
async function countryOfIso(iso: string, now: number): Promise<LiveCountry | undefined> {
  const cat = await catalogViewOf(await processDeps(), now);
  const c = cat.country(iso);
  return c === undefined || c.slug === '' ? undefined : { slug: c.slug, urlSlug: c.urlSlug, mainPageSlug: c.mainPageSlug, pageSlugOf: cat.eventPageSlug, flagCode: c.flagCode || c.iso };
}

/** `stamp` / `goal` / `streak` items from `passport.stamp-granted` and `passport.merged` (SPEC-19 W48). */
const [notifStamp, notifMerged] = createPassportNotifSubscribers(async () => {
  const deps = await processDeps();
  const bases = await processTimePendingDeps();
  return {
    service: notificationsOf(deps).service,
    async flagOf(eventId) {
      const ev = await bases.eventOf(eventId);
      return ev === null ? null : ((await countryOfIso(ev.countryIso, deps.clock.now()))?.flagCode ?? ev.countryIso.toUpperCase());
    },
    now: () => deps.clock.now(),
    log: { warn: (f) => deps.log.warn(f) },
  };
});

/** The `reply` item from `chat.reply` (SPEC-19 W48). */
const notifReply = createReplyNotifSubscriber(async () => {
  const deps = await processDeps();
  return {
    service: notificationsOf(deps).service,
    db: () => rightsDbOf(deps),
    season: () => seasonCtxOf(deps),
    async hrefOf(room) {
      const iso = room.startsWith('country:') ? room.slice('country:'.length) : '';
      const country = iso === '' ? undefined : await countryOfIso(iso, deps.clock.now());
      // SPEC-24 AC-20: the country's main page (`/country/<urlSlug>/<mainPageSlug>/`; base for a single zone).
      return country ? countryPagePath(country) : '/';
    },
    now: () => deps.clock.now(),
    log: { warn: (f) => deps.log.warn(f) },
  };
});

/** The early `live` item from `live.changed` (SPEC-19 W49). */
const notifLiveEarly = createLiveEarlySubscriber(async () => {
  const deps = await processDeps();
  const bases = await processTimePendingDeps();
  const live = liveOf(deps);
  return {
    db: () => rightsDbOf(deps),
    createMany: (rows) => notificationsOf(deps).service.createMany(rows),
    season: () => seasonCtxOf(deps),
    eventOf: (eventId) => bases.eventOf(eventId),
    async mainLiveOf(now) {
      const body = await readChains({ store: live.store, events: live.events, cfg: live.cfg }, now);
      const live1 = new Set(body.chains.filter((c) => c.sources[0]?.isLive === true).map((c) => c.eventId));
      return (eventId) => live1.has(eventId);
    },
    marks: () => deps.redis,
    countryOf: (iso, now) => countryOfIso(iso, now),
    now: () => deps.clock.now(),
    log: { warn: (f) => deps.log.warn(f) },
  };
});

export const subscriberRegistry: readonly EventSubscriber[] = [
  catalogR2Copy,
  chatTimePending,
  chatUnattended,
  clockRefresh,
  liveFanOutChange,
  liveFanOutPatch,
  notifLiveEarly,
  notifMerged,
  notifPay,
  notifReply,
  notifStamp,
  schedulerRecomputeCatalog,
  schedulerRecomputePatch,
  siteFanOutCatalog,
  siteFanOutPatch,
  siteFanOutSite,
  siteRebuild,
  testRecorder,
];

assertRegistry('subscribers', subscriberRegistry, (r) => r.key);
