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
import type { NotificationsStore, NotifPublisher } from '../notifications/ports';
import { createNotifPublisher } from '../notifications/publish';
import type { RatingCatalogView, RatingStore } from '../rating/ports';
import { createRatingService, type RatingService } from '../rating/service';
import { createRatingStore } from '../rating/store';
import { isRateableEvent } from '@time2fest/rules/rating';
import { ratingCloseAt } from '@time2fest/rules/time';
import { createNotificationsService, type NotificationsService } from '../notifications/service';
import { createNotificationsStore } from '../notifications/store';
import { createScheduleService, type ScheduleService } from '../rights/schedule';
import { createScheduleShareService, createSqlScheduleShareStore, type ScheduleShareService } from '../rights/scheduleShare';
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
import { createLastPage } from '../presence/lastPage';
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
import { catalogViewOf, type CatalogView } from './catalogView';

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
  /** "Share my schedule" links (owner decision 2026-12-18). */
  scheduleShare: ScheduleShareService;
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
    eventIds: new Set(stored.events.flatMap((e) => str(e.eventId))),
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
        log: { warn: (f) => deps.log.warn(f) },
      }),
      schedule: createScheduleService({
        db: () => rightsDbOf(deps),
        hasPass: (subject, device) => built!.passes.hasPass(subject, device),
        catalog: () => scheduleCatalogOf(deps),
        publish: (subject) => publishProfileEvent(deps, subject),
      }),
      scheduleShare: createScheduleShareService({
        store: async () => createSqlScheduleShareStore(await rightsDbOf(deps)),
        hasPass: (subject, device) => built!.passes.hasPass(subject, device),
        catalog: () => scheduleCatalogOf(deps),
        log: { warn: (f) => deps.log.warn(f) },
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
/** The composition root of `deps`: the deepest prototype that owns `env` (served and door deps share it). */
export function rootDepsOf(deps: Deps): Deps {
  return presenceRootOf(deps);
}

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
    const lastPage = createLastPage(fast);
    built = {
      beats: createBeatService({ catalog, moments, proofs, windows, intake, lastPage, subjectCreatedAt: (id) => subjectAges.createdAt(id) }),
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
        lastPage,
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
  /** Quiet mode: how much the text says, 0 … 1, or null (no score). */
  depth(text: string): Promise<number | null>;
  /** Quiet mode: the owner's mark of the moment, percent. */
  quietMark(): Promise<number>;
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
      quietMark: () => services.quietMark(),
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
      const { commentPassPercent } = await services.moderationSettings.read();
      return (await mod.verdict.verdict({ kind: 'message', text, thresholds: chatThresholds(commentPassPercent) })).outcome;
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
      depth: async (text) => moderationOf(deps).depth.depth(text),
      quietMark: async () => (await services.moderationSettings.read()).quietPassPercent,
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

/** The notifications ports and service of `served`'s process root (SPEC-19 W7): built once, over the rights pool and the personal `notif` channel. */
export interface NotificationsServices {
  store: NotificationsStore;
  publisher: NotifPublisher;
  service: NotificationsService;
}
const notificationsCache = processSingleton('deps.notifications', () => new WeakMap<Deps, NotificationsServices>());

export function notificationsOf(served: Deps): NotificationsServices {
  const deps = presenceRootOf(served);
  let built = notificationsCache.get(deps);
  if (built === undefined) {
    const store = createNotificationsStore(() => rightsDbOf(deps));
    const publisher = createNotifPublisher({ publisher: () => deps.realtime?.publisher, log: deps.log });
    const clock = { now: () => deps.clock.now() };
    built = { store, publisher, service: createNotificationsService({ store, publisher, clock, log: deps.log }) };
    notificationsCache.set(deps, built);
  }
  return built;
}

/** The rating store and vote service of `served`'s process root (SPEC-19 W43): built once, over the rights pool. */
export interface RatingServices {
  store: RatingStore;
  service: RatingService;
}
const ratingCache = processSingleton('deps.rating', () => new WeakMap<Deps, RatingServices>());

export function ratingOf(served: Deps): RatingServices {
  const deps = presenceRootOf(served);
  let built = ratingCache.get(deps);
  if (built === undefined) {
    const store = createRatingStore(() => rightsDbOf(deps));
    const stampStore = createSqlStampStore();
    const clock = { now: () => deps.clock.now() };
    // Season and zone midnights come from the shared catalog view (`catalogView.ts`, one 30 s cache with the runner);
    // the effective midnight of an event is the live air's patched moment (corrections), as for stamps. The rating
    // view is derived once per catalog view (A19-23).
    const derived = new WeakMap<CatalogView, Promise<RatingCatalogView>>();
    const ratingViewOf = async (cat: CatalogView): Promise<RatingCatalogView> => {
      const live = await liveOf(deps).events.events();
      const str = (v: unknown): string => (typeof v === 'string' ? v : '');
      const patched = new Map(live.map((e) => [e.eventId, e]));
      const events = new Map<string, { midnightMs: number; rateable: boolean }>();
      for (const e of cat.stored.events) {
        const id = str(e.eventId);
        if (!id || (str(e.slot) || 'midnight') !== 'midnight') continue;
        const p = patched.get(id);
        if (p?.hidden === true || e.hidden === true) continue;
        const midnightMs = p !== undefined && Number.isFinite(p.moment) ? p.moment : Date.parse(str(e.midnightUtc));
        if (!Number.isFinite(midnightMs)) continue;
        events.set(id, { midnightMs, rateable: isRateableEvent({ isMainCelebration: e.isMainCelebration === true, type: str(e.type) }) });
      }
      const zones = cat.stored.zones.map((z) => ({ midnightMs: Date.parse(str(z.midnightUtc)) })).filter((z) => Number.isFinite(z.midnightMs));
      return { season: cat.season, closeAt: ratingCloseAt({ zones }), events };
    };
    const catalog = async (now: number): Promise<RatingCatalogView> => {
      const cat = await catalogViewOf(deps, now);
      let view = derived.get(cat);
      if (view === undefined) {
        view = ratingViewOf(cat);
        derived.set(cat, view);
        view.catch(() => derived.delete(cat));
      }
      return view;
    };
    const hasStamp = async (subject: string, season: string, eventId: string) => (await stampStore.get(await rightsDbOf(deps), subject, season, eventId)) !== null;
    built = { store, service: createRatingService({ store, catalog, hasStamp, clock, log: deps.log }) };
    ratingCache.set(deps, built);
  }
  return built;
}

/** The payments accessors (SPEC-17): one bundle per process root, built in `paymentsWiring.ts` (A17-03, A17-04). */
export {
  autopauseOf,
  cardTestingOf,
  consentMailOf,
  creemOf,
  creemTestBaseOf,
  paymentsBundleOf,
  paymentsDepsOf,
  paymentsOf,
  paymentsProcessorOf,
  paymentsRefundsOf,
  paymentsRunnerOf,
  reconcileOf,
  setCreemTestBase,
} from './paymentsWiring';
