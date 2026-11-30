/**
 * Typed getters over the ports `createDeps` builds once (`Deps.events`, `.catalogStore`, …). The fields are
 * optional on `Deps` only so that a test can build a plain `Deps`; a getter throws a clear error when the
 * deps were not built by `createDeps`. Route handlers read them from `ctx.deps`.
 */
import type { AlarmService } from '../alarms/service';
import type { AlarmStore } from '../alarms/ports';
import type { AuthWiring } from '../auth/instance';
import { presenceDbOf, rightsDbOf } from '../auth/pool';
import { seasonKeyOfEnd, type SeasonCtx } from '../domain/rights/passSeason';
import { createBanMarks } from '../rights/banMarks';
import { createBanService, type BanService } from '../rights/bans';
import { publishSessionEvent } from '../auth/events';
import { publishPassEvent, publishProfileEvent } from '../rights/events';
import type { RightsLinkPorts } from '../rights/links';
import { createPassService, type PassService } from '../rights/passes';
import { createScheduleService, type ScheduleService } from '../rights/schedule';
import { scheduleCatalogFrom } from '../domain/rights/schedule';
import type { ScheduleCatalog } from '@time2fest/rules/schedule';
import { createProfileService, type CatalogRefs, type ProfileService } from '../rights/profiles';
import type { CatalogStore } from '../catalog/ports';
import type { CorrectionDeps } from '../corrections/service';
import type { ReadinessProbe } from '../health/ports';
import type { MailService } from '../mail/ports';
import type { ChannelPublisher, SubjectInvalidator } from '../realtime/ports';
import type { SubjectResolver } from '../realtime/ports';
import type { UnattendedDeps } from '../unattended/service';
import type { Deps, EventPorts, LiveWiring, ModerationDeps, SiteWiring } from './types';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { presenceCatalogOf } from '../domain/presence/eventValidity';
import { createBeatService, type BeatService, type PresenceCatalogView } from '../presence/beats';
import { faultyFastStore, presenceFaults } from '../presence/faults';
import { createNodeIntake, createWindowIntake, type NodeIntake, type WindowIntake } from '../presence/intake';
import { createMomentBook, createSqlMomentStore, type MomentBook } from '../presence/moments';
import { createProofWriter, createSqlProofStore, type ProofWriter } from '../presence/proofs';
import { createDowntimeNotifier, createDowntimeService, createSqlDowntimeStore, PRESENCE_DOWNTIME_TOPIC, type DowntimeService } from '../presence/downtime';
import { createFinaliser, createSqlHealthStore, type Finaliser } from '../presence/health';
import { createSampler, createSqlSampleStore, type Sampler } from '../presence/samples';
import { createSubjectAges, type SubjectAges } from '../presence/subjectAges';
import { createSqlStampStore, createStampService, type StampService } from '../presence/stamps';
import { createAchievementService, createSqlAchievementStore, type AchievementLookups } from '../presence/achievements';
import { createGrantEvents } from '../presence/events';
import type { PresenceLinkPorts } from '../presence/links';
import { createAuthorIds, type AuthorIds } from '../presence/authorIds';
import { createAuthorPathService, type AuthorPathService } from '../presence/authorPath';
import { stampCatalogOf, type StampCatalog } from '../domain/passport/stampView';
import { parseChatConfig, type ChatConfig } from '../domain/chat/config';
import type { RightsDb } from '../rights/ports';
import type { AiStatePort, QueueStore, ReactionStore, RoomSettingsStore } from '../chat/ports';
import { createChatSlowMode, type ChatSlowMode } from '../chat/slowMode';
import {
  createSqlHoldStore,
  createSqlMessageStore,
  createSqlQueueStore,
  createSqlReactionStore,
  createSqlRoomSettingsStore,
  type ChatHoldStore,
  type ChatMessageStore,
} from '../chat/store';
import { createChatHold, type ChatHold } from '../chat/hold';
import { createChatQueue, type ChatQueue } from '../chat/queue';
import { chatThresholds, createChatMode, type ChatMode } from '../chat/mode';
import type { Outcome } from '../domain/moderation/verdict';
import { createPayloadChatModerationSettings, type ChatModerationSettingsSource } from '../adapters/payloadChatModerationSettings';
import { DEFAULT_CHAT_MODERATION } from '../domain/chat/moderationSettings';
import { fallbackVerdict } from '@time2fest/rules/text/fallback';
import type { Payload } from 'payload';
import { createChatPublisher, type ChatPublisher } from '../chat/publisher';
import { createChatUpdates, type ChatUpdates } from '../chat/updates';
import { chatFaults, faultyChatDb, type ChatFaultSwitch } from '../chat/faults';
import { createChatSystem, type ChatSystem } from '../chat/system';
import { runObservers, type ChatObserver, type ChatObserverCtx } from '../chat/observers';
import { chatObserversFor } from '../registries/chatObservers';
import { processSingleton } from '../platform/singleton';
import { createPaymentsService, type PaymentsService, type PaymentsServiceDeps } from '../payments/service';
import { creemFromEnv } from '../payments/fromEnv';
import { publishOrder } from '../payments/publish';
import { createProcessor, type Processor } from '../payments/process';
import { createPaymentsRunner, inboxRetryJob, type PaymentsRunner } from '../payments/runner';
import { createRefunds, refundRetryJob, type PaymentsMailPort, type Refunds } from '../payments/refunds';
import { consentMailRetryJob, createConsentMail, type ConsentMail } from '../payments/consentMail';
import type { CreemPort } from '../payments/ports';
import { CAP_PAY_ACTOR, createAutopause, type Autopause } from '../payments/health';
import { createCardTesting, type CardTesting } from '../payments/cardTesting';
import { expireJob } from '../payments/expire';
import { createReconcile, type Reconcile } from '../payments/reconcile';
import { toggle as toggleSite } from '../site/service';

function built<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`deps: ${name} missing (deps not built by createDeps)`);
  return value;
}

/** The internal-events ports (AC-40 … AC-42). */
export const eventsOf = (deps: Deps): EventPorts => built(deps.events, 'events');
/** The alarm store (AC-37 … AC-39). */
export const alarmStoreOf = (deps: Deps): AlarmStore => built(deps.alarmStore, 'alarmStore');
/** The alarm use cases over `alarmStoreOf`. */
export const alarmServiceOf = (deps: Deps): AlarmService => built(deps.alarmService, 'alarmService');
/** The catalog read port (AC-63). */
export const catalogStoreOf = (deps: Deps): CatalogStore => built(deps.catalogStore, 'catalogStore');
/** The correction service dependencies (AC-53 … AC-62). */
export const correctionsOf = (deps: Deps): CorrectionDeps => built(deps.corrections, 'corrections');
/** The realtime ports (SPEC-06): signer, random source, channel prefix. */
export const realtimeOf = (deps: Deps): NonNullable<Deps['realtime']> => built(deps.realtime, 'realtime');
/** The publish port (C4); absent without `T2F_CENTRIFUGO_URL` and `T2F_CENTRIFUGO_API_KEY`. */
export const publisherOf = (deps: Deps): ChannelPublisher => built(deps.realtime?.publisher, 'realtime publisher');
/** `invalidateSubject` (C6); absent without `T2F_CENTRIFUGO_URL` and `T2F_CENTRIFUGO_API_KEY`. */
export const invalidatorOf = (deps: Deps): SubjectInvalidator => built(deps.realtime?.invalidator, 'realtime invalidator');
/** Who a realtime token is for (C5). */
export const subjectsOf = (deps: Deps): SubjectResolver => built(deps.subjects, 'subjects');
/** The unattended-mode service dependencies (AC-31 … AC-36). */
export const unattendedDepsOf = (deps: Deps): UnattendedDeps => built(deps.unattended, 'unattended');
/** The readiness probe of `GET /api/health` (SPEC-13a AC-5/AC-6). */
export const readinessOf = (deps: Deps): ReadinessProbe => built(deps.readiness, 'readiness');
/** Text moderation and AI (SPEC-09): verdict, translation, provider layer, spend counter, settings. */
export const moderationOf = (deps: Deps): ModerationDeps => built(deps.moderation, 'moderation');
/** The site state service and snapshot readers (SPEC-08). */
export const siteOf = (deps: Deps): SiteWiring => built(deps.site, 'site');
/** The live air (SPEC-12): stores, lease, configuration, the status source when configured. */
export const liveOf = (deps: Deps): LiveWiring => built(deps.live, 'live');
/** Sign-in (SPEC-10): the lazy Better Auth instance and its session rules. */
export const authOf = (deps: Deps): AuthWiring => built(deps.auth, 'auth');
/** Mail (SPEC-10): primary SMTP with the fallback, day counters and alarms; absent without `SMTP_HOST`. */
export const mailOf = (deps: Deps): MailService => built(deps.mail, 'mail');

/** The rights services (SPEC-11): built lazily per `deps` over Better Auth's pool, the season clock and the events. */
export interface RightsServices {
  passes: PassService;
  bans: BanService;
  profiles: ProfileService;
  schedule: ScheduleService;
}
const rightsCache = processSingleton('deps.rights', () => new WeakMap<Deps, RightsServices>());

/** The season of the passes: the current key from the season end (`T2F_SEASON_END`, `2027-01-15` → `2026-27`). */
export function seasonCtxOf(deps: Deps): SeasonCtx {
  const end = authOf(deps).seasonEnd;
  return { currentKey: seasonKeyOfEnd(end), currentEndMs: end };
}

const REFS_TTL_MS = 30_000;
const refsCache = processSingleton('deps.catalogRefs', () => new WeakMap<Deps, { at: number; refs: CatalogRefs }>());

/** Country ISOs and zone ids of the stored catalog, read at most every 30 s per `deps` (profile validation). */
async function catalogRefsOf(deps: Deps): Promise<CatalogRefs> {
  const hit = refsCache.get(deps);
  const now = deps.clock.now();
  if (hit !== undefined && now - hit.at < REFS_TTL_MS && now >= hit.at) return hit.refs;
  const stored = await catalogStoreOf(deps).read();
  const str = (v: unknown): string[] => (typeof v === 'string' ? [v] : []);
  const refs: CatalogRefs = {
    countryIsos: new Set(stored.countries.flatMap((c) => str(c.iso))),
    zoneIds: new Set(stored.zones.flatMap((z) => str(z.zoneId))),
  };
  refsCache.set(deps, { at: now, refs });
  return refs;
}

const scheduleCatCache = processSingleton('deps.scheduleCatalog', () => new WeakMap<Deps, { at: number; cat: ScheduleCatalog }>());

/** The schedule rule's catalog (SPEC-11 W23), rebuilt from the stored catalog at most every 30 s per `deps`. */
async function scheduleCatalogOf(deps: Deps): Promise<ScheduleCatalog> {
  const hit = scheduleCatCache.get(deps);
  const now = deps.clock.now();
  if (hit !== undefined && now - hit.at < REFS_TTL_MS && now >= hit.at) return hit.cat;
  const cat = scheduleCatalogFrom(await catalogStoreOf(deps).read());
  scheduleCatCache.set(deps, { at: now, cat });
  return cat;
}

/** The ports of the guest-merge rows (`rights/links.ts`, A3). */
export function rightsLinkPortsOf(deps: Deps): RightsLinkPorts {
  const rights = rightsOf(deps);
  return {
    db: () => rightsDbOf(deps),
    bans: rights.bans,
    passes: rights.passes,
    catalog: () => catalogStoreOf(deps).read(),
    publishProfile: (subject) => publishProfileEvent(deps, subject),
  };
}

/** The ports of the guest-merge row `stamps` (`presence/links.ts`, SPEC-14 W31). */
export function presenceLinkPortsOf(deps: Deps): PresenceLinkPorts {
  const presence = presenceOf(deps);
  return {
    db: () => rightsDbOf(deps),
    now: () => deps.clock.now(),
    season: (now) => presence.season(now),
    snapshot: (subject, now) => presence.stamps.list(subject, now),
    channel: () => deps.realtime?.publisher,
    internal: () => deps.events?.publisher,
    log: { warn: (f) => deps.log.warn(f) },
  };
}

/** Passes, bans, profiles (SPEC-11 [П-2]); "now" is the server's season clock `deps.clock`. */
export function rightsOf(deps: Deps): RightsServices {
  let built = rightsCache.get(deps);
  if (built === undefined) {
    built = {
      passes: createPassService({
        db: () => rightsDbOf(deps),
        now: () => deps.clock.now(),
        season: () => seasonCtxOf(deps),
        publish: (db, targets, reason) =>
          publishPassEvent({ session: (id, r) => publishSessionEvent(deps, id, r), log: deps.log }, db, targets, reason),
      }),
      bans: createBanService({
        db: () => rightsDbOf(deps),
        // Read on each call: a test may swap `deps.redis`.
        marks: createBanMarks(() => deps.redis),
        alarm: { raise: (a) => deps.alarm.raise(a) },
        now: () => deps.clock.now(),
      }),
      profiles: createProfileService({
        db: () => rightsDbOf(deps),
        verdict: () => moderationOf(deps).verdict,
        refs: () => catalogRefsOf(deps),
        publish: (subject) => publishProfileEvent(deps, subject),
      }),
      schedule: createScheduleService({
        db: () => rightsDbOf(deps),
        hasPass: (subject, device) => built!.passes.hasPass(subject, device),
        catalog: () => scheduleCatalogOf(deps),
        publish: (subject) => publishProfileEvent(deps, subject),
      }),
    };
    rightsCache.set(deps, built);
  }
  return built;
}

/**
 * The presence services (SPEC-14 [П-2], [П-3]): built lazily per `deps` over the rights pool, the fast store (read on
 * each call: a test may swap `deps.redis`; the `presence-fault` switch gates it), the alarm port and the server clock.
 * One node intake and one node id per `deps` — the sampler, the finaliser and the downtime records (P6) share them.
 */
export interface PresenceServices {
  beats: BeatService;
  proofs: ProofWriter;
  moments: MomentBook;
  intake: NodeIntake;
  windows: WindowIntake;
  /** `users.created_at` cache of the established-subject rule (S14-01, S14-10); primed by the session fast path. */
  subjectAges: SubjectAges;
  /** The presence view of the catalog, rebuilt at most every 30 s per `deps`. */
  catalog(now: number): Promise<PresenceCatalogView>;
  /** The intake sampler of this node (ticked by the background job of a server process, or the `presence-tick` door). */
  sampler: Sampler;
  /** Window finalisation of the health log. */
  finaliser: Finaliser;
  /** Manual and edge-region downtime records. */
  downtimes: DowntimeService;
  /** Stamp claims and the passport list (P8). */
  stamps: StampService;
  /** The current season key and the achievement lookups of the catalog (30 s cache; the guest merge, P10). */
  season(now: number): Promise<{ key: string | null; lookups: AchievementLookups }>;
  /** Drops the catalog and moment caches (tests, the worktree reset). */
  clear(): void;
  nodeId: string;
}
/** One per process (P4b): the beat routes and the sampler ticker (instrumentation chunk) must share one node intake. */
const presenceCache = processSingleton('deps.presence', () => new WeakMap<Deps, PresenceServices>());

/** Presence events of the current season: stored catalog rows joined with the live air's patched moments. */
async function readPresenceCatalog(deps: Deps): Promise<{ view: PresenceCatalogView; stamps: StampCatalog; lookups: AchievementLookups }> {
  const [stored, live] = await Promise.all([catalogStoreOf(deps).read(), liveOf(deps).events.events()]);
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const countryOf = new Map(stored.events.map((e) => [str(e.eventId), str(e.countryIso)]));
  const patched = live.map((e) => ({ eventId: e.eventId, countryIso: countryOf.get(e.eventId) ?? '', zoneId: e.zoneId, moment: e.moment, hidden: e.hidden }));
  const zoneOfEvent = new Map(stored.events.map((e) => [str(e.eventId), str(e.zoneId)]));
  const zoneOrder = new Map(stored.zones.filter((z) => Number.isFinite(Number(z.order))).map((z) => [str(z.zoneId), Number(z.order)]));
  const zones = stored.zones.map((z) => ({ midnightMs: Date.parse(str(z.midnightUtc)) })).filter((z) => Number.isFinite(z.midnightMs));
  return {
    view: { catalog: presenceCatalogOf(stored.season?.key ?? null, stored.events, patched), zones: { zones } },
    stamps: stampCatalogOf(stored),
    lookups: {
      zoneOf: (id) => zoneOfEvent.get(id) ?? '',
      countryOf: (id) => countryOf.get(id) ?? '',
      orderOf: (zoneId) => zoneOrder.get(zoneId) ?? NaN,
    },
  };
}

/**
 * Per-boot part of the presence node id (W3): a crash and restart with the same hostname and pid (containers) is a new
 * node, so its lost in-memory counts show as a `sample-gap` of the old node instead of being silently continued.
 */
const PRESENCE_BOOT_ID = bootIdOf('presence');

/**
 * One id per process, not per module copy: a Next build can load this module once per bundle (the instrumentation
 * chunk that starts the sampler ticker, the route chunk that serves the `presence-tick` door), and two ids would make
 * two nodes in one process — the sparse one reads as a `sample-gap` and no window is ever `healthy`.
 */
export function bootIdOf(kind: string): string {
  return processSingleton(`bootId.${kind}`, () => randomUUID());
}

/**
 * The deps a test dispatcher derives with `Object.create(deps, …)` (doors' subject resolver) share the base's
 * presence services: the routes, the sampler and the doors must see one node intake.
 */
function presenceRootOf(deps: Deps): Deps {
  let root = deps;
  for (;;) {
    const proto: unknown = Object.getPrototypeOf(root);
    if (typeof proto === 'object' && proto !== null && Object.prototype.hasOwnProperty.call(proto, 'env')) root = proto as Deps;
    else return root;
  }
}

export function presenceOf(served: Deps): PresenceServices {
  const deps = presenceRootOf(served);
  let built = presenceCache.get(deps);
  if (built === undefined) {
    // S14-03: presence reads and writes run on their own small pool with connect / statement timeouts.
    const db = () => presenceDbOf(deps);
    const fast = () => faultyFastStore(deps.redis, presenceFaults);
    const intake = createNodeIntake();
    const windows = createWindowIntake(fast);
    const moments = createMomentBook({ db, store: createSqlMomentStore() });
    const nodeId = `${hostname()}:${process.pid}:${PRESENCE_BOOT_ID}`;
    const proofs = createProofWriter({
      db,
      fast,
      store: createSqlProofStore(),
      alarm: { raise: (a) => deps.alarm.raise(a) },
      clock: { now: () => deps.clock.now() },
      intake,
      nodeId,
    });
    let cat: { at: number; view: PresenceCatalogView; stamps: StampCatalog; lookups: AchievementLookups } | undefined;
    // One rebuild at a time: under load the beats that find the cache stale share it (no read stampede).
    let reading: Promise<NonNullable<typeof cat>> | undefined;
    const readCatalog = async (now: number) => {
      if (cat !== undefined && now - cat.at < REFS_TTL_MS && now >= cat.at) return cat;
      reading ??= readPresenceCatalog(deps)
        .then((v) => (cat = { at: now, ...v }))
        .finally(() => {
          reading = undefined;
        });
      return reading;
    };
    const catalog = async (now: number): Promise<PresenceCatalogView> => (await readCatalog(now)).view;
    const alarm = { raise: (a: Parameters<Deps['alarm']['raise']>[0]) => deps.alarm.raise(a) };
    const notifier = createDowntimeNotifier({
      alarm,
      publish: async (payload) => {
        // No open transaction: the event gets its own (the records live on the rights pool, not Payload's).
        await deps.events?.publisher.publish({}, PRESENCE_DOWNTIME_TOPIC, payload);
      },
    });
    const stampStore = createSqlStampStore();
    const achievements = createAchievementService({ store: createSqlAchievementStore(), stamps: (q, subject, season) => stampStore.listForSubject(q, subject, season) });
    const grantEvents = createGrantEvents({
      channel: () => deps.realtime?.publisher,
      internal: () => deps.events?.publisher,
      log: { warn: (f) => deps.log.warn(f) },
    });
    const downtimeStore = createSqlDowntimeStore();
    const downtimes = createDowntimeService({ db, store: downtimeStore, catalog, notifier });
    const sampleStore = createSqlSampleStore();
    const healthStore = createSqlHealthStore();
    const subjectAges = createSubjectAges({ db });
    built = {
      beats: createBeatService({ catalog, moments, proofs, windows, intake, subjectCreatedAt: (id) => subjectAges.createdAt(id) }),
      proofs,
      moments,
      intake,
      windows,
      subjectAges,
      catalog,
      sampler: createSampler({ db, fast, store: sampleStore, intake, nodeId, alarm }),
      finaliser: createFinaliser({ db, store: healthStore, samples: sampleStore, downtimeStore, downtimes, windows, catalog, notifier, alarm, nodeId }),
      downtimes,
      stamps: createStampService({
        db,
        catalog,
        stampCatalog: async (now) => (await readCatalog(now)).stamps,
        moments,
        proofs: createSqlProofStore(),
        health: healthStore,
        downtimes: downtimeStore,
        store: stampStore,
        evidence: windows,
        // Consequences of a fresh stamp (AC-39 .. AC-41): achievements first, then the events with the new keys.
        onGranted: async (granted) => {
          let newKeys: string[] = [];
          try {
            newKeys = await achievements.grant(await db(), {
              subjectId: granted.subjectId,
              season: granted.season,
              now: granted.issuedAt,
              lookups: (await readCatalog(granted.issuedAt)).lookups,
            });
          } catch {
            // A failed achievement write never undoes the stamp; the next grant catches the keys up.
          }
          await grantEvents.stampGranted(granted, newKeys);
        },
      }),
      season: async (now) => {
        const c = await readCatalog(now);
        return { key: c.view.catalog.season, lookups: c.lookups };
      },
      clear() {
        cat = undefined;
        reading = undefined;
        moments.clear();
      },
      nodeId,
    };
    presenceCache.set(deps, built);
  }
  return built;
}

const authorServices = processSingleton('deps.authors', () => new WeakMap<Deps, { ids: AuthorIds; path: AuthorPathService }>());

function authorServicesOf(served: Deps) {
  const deps = presenceRootOf(served);
  let built = authorServices.get(deps);
  if (built === undefined) {
    const db = () => rightsDbOf(deps);
    const ids = createAuthorIds({ db });
    const rights = rightsOf(deps);
    const presence = presenceOf(deps);
    built = {
      ids,
      path: createAuthorPathService({
        db,
        authorIds: ids,
        passes: rights.passes,
        bans: rights.bans,
        catalog: (now) => presence.catalog(now),
        stampedEventIds: async (subject, now) => (await presence.stamps.list(subject, now)).map((s) => s.eventId),
      }),
    };
    authorServices.set(deps, built);
  }
  return built;
}

/** Opaque author ids of the chat (SPEC-14 [П-9]): `authorIdOf` / `subjectOfAuthor` for SPEC-15. */
export const authorIdsOf = (deps: Deps): AuthorIds => authorServicesOf(deps).ids;

/** The author path of the chat card (SPEC-14 [А14]). */
export const authorPathOf = (deps: Deps): AuthorPathService => authorServicesOf(deps).path;

/** The chat services (SPEC-15 [П-2]): stores, publisher, aggregated updates, observers, faults; later phases add more. */
export interface ChatServices {
  config: ChatConfig;
  /** The rights pool with the chat's `dbWrite` fault applied. */
  db: () => Promise<RightsDb>;
  messages: ChatMessageStore;
  reactions: ReactionStore;
  settings: RoomSettingsStore;
  publisher: ChatPublisher;
  updates: ChatUpdates;
  faults: ChatFaultSwitch;
  observers: readonly ChatObserver[];
  observerCtx(now: number): ChatObserverCtx;
  /** One chat tick (the 250 ms ticker): aggregated updates, then the observers' `tick`. */
  tick(now: number): Promise<void>;
  /** The `chat-flush` door: one tick now, the observers' `flush`, then waits for `published_at` writes. */
  flushNow(): Promise<void>;
  /** SPEC-16: held rows (conditional decisions), the owner queue, the hold pipeline, the unattended mode port. */
  holds: ChatHoldStore;
  queue: QueueStore;
  hold: ChatHold;
  /** SPEC-16 [П-7]: the owner queue (list, restore / hide / dismiss, the night hide of P7). */
  ownerQueue: ChatQueue;
  mode: ChatMode;
  /** The chat moderation settings (AC-25); a test may replace `read`. */
  moderationSettings: ChatModerationSettingsSource;
  /** SPEC-16 [П-5]: the moderation task state as chat sees it (`fallback` → fallback slow mode, filter-only holds). */
  ai: ChatAiState;
  /** SPEC-16 [П-5]: the effective slow mode of the rooms and its 1 s ticker pass. */
  slowMode: ChatSlowMode;
  /**
   * SPEC-16 [П-4], AC-43, [А11]: the chat message verdict — the unattended thresholds while that mode is on, the stored
   * day pair otherwise. The one rule for the hold pipeline, send and the translation output check (A16-05).
   */
  verdict(text: string): Promise<Outcome>;
}

/** The AI state port of the chat; a test may `override` it (the harness has no provider layer it controls). */
export interface ChatAiState extends AiStatePort {
  override(fallback: (() => boolean) | null): void;
}

/** `fallback()` = the moderation task of `deps`'s provider layer is in state `fallback`; no moderation wiring → false. */
function chatAiStateOf(deps: Deps): ChatAiState {
  let override: (() => boolean) | null = null;
  return {
    fallback() {
      if (override !== null) return override();
      if (deps.moderation === undefined) return false;
      return deps.moderation.layer.state('moderation').state === 'fallback';
    },
    override(next) {
      override = next;
    },
  };
}

/** The stored unattended mode of `deps` as the chat reads it ([П-6], AC-45); no unattended wiring → off. */
function unattendedSourceOf(deps: Deps): () => Promise<{ on: boolean; version: number }> {
  return async () => {
    if (deps.unattended === undefined) return { on: false, version: 0 };
    const store = deps.unattended.store;
    const state = await store.inTransaction(null, (t) => store.state(t));
    return { on: state.on, version: state.version };
  };
}

/**
 * One per process (P4b): the react route marks dirty ids, publishes and starts hold timers on the same chat services
 * the 250 ms ticker and the hold sweeper (instrumentation chunk) tick — otherwise the ticker never sees the marks.
 */
const chatCache = processSingleton('deps.chat', () => new WeakMap<Deps, ChatServices>());
/** One id per process, like the presence node (bf814488): the route chunk and the ticker chunk are one chat node. */
export const CHAT_BOOT_ID = bootIdOf('chat');
const PAYLOAD_KEY = Symbol.for('t2f.payload');

/** The chat moderation settings source of `deps`: the Payload global, or the defaults when deps carry no Payload. */
function chatModerationSettingsOf(deps: Deps): ChatModerationSettingsSource {
  const payload = (deps as unknown as Record<symbol, (() => Promise<Payload>) | undefined>)[PAYLOAD_KEY];
  if (payload === undefined) return { read: async () => DEFAULT_CHAT_MODERATION };
  return createPayloadChatModerationSettings({ payload, clock: { now: () => deps.clock.now() } });
}

/**
 * The chat services of `deps`, built once per root deps (door deps made with `Object.create` share them, like
 * presence). Refuses an invalid `T2F_CHAT_CONFIG` naming the field (AC-55).
 */
export function chatOf(served: Deps): ChatServices {
  const deps = presenceRootOf(served);
  let built = chatCache.get(deps);
  if (built === undefined) {
    const parsed = parseChatConfig(deps.env.vars.T2F_CHAT_CONFIG as string | undefined);
    if (!parsed.ok) throw new Error(`env: invalid ${parsed.failing.join(', ')}`);
    const faults = chatFaults;
    const db = async () => faultyChatDb(await rightsDbOf(deps), faults);
    const messages = createSqlMessageStore();
    const reactions = createSqlReactionStore();
    const publisher = createChatPublisher({
      channel: () => deps.realtime?.publisher,
      db,
      messages,
      alarm: { raise: (a) => deps.alarm.raise(a) },
      clock: { now: () => deps.clock.now() },
      log: deps.log,
      faults,
    });
    const updates = createChatUpdates({
      db,
      messages,
      reactions,
      publisher,
      fast: () => deps.redis,
      clock: { now: () => deps.clock.now() },
      nodeId: `${hostname()}:${process.pid}:${CHAT_BOOT_ID}`,
    });
    const observers = chatObserversFor(deps, parsed.config);
    const observerCtx = (now: number): ChatObserverCtx => ({ now, fast: () => deps.redis, db, messages, system: () => chatSystemOf(deps) });
    const holds = createSqlHoldStore();
    const queue = createSqlQueueStore();
    const mode = createChatMode(unattendedSourceOf(deps));
    const ai = chatAiStateOf(deps);
    // Reads `moderationOf(deps)` on every call: a test may swap the moderation deps after the build.
    async function verdict(text: string): Promise<Outcome> {
      const mod = moderationOf(deps);
      const thresholds = chatThresholds(mode, mod.spend.settings());
      return (await mod.verdict.verdict({ kind: 'message', text, ...(thresholds ? { thresholds } : {}) })).outcome;
    }
    const settings = createSqlRoomSettingsStore();
    const moderationSettings = chatModerationSettingsOf(deps);
    const hold = createChatHold({
      db,
      holds,
      queue,
      publisher,
      observers,
      observerCtx,
      events: { internal: () => (deps.events === undefined ? undefined : eventsOf(deps).publisher), log: deps.log },
      verdict,
      fallback: (text) => fallbackVerdict('message', text),
      fallbackNow: () => ai.fallback(),
      clock: { now: () => deps.clock.now() },
      alarm: { raise: (a) => deps.alarm.raise(a) },
      log: deps.log,
      // Read on each pass: a test may replace the moderation settings source after the build.
      reviewHoldMinutes: async () => (await services.moderationSettings.read()).reviewHoldMinutes,
    });
    const ownerQueue = createChatQueue({ db, queue, messages, holds, hold, publisher, clock: { now: () => deps.clock.now() }, log: deps.log });
    const services: ChatServices = {
      config: parsed.config,
      db,
      messages,
      reactions,
      settings,
      publisher,
      updates,
      faults,
      observers,
      observerCtx,
      async tick(now) {
        try {
          await updates.tick(now);
        } finally {
          await runObservers(observers, (o) => o.tick?.(now, observerCtx(now)));
        }
      },
      holds,
      queue,
      hold,
      ownerQueue,
      mode,
      moderationSettings,
      ai,
      verdict,
      slowMode: createChatSlowMode({
        db,
        fast: () => deps.redis,
        memory: deps.memory,
        settings,
        defaultSeconds: parsed.config.slowModeSeconds,
        // Read on each call: a test may replace the moderation settings source after the build.
        moderation: () => services.moderationSettings.read(),
        ai,
        mode,
        publisher,
        clock: { now: () => deps.clock.now() },
        log: deps.log,
      }),
      async flushNow() {
        const now = deps.clock.now();
        await hold.settled();
        await publisher.settled();
        await updates.tick(now);
        await runObservers(observers, (o) => o.flush?.(now, observerCtx(now)));
        await publisher.settled();
      },
    };
    built = services;
    chatCache.set(deps, built);
  }
  return built;
}

const chatSystemCache = processSingleton('deps.chatSystem', () => new WeakMap<ChatServices, ChatSystem>());

/** The system-message interface over `chatOf(deps)` (SPEC-15 [П-7]): one per chat services object. */
export function chatSystemOf(served: Deps): ChatSystem {
  const chat = chatOf(served);
  let system = chatSystemCache.get(chat);
  if (system === undefined) {
    system = createChatSystem({ db: chat.db, messages: chat.messages, publisher: chat.publisher, alarm: { raise: (a) => served.alarm.raise(a) } });
    chatSystemCache.set(chat, system);
  }
  return system;
}

const creemCache = processSingleton('deps.creem', () => new WeakMap<Deps, { client: CreemPort | undefined; base: string | null }>());
/** The Creem base set by the `payments-config` test door (SPEC-17 W32); honoured in the `test` class only. */
const creemTestBase = processSingleton('deps.creemTestBase', () => ({ base: null as string | null }));

/** Points every Creem client of this process at `base` (a loopback fake; `null` = back to the env). `test` class doors only. */
export function setCreemTestBase(base: string | null): void {
  creemTestBase.base = base;
}

export function creemTestBaseOf(): string | null {
  return creemTestBase.base;
}
const paymentsCache = processSingleton('deps.payments', () => new WeakMap<Deps, PaymentsService>());
const runnerCache = processSingleton('deps.paymentsRunner', () => new WeakMap<Deps, PaymentsRunner>());
const processorCache = processSingleton('deps.paymentsProcessor', () => new WeakMap<Deps, Processor>());
const autopauseCache = processSingleton('deps.paymentsAutopause', () => new WeakMap<Deps, Autopause>());

/** The Creem client of `deps` (SPEC-17 [А1]): the mode's key and `CREEM_API_BASE` (test class only) from the env; built once. */
export function creemOf(deps: Deps): CreemPort | undefined {
  let hit = creemCache.get(deps);
  const base = deps.env.class === 'test' ? creemTestBase.base : null;
  if (hit === undefined || hit.base !== base) {
    const mode = deps.env.vars.CREEM_MODE === 'live' ? 'live' : 'test';
    const vars = base === null ? deps.env.vars : { ...deps.env.vars, CREEM_API_BASE: base };
    hit = { client: creemFromEnv(vars, mode, autopauseOf(deps).onOutcome), base };
    creemCache.set(deps, hit);
  }
  return hit.client;
}

/** The ports of the payments service over `deps` (SPEC-17 W11): the rights pool, the server clock, the site record. */
export function paymentsDepsOf(deps: Deps): PaymentsServiceDeps {
  const saleEnd = Date.parse(String(deps.env.vars.T2F_PASS_SALE_END ?? '2027-01-01T14:00:00Z'));
  return {
    db: () => rightsDbOf(deps),
    now: () => deps.clock.now(),
    creem: () => creemOf(deps),
    site: () => siteOf(deps).store.read(),
    saleEnd: () => saleEnd,
    passes: {
      passOwnedByEmail: (email) => rightsOf(deps).passes.passOwnedByEmail(email),
      view: (input) => rightsOf(deps).passes.view(input),
    },
    cardTesting: cardTestingOf(deps),
    publish: (accountId, order) => publishOrder({ publisher: () => deps.realtime?.publisher, log: deps.log }, accountId, order),
    newId: () => randomUUID(),
    log: { warn: (f) => deps.log.warn(f) },
  };
}

/**
 * The Creem failure window and the payments autopause of `deps` (SPEC-17 W25, [П-8]): the client's `onOutcome`, the
 * `health` job; state in the fast store (all nodes), the pause through CAP-SITE as CAP-PAY. Built once per deps.
 */
export function autopauseOf(deps: Deps): Autopause {
  let built = autopauseCache.get(deps);
  if (built === undefined) {
    const productId = typeof deps.env.vars.CREEM_PRODUCT_PASS_ID === 'string' ? deps.env.vars.CREEM_PRODUCT_PASS_ID : undefined;
    built = createAutopause({
      fast: () => deps.redis,
      now: () => deps.clock.now(),
      site: () => siteOf(deps).store.read(),
      toggle: (value, reason) => toggleSite(siteOf(deps), null, CAP_PAY_ACTOR, { key: 'payments', value, reason }, 'auto'),
      creem: () => creemOf(deps),
      productId: () => productId,
      alarm: { raise: (a) => deps.alarm.raise(a) },
      log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
    });
    autopauseCache.set(deps, built);
  }
  return built;
}

/** The card-testing guard of `deps` (SPEC-17 W26, [П-9]); stateless (the fast store holds the windows). */
export function cardTestingOf(deps: Deps): CardTesting {
  return createCardTesting({
    fast: () => deps.redis,
    memory: () => deps.memory,
    db: () => rightsDbOf(deps),
    passes: { view: (input) => rightsOf(deps).passes.view(input) },
    alarm: { raise: (a) => deps.alarm.raise(a) },
    log: { info: (f) => deps.log.info(f) },
  });
}

/** The reconciliation with Creem of `deps` (SPEC-17 W29, AC-39); stateless (the last run lives in the fast store). */
export function reconcileOf(deps: Deps): Reconcile {
  return createReconcile({
    db: () => rightsDbOf(deps),
    creem: () => creemOf(deps),
    fast: () => deps.redis,
    alarm: { raise: (a) => deps.alarm.raise(a) },
    log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
  });
}

/** The payments service of `deps` (built once per deps). */
export function paymentsOf(deps: Deps): PaymentsService {
  let built = paymentsCache.get(deps);
  if (built === undefined) {
    built = createPaymentsService(paymentsDepsOf(deps));
    paymentsCache.set(deps, built);
  }
  return built;
}

/** The mail side of the payments mails (SPEC-17 W21, W54): read at send time (a test may swap `deps.mail`). */
function paymentsMailOf(deps: Deps): PaymentsMailPort {
  return { service: () => deps.mail, from: () => String(deps.env.vars.T2F_MAIL_FROM ?? 'Time2Fest <code@mail.time2fest.com>') };
}

/** Auto-refunds of `deps` (SPEC-17 W19): the Creem client, the payments mails, the alarm; stateless. */
export function paymentsRefundsOf(deps: Deps): Refunds {
  return createRefunds({
    db: () => rightsDbOf(deps),
    now: () => deps.clock.now(),
    creem: () => creemOf(deps),
    mail: paymentsMailOf(deps),
    alarm: { raise: (a) => deps.alarm.raise(a) },
    log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
  });
}

/** The consent-confirmation mail of `deps` (SPEC-17 W54); stateless. */
export function consentMailOf(deps: Deps): ConsentMail {
  return createConsentMail({
    db: () => rightsDbOf(deps),
    now: () => deps.clock.now(),
    mail: paymentsMailOf(deps),
    log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
  });
}

/** The Creem event processor of `deps` (SPEC-17 W16): the payments service, the SPEC-11 passes, the alarm; built once. */
export function paymentsProcessorOf(deps: Deps): Processor {
  let built = processorCache.get(deps);
  if (built === undefined) {
    const passes = () => rightsOf(deps).passes;
    built = createProcessor({
      db: () => rightsDbOf(deps),
      now: () => deps.clock.now(),
      payments: paymentsOf(deps),
      passes: {
        view: (input) => passes().view(input),
        passOwnedByEmail: (email) => passes().passOwnedByEmail(email),
        grantPass: (input) => passes().grantPass(input),
        revokePass: (grantRef) => passes().revokePass(grantRef),
      },
      refunds: paymentsRefundsOf(deps),
      consentMail: consentMailOf(deps),
      alarm: { raise: (a) => deps.alarm.raise(a) },
      log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
    });
    processorCache.set(deps, built);
  }
  return built;
}

/**
 * The payments runner of `deps` (SPEC-17 [П-5], W17): its jobs over the server clock; ticked by the process background
 * (`startPaymentsTickerOf`) and, later, the `payments-tick` door. Built once per deps; no timer here.
 */
export function paymentsRunnerOf(deps: Deps): PaymentsRunner {
  let built = runnerCache.get(deps);
  if (built === undefined) {
    built = createPaymentsRunner({
      jobs: [
        autopauseOf(deps).job,
        inboxRetryJob({
          db: () => rightsDbOf(deps),
          processor: paymentsProcessorOf(deps),
          alarm: { raise: (a) => deps.alarm.raise(a) },
          log: { warn: (f) => deps.log.warn(f) },
        }),
        refundRetryJob({
          db: () => rightsDbOf(deps),
          refunds: paymentsRefundsOf(deps),
          alarm: { raise: (a) => deps.alarm.raise(a) },
          log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
        }),
        consentMailRetryJob({
          db: () => rightsDbOf(deps),
          consentMail: consentMailOf(deps),
          alarm: { raise: (a) => deps.alarm.raise(a) },
          log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
        }),
        expireJob({
          db: () => rightsDbOf(deps),
          creem: () => creemOf(deps),
          payments: paymentsOf(deps),
          cardTesting: cardTestingOf(deps),
          fast: () => deps.redis,
          alarm: { raise: (a) => deps.alarm.raise(a) },
          log: { info: (f) => deps.log.info(f), warn: (f) => deps.log.warn(f) },
        }),
        reconcileOf(deps).job,
      ],
      fast: () => deps.redis,
      log: { warn: (f) => deps.log.warn(f) },
      holderId: `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
    });
    runnerCache.set(deps, built);
  }
  return built;
}
