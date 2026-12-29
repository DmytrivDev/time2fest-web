/**
 * Composition root: the only module that knows every ring. Builds the process dependencies
 * (lazy singletons on `globalThis`, so every module copy in the process shares them) and the
 * dispatcher of `/api/*`. Payload is initialised only on first use. The raw Payload accessor
 * never enters `Deps` (route handlers see ports only): it is kept on the deps object under a
 * private symbol, read by `payloadOf` for the adapters built here (idempotency, the doors' seed store).
 * Test doors are loaded by dynamic `import()` only when `shouldLoadDoors` is true (AC-29); no
 * request field takes part in that decision (AC-31).
 */
import { randomBytes, randomInt } from 'node:crypto';
import { hostname } from 'node:os';
import type { JWTVerifyGetKey } from 'jose';
import type { Payload } from 'payload';
import { readHolders, resolveLockDir } from '../scripts/lib/lock.mjs';
import { createAccessGate, createDenyLog, type AccessGate } from './access/gate';
import type { IdentityMarker } from './access/ports';
import { createAccessVerifier, localKeys, remoteKeys } from './adapters/accessJwt';
import { createPushSubscribe, pushSecretOf } from './adapters/youtubePush';
import { createCentrifugoApi } from './adapters/centrifugoApi';
import { createHs256Signer } from './adapters/centrifugoToken';
import { createSessionSubjects } from './adapters/sessionSubjects';
import { createAuthWiring } from './auth/instance';
import { fallbackDailyCeiling, mailFallbackTransport } from './adapters/mailFallback';
import { createSmtpTransport } from './adapters/smtpMail';
import type { MailService } from './mail/ports';
import { createMailQueue } from './mail/queue';
import { createMailService, MAIL_FALLBACK, MAIL_PRIMARY } from './mail/service';
import { createIdentityMarker } from './adapters/identityMarker';
import { createPayloadCatalogMeta, createPayloadCatalogStore } from './adapters/payloadCatalog';
import { createReadinessProbe } from './adapters/readiness';
import { createMeteredObjectStore } from './adapters/meteredObjectStore';
import { createS3ObjectStore } from './adapters/s3';
import { createPayloadIdempotencyStore, createPayloadSeedStore } from './adapters/payload';
import { parseAccessConfig } from './domain/access/config';
import { parseRealtimeConfig } from './domain/realtime/config';
import { createMemoryStore, createRedisStore } from './adapters/redis';
import { createPayloadClockStateStore } from './adapters/payloadClockState';
import { createPayloadJournal } from './adapters/payloadJournal';
import { createPayloadMomentSource } from './adapters/payloadMoments';
import { createPgScheduler } from './adapters/pgScheduler';
import { seasonRunEpoch } from './domain/scheduler/consequence';
import { textRulesFor } from '@time2fest/rules/text';
import { fallbackVerdict } from '@time2fest/rules/text/fallback';
import { ANTHROPIC_DEPTH_MAX_TOKENS, ANTHROPIC_MODERATION_MAX_TOKENS, ANTHROPIC_TRANSLATION_MAX_TOKENS, createAnthropicProvider } from './adapters/aiAnthropic';
import { createPayloadModerationSettings } from './adapters/payloadModerationSettings';
import { createPgAiSpend } from './adapters/pgAiSpend';
import { aiPricesFrom } from './domain/moderation/spend';
import { createDepthService } from './moderation/depth';
import { createProviderLayer, perProcessRpm } from './moderation/providers';
import { createSpendCounter, type SpendCounter } from './moderation/spend';
import { createTestAiControl, registerTestAi } from './moderation/testAi';
import { createTranslationService } from './moderation/translate';
import { createVerdictService } from './moderation/verdict';
import { clockFor, monotonicClock, processClockCache, realClock } from './clock';
import { createDivergenceMeter } from './timekeeping/divergence';
import { createSharedClock, startClockRefresh, type ClockRefresh, type SharedClock } from './timekeeping/shared';
import { createDispatcher } from './endpoints/pipeline';
import { rightsDbOf } from './auth/pool';
import { streamersOf } from './endpoints/paymentsWiring';
import { alarmStoreOf, catalogStoreOf, chatOf, eventsOf, liveOf, paymentsRunnerOf, presenceOf, publisherOf, unattendedDepsOf } from './endpoints/deps';
import { PAYMENTS_TICK_MS } from './payments/runner';
import { RATING_TICK_MS } from './rating/runner';
import { ratingRunnerOf } from './endpoints/ratingRunner';
import { UPDATE_TICK_MS } from './chat/updates';
import { HOLD_SWEEP_MS } from './chat/hold';
import { SLOW_TICK_MS } from './chat/slowMode';
import { SAMPLE_INTERVAL_MS } from './domain/presence/healthSigns';
import type { AppEnv, Deps, EventPorts, LiveWiring, ModerationDeps, RouteRow, SiteWiring } from './endpoints/types';
import { createEdgeGate, type EdgeGate } from './platform/edge';
import { startEventBus, type EventBus } from './events/bus';
import type { EventSubscriber } from './events/ports';
import type { CatalogCopyDeps } from './catalog/copy';
import { createPayloadAlarmStore } from './adapters/payloadAlarms';
import { createPayloadCorrectionReader, payloadCorrectionDeps } from './adapters/payloadCorrections';
import { createPayloadFanOutClaim, createPayloadRebuildStore, createPayloadSiteReset, createPayloadSiteStore } from './adapters/payloadSiteState';
import { createFakeProducts, emptyProducts } from './adapters/products';
import { createCreemProductCatalog } from './adapters/creemProducts';
import { poolOf } from './adapters/pgPool';
import { createCfPurge } from './adapters/cfPurge';
import { catalogVersionOf, LIVE_VIEWERS_CLASS } from '@time2fest/contracts';
import { createGithubDispatch } from './adapters/githubDispatch';
import { REBUILD_TICK_MS } from './domain/site/rebuild';
import { parseLiveConfig } from './domain/live/config';
import { createPayloadLiveFanOutClaim, createPayloadLiveStore, createPayloadQuotaStore, createPgLiveLease } from './adapters/payloadLive';
import { worldCities } from './adapters/worldCities';
import { youtubeAdapterFor, youtubeWiringFor } from './adapters/youtubeWiring';
import { createLivePoller, LIVE_PASS_MS, liveEventsFrom } from './live/poller';
import type { SourcesDeps } from './live/sources';
import { createStreamsWatch, type StreamsWatch, type WatchDeps } from './live/watch';
import { createPayloadStreamsStore } from './adapters/payloadStreams';
import { currentPatches } from './corrections/service';
import type { FanOutDeps } from './site/fanout';
import { LIVE_CACHE_TAG, type LiveFanOutDeps } from './live/fanout';
import { tickRebuild, type RebuildDeps } from './site/rebuild';
import type { SnapshotReadDeps } from './site/snapshot';
import { lazySiteChannels } from './domain/site/channels';
import { payloadUnattendedDeps } from './adapters/payloadUnattended';
import { createAlarmService } from './alarms/service';
import { createPgEventLog, createPgEventPublisher, createPgEventSource, eventsChannel } from './adapters/pgEvents';
import { isLoopbackUrl, loadEnv, type RawEnv } from './platform/env';
import { daySalts } from './platform/fingerprint';
import { createLogger } from './platform/logger';
import { createDeliveringAlarm } from './alarms/delivery';
import type { BackupDeps } from './ops/backup';
import { createR2Meter, r2PrefixOf } from './ops/meter';
import type { SpendJob } from './ops/spend';
import { createOpsRunner, startOpsTicker, type OpsRunner, type OpsWiring } from './ops/runner';
import { buildBackupDeps, buildSpendJob, createOpsWiring, opsRunnerDepsOf } from './opsWiring';
import type { Alarm, FastStore, LockState, Logger, SeedStore } from './ports';
import { envRegistry } from './registries/env';
import { channelClassesFor } from './registries/channels';
import { middlewareRegistry } from './registries/middleware';
import { createChannelPublisher } from './realtime/publisher';
import { createSubjectInvalidator } from './realtime/invalidate';
import type { CentrifugoPresenceApi, ChannelPublisher, Scheduler, SubjectResolver, SubscriptionSigner } from './realtime/ports';
import { channelName } from './domain/realtime/channels';
import { createViewersAggregator, VIEWERS_PASS_MS, viewerCatalogFrom } from './live/viewers';
import { isRevertible } from './registries/revertHandlers';
import { momentActionsFor } from './registries/moments';
import { routeRegistry } from './registries/routes';
import { subscriberRegistry } from './registries/subscribers';
import { createScheduler, type SchedulerHandle } from './scheduler/service';
import { CLAUDE_REVIEW_MODEL, createApiJudge, createPictureSource } from './adapters/claudeReview';
import { createCloudFire } from './adapters/cloudJudge';
import { createReviewTelegram } from './adapters/telegramReview';
import { telegramRoute } from './domain/ops/route';
import { createTapPoller, TELEGRAM_LEASE, type TapHandler } from './live/taps';
import { APPLICATIONS_TICK_MS, createApplicationBot, type ApplicationBot, type ApplicationBotDeps } from './streamers/applicationBot';
import { createApplicationWork, type ApplicationWork, type ApplicationWorkDeps } from './streamers/applicationWork';
import { applicationsBucketOf } from './streamers/applications';
import { createReviewWorker, REVIEW_PASS_MS, type ReviewWorker, type ReviewWorkerDeps } from './live/review';
import { reviewPlacesFrom, type ReviewDeps, type ReviewPlace } from './live/reviewDecide';
import { evaluate } from './unattended/service';
import { startTicker, type Ticker } from './unattended/ticker';
import { startStreamNotifTicker } from './endpoints/streamNotifier';

const DEPS_KEY = Symbol.for('t2f.deps');
const DISPATCHER_KEY = Symbol.for('t2f.dispatcher');
const PAYLOAD_KEY = Symbol.for('t2f.payload');
const ACCESS_GATE_KEY = Symbol.for('t2f.accessGate');
const BACKGROUND_KEY = Symbol.for('t2f.background');
const UNATTENDED_TICKER_KEY = Symbol.for('t2f.unattendedTicker');
const CLOCK_REFRESH_KEY = Symbol.for('t2f.clockRefresh');
const MODERATION_TIMERS_KEY = Symbol.for('t2f.moderationTimers');
const REBUILD_TICKER_KEY = Symbol.for('t2f.rebuildTicker');
const LIVE_POLLER_KEY = Symbol.for('t2f.livePoller');
const LIVE_VIEWERS_KEY = Symbol.for('t2f.liveViewers');
const STREAMS_WATCH_KEY = Symbol.for('t2f.streamsWatch');
const STREAMS_REVIEW_KEY = Symbol.for('t2f.streamsReview');
const OPS_TICKER_KEY = Symbol.for('t2f.opsTicker');
const PRESENCE_SAMPLER_KEY = Symbol.for('t2f.presenceSampler');
const STAMP_SWEEPER_KEY = Symbol.for('t2f.stampSweeper');
const PAYMENTS_TICKER_KEY = Symbol.for('t2f.paymentsTicker');
const RATING_TICKER_KEY = Symbol.for('t2f.ratingTicker');
const STREAM_NOTIF_TICKER_KEY = Symbol.for('t2f.streamNotifTicker');
const CHAT_TICKER_KEY = Symbol.for('t2f.chatTicker');
const CHAT_HOLD_TICKER_KEY = Symbol.for('t2f.chatHoldTicker');
const CHAT_SLOW_TICKER_KEY = Symbol.for('t2f.chatSlowTicker');
const BACKGROUND_RETRY_MS = 5_000;

/** The thin typed getters over the ports `createDeps` sets on `Deps` (re-exported for the callers of the root). */
export { alarmStoreOf, catalogStoreOf, eventsOf, unattendedDepsOf };
export type { EventPorts };

/** What a caller of `createDeps` may replace: any port or service of `Deps` and the lazy Payload accessor. */
export type DepsOverrides = Partial<Omit<Deps, 'env'>> & { payload?: () => Promise<Payload> };

type Dispatcher = (req: Request) => Promise<Response>;

/** Doors exist only in the `test` class with `T2F_TEST_DOORS=1` — never from a request field. */
export function shouldLoadDoors(env: AppEnv): boolean {
  return env.class === 'test' && env.vars.T2F_TEST_DOORS === '1';
}

/**
 * Read-only view of the machine integration lock. The folder is resolved on first use; any
 * failure to resolve or read it means "not held" (fail closed).
 */
export function createLockState(dir?: string, raw: RawEnv = process.env): LockState {
  let resolved = dir;
  return {
    holdsExclusive(owner) {
      try {
        resolved ??= resolveLockDir(process.cwd(), raw);
        return readHolders(resolved).some(
          (h) => h.mode === 'exclusive' && (h.owner === owner || h.owner.startsWith(`${owner}:`)),
        );
      } catch {
        return false;
      }
    },
  };
}

/**
 * An idle pooled client that loses its connection (Postgres restart, code 57P01) emits `error` on
 * the pool; with no listener Node treats it as an unhandled error and the process dies. The
 * listener only raises a log-level alarm (code only, never the message): the dead client is
 * dropped by `pg`, and the next query fails and surfaces as `unavailable` (AC-72).
 */
export function guardPool(payload: Payload, alarm: Alarm): void {
  const pool = (payload.db as unknown as { pool?: { on?: (ev: 'error', fn: (err: unknown) => void) => unknown } }).pool;
  pool?.on?.('error', (err: unknown) => {
    const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
    alarm.raise({
      level: 'log',
      source: 'postgres',
      code: 'pool_client_error',
      details: { pgCode: typeof code === 'string' ? code : 'unknown' },
    });
  });
}

/** Lazy Payload: initialised once on first use; a failed start is retried on the next call. */
function lazyPayload(alarm: Alarm): () => Promise<Payload> {
  let pending: Promise<Payload> | undefined;
  return () => {
    pending ??= (async () => {
      const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')]);
      const payload = await getPayload({ config });
      guardPool(payload, alarm);
      return payload;
    })().catch((err: unknown) => {
      pending = undefined;
      throw err;
    });
    return pending;
  };
}

/** Global timers that never keep the process alive (a CLI exits with a batch still pending). */
const unrefTimers: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * The backup job's dependencies (SPEC-13b W25, AC-48); built in `opsWiring.ts` (A-4) from this deps object's
 * Payload accessor and the catalog copy deps (the environment's own bucket and prefix).
 */
export function backupDepsOf(deps: Deps): BackupDeps {
  return buildBackupDeps(deps, payloadOf(deps), catalogCopyDepsOf(deps));
}

/** The spend counters job of this process (SPEC-13b S9); built in `opsWiring.ts` (A-4). */
export function spendJobOf(deps: Deps, ops: OpsWiring, payload: () => Promise<Payload>): SpendJob {
  return buildSpendJob(deps, ops, payload);
}

/**
 * The mail service (SPEC-10 W20) over the primary SMTP (`SMTP_HOST`/`SMTP_PORT`, Resend) and the optional
 * fallback (`mailFallbackTransport`: Cloudflare API or `SMTP_FALLBACK_*`); wall clock; `undefined` without `SMTP_HOST`.
 */
function mailServiceFor(env: AppEnv, store: FastStore, alarm: Alarm, log: Logger): MailService | undefined {
  const v = env.vars;
  const host = typeof v.SMTP_HOST === 'string' && v.SMTP_HOST.trim() !== '' ? v.SMTP_HOST : undefined;
  if (host === undefined) return undefined;
  const str = (x: unknown) => (typeof x === 'string' && x !== '' ? x : undefined);
  const replyTo = str(v.T2F_MAIL_REPLY_TO);
  const primary = createMailQueue(
    createSmtpTransport({
      host,
      port: Number(v.SMTP_PORT ?? 587),
      ...(replyTo !== undefined ? { replyTo } : {}),
      ...(str(v.SMTP_USER) !== undefined ? { user: str(v.SMTP_USER), password: str(v.SMTP_PASSWORD) } : {}),
    }),
    { provider: MAIL_PRIMARY, log },
  );
  const fb = mailFallbackTransport(v, replyTo);
  const fallback = fb ? createMailQueue(fb.transport, { provider: MAIL_FALLBACK, log }) : undefined;
  return createMailService({
    primary,
    ...(fallback ? { fallback } : {}),
    store,
    alarm,
    clock: realClock,
    ceilings: { primary: Number(v.T2F_MAIL_DAILY_CEILING ?? 100), fallback: fallbackDailyCeiling(fb?.kind, Number(v.SMTP_FALLBACK_DAILY_CEILING ?? 100)) },
    reminderFallback: env.class === 'rehearsal',
    log,
  });
}

/** Builds the dependencies from a raw environment. Throws, naming variables only, when it is invalid. */
export function createDeps(raw: RawEnv, overrides: DepsOverrides = {}): Deps {
  const loaded = loadEnv(raw, envRegistry);
  if (!loaded.ok) throw new Error(`env: invalid ${loaded.failing.join(', ')}`);
  const env: AppEnv = { class: loaded.class, vars: loaded.env };
  const realtime = parseRealtimeConfig(raw, env.class);
  if (!realtime.ok) throw new Error(`env: invalid ${realtime.failing.join(', ')}`);
  const log = overrides.log ?? createLogger(loaded.secrets, { clock: realClock });
  // The store reaches Payload lazily, so the alarm exists before Payload (which reports through it).
  let payloadRef: () => Promise<Payload> = () => Promise.reject(new Error('payload: not wired'));
  const channel = eventsChannel(String(env.vars.DATABASE_URI ?? ''));
  // Shared virtual time (SPEC-07 AC-49): test and rehearsal only, over the process cache. Its store
  // has its own outbox publisher on real time, so the clock does not depend on itself.
  const sharedClock =
    env.class === 'production'
      ? undefined
      : (overrides.sharedClock ??
        createSharedClock({
          store: createPayloadClockStateStore({
            payload: () => payloadRef(),
            journal: createPayloadJournal(isRevertible),
            publisher: createPgEventPublisher(() => payloadRef(), realClock, channel),
            real: realClock,
          }),
          real: realClock,
          cache: processClockCache(),
        }));
  const clock = overrides.clock ?? clockFor(env.class, sharedClock);
  const alarmStore = overrides.alarmStore ?? createPayloadAlarmStore(() => payloadRef(), clock);
  // SPEC-13b: the alarm also feeds the Telegram outbox and `log-alarms` (W14); ops time is the wall clock.
  const ops = overrides.ops ?? createOpsWiring(env, log, () => payloadRef());
  const alarm =
    overrides.alarm ??
    createDeliveringAlarm({
      logger: log,
      alarmStore,
      outbox: ops.outbox,
      logStore: ops.logAlarms,
      telegram: ops.telegram.sink ? { sink: ops.telegram.sink, chatId: ops.telegram.chatId ?? '' } : null,
      cls: env.class,
      secretValues: loaded.secrets,
      clock: ops.clock,
    });
  const payload = overrides.payload ?? lazyPayload(alarm);
  payloadRef = payload;
  const deps: Deps = {
    env,
    clock,
    log,
    alarm,
    lockState: overrides.lockState ?? createLockState(undefined, raw),
    redis: overrides.redis ?? createRedisStore(env.vars),
    // Windows of the in-process fallback run on real time, like Redis expiry.
    memory: overrides.memory ?? createMemoryStore(realClock),
    orderStore: overrides.orderStore ?? createPayloadIdempotencyStore(payload),
  };
  Object.defineProperty(deps, PAYLOAD_KEY, { value: payload, enumerable: false });
  deps.ops = ops;
  // One meter per process: the R2 stores built per call share it (SPEC-13b W22).
  deps.r2Meter = overrides.r2Meter ?? createR2Meter();
  if (sharedClock) deps.sharedClock = sharedClock;
  deps.divergence = overrides.divergence ?? createDivergenceMeter({ real: realClock, alarm, log });
  deps.events = overrides.events ?? {
    publisher: createPgEventPublisher(payload, clock, channel),
    log: createPgEventLog(payload),
    channel,
  };
  deps.alarmStore = alarmStore;
  deps.catalogStore = overrides.catalogStore ?? createPayloadCatalogStore(payload);
  // Services over the stores, built once: the request binding is the `tx` parameter of their methods.
  deps.alarmService = overrides.alarmService ?? createAlarmService(alarmStore, clock);
  // The site state (SPEC-08): built before the corrections, whose changes bump its version in their transaction.
  deps.site = overrides.site ?? createSiteWiring(deps, payload);
  deps.corrections =
    overrides.corrections ?? { ...payloadCorrectionDeps({ publisher: deps.events.publisher, clock, isRevertible }), siteVersion: deps.site.store };
  deps.unattended =
    overrides.unattended ??
    payloadUnattendedDeps({ payload, alarms: alarmStore, publisher: deps.events.publisher, clock, isRevertible });
  deps.catalogCopy = overrides.catalogCopy ?? (() => catalogCopyDepsOf(deps));
  deps.siteFanOut = overrides.siteFanOut ?? (() => siteFanOutDepsOf(deps));
  deps.rebuild = overrides.rebuild ?? (() => rebuildDepsOf(deps));
  deps.readiness = overrides.readiness ?? createReadinessProbe({ payload, fast: deps.redis });
  // The live air (SPEC-12): built in every process, the poller started only by `startProcessBackground`.
  deps.live = overrides.live ?? createLiveWiring(deps, payload);
  deps.liveFanOut = overrides.liveFanOut ?? (() => liveFanOutDepsOf(deps));
  // Built in every process, started only by `startProcessBackground` (SPEC-07 W28).
  deps.scheduler = overrides.scheduler ?? createProcessScheduler(deps, payload, sharedClock);
  // The ops jobs (SPEC-13b W18): built here without a timer; ticked by `startProcessBackground` and the `ops-tick` door.
  if (overrides.backupTuning) deps.backupTuning = overrides.backupTuning;
  if (ops && !deps.opsRunner) deps.opsRunner = createOpsRunner(opsRunnerDepsOf(deps, ops, payload, backupDepsOf(deps)));
  // Realtime (SPEC-06 C5): the subject of the session cookie (SPEC-10 AC-30); `deps.auth` read lazily, tests replace it.
  // S14-10: the fast path's `users.created_at` primes the presence age cache, so a beat makes no extra query.
  deps.subjects = overrides.subjects ?? createSessionSubjects(() => deps.auth, (id, ms) => presenceOf(deps).subjectAges.prime(id, ms));
  // Sign-in (SPEC-10): the Better Auth instance is built on first use (no connection, no timer here).
  deps.auth = overrides.auth ?? createAuthWiring({ env, redis: deps.redis, getDeps: () => deps });
  // Mail (SPEC-10 W20): pooled SMTP transports, no connection until the first send; absent without SMTP_HOST.
  const mail = overrides.mail ?? mailServiceFor(env, deps.redis, alarm, log);
  if (mail) deps.mail = mail;
  // Text moderation and AI (SPEC-09): built here, timers started only by `startProcessBackground`.
  deps.moderation = overrides.moderation ?? createModeration(env, payload, { clock, alarm, log });
  const tokenSecret = realtime.config.tokenSecret;
  // The server API (C4, C6) only with both the URL and the API key; else the getters throw.
  const { url: centrifugoUrl, apiKey: centrifugoApiKey } = realtime.config;
  const centrifugoApi =
    centrifugoUrl !== undefined && centrifugoApiKey !== undefined ? createCentrifugoApi({ url: centrifugoUrl, apiKey: centrifugoApiKey, log }) : undefined;
  const signer = tokenSecret !== undefined ? createHs256Signer(tokenSecret) : undefined;
  // The realtime probe (SPEC-22a AC-8) asks the same API; read lazily by the ops job, so a test can replace it.
  if (centrifugoApi !== undefined) deps.realtimeApi = centrifugoApi;
  deps.realtime = overrides.realtime ?? {
    ...(signer !== undefined ? { signer } : {}),
    random: () => randomInt(0, 2 ** 32) / 2 ** 32,
    prefix: realtime.config.prefix,
    ...(centrifugoApi !== undefined
      ? {
          publisher: createChannelPublisher({ api: centrifugoApi, rows: channelClassesFor(env.class), prefix: realtime.config.prefix, log,
            // The batcher (AC-37) runs on real time and `unref`'d timers; batch ids are random UUIDs.
            scheduler: unrefTimers, clock: realClock, makeId: () => crypto.randomUUID() }),
          invalidator: createSubjectInvalidator({ api: centrifugoApi, log }),
        }
      : {}),
  };
  // The viewers (SPEC-12 S9): built once realtime is wired; the ticker starts only in `startProcessBackground`.
  if (deps.live !== undefined && deps.live.viewers === undefined) {
    deps.live = { ...deps.live, viewers: createViewersWiring(deps, centrifugoApi, signer) };
  }
  return deps;
}

/**
 * The viewers wiring (SPEC-12 AC-59 … AC-63): the aggregator over Centrifugo presence of `live:viewers` (unavailable
 * without the realtime API) and the viewer-token deps (no signer without the token secret → 503).
 */
function createViewersWiring(
  deps: Deps,
  presence: CentrifugoPresenceApi | undefined,
  signer: SubscriptionSigner | undefined,
): NonNullable<LiveWiring['viewers']> {
  const live = deps.live;
  if (live === undefined) throw new Error('deps: live is not built');
  const row = channelClassesFor(deps.env.class).find((r) => r.key === LIVE_VIEWERS_CLASS);
  const channel = row === undefined ? undefined : channelName(row, undefined, deps.realtime?.prefix ?? '');
  if (channel === undefined) throw new Error('realtime: live:viewers has no channel name');
  return {
    aggregator: createViewersAggregator({
      presence: presence ?? { presence: () => Promise.resolve({ status: 'unavailable' }) },
      channel,
      lease: live.lease,
      ...(deps.realtime?.publisher !== undefined ? { publisher: deps.realtime.publisher } : {}),
      switches: async () => {
        const site = deps.site;
        if (site === undefined) throw new Error('deps: site is not built');
        return (await site.store.read()).switches;
      },
      countries: async () => viewerCatalogFrom((await catalogStoreOf(deps).read()).countries),
      cfg: live.cfg,
      // Real time, never the virtual clock: presence and the token's `exp` are checked by Centrifugo on real time.
      clock: realClock,
      // The live test door's viewer fixtures (SPEC-12 W38) exist only in the `test` class.
      ...(deps.env.class === 'test' ? { fixtures: true as const } : {}),
    }),
    token: { ...(signer !== undefined ? { signer } : {}), channel, clock: realClock },
  };
}

/**
 * The moment scheduler of the process (SPEC-07 AC-27 … AC-48), not started. Server time is the
 * shared clock's view in test/rehearsal (unless a test replaced `clock`), real time at speed 1 in
 * production; the lease and lag use the monotonic `performance.now()`. The run epoch is the clock
 * state's in test/rehearsal and the season key's year in production (C4).
 */
function createProcessScheduler(deps: Deps, payload: () => Promise<Payload>, shared: SharedClock | undefined): SchedulerHandle {
  const stores = createPgScheduler({ payload, journal: createPayloadJournal(isRevertible) });
  const virtual = shared !== undefined && deps.clock === shared ? shared : undefined;
  return createScheduler({
    // `since`: the last jump or speed change of a virtual clock, so a jump is not lag (AC-39).
    view: virtual
      ? () => {
          const s = virtual.state();
          return { ...virtual.view(), ...(s.virtual ? { since: s.anchorVirtual } : {}) };
        }
      : () => ({ now: deps.clock.now(), speed: 1, frozen: false }),
    mono: () => performance.now(),
    lease: stores.lease,
    runs: stores.runs,
    source: createPayloadMomentSource({ payload, catalog: catalogStoreOf(deps) }),
    rows: momentActionsFor(deps.env.class),
    alarm: deps.alarm,
    log: deps.log,
    holderId: `${hostname()}:${process.pid}:${randomBytes(4).toString('hex')}`,
    cls: deps.env.class,
    runEpochOf: shared ? () => shared.state().runEpoch : (input) => seasonRunEpoch(input.seasonId),
  });
}

const REAL_AI_HOSTS = { anthropic: 'https://api.anthropic.com' } as const;

/**
 * Text moderation and AI (SPEC-09 W25): the Anthropic adapter from the environment (the only AI provider: the owner
 * removed the second provider from the product on 2026-11-26; when it fails, moderation falls back to the built-in
 * filter and translation answers unavailable), the provider layer,
 * the settings global, the spend counter and the two services. Keys come only from the secret
 * variables (AC-47); a missing key is a provider `not-configured`. The real hosts are the default
 * base address outside `test` only: in `test` a provider without a URL is not configured either.
 * Nothing starts here (no timer, no request).
 */
function createModeration(
  env: AppEnv,
  payload: () => Promise<Payload>,
  ports: { clock: Deps['clock']; alarm: Alarm; log: Deps['log'] },
): ModerationDeps {
  const v = env.vars;
  const str = (name: string): string | undefined => {
    const value = v[name];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const urlOf = (name: string, real: string) => str(name) ?? (env.class === 'test' ? undefined : real);
  const anthropicUrl = urlOf('T2F_AI_ANTHROPIC_URL', REAL_AI_HOSTS.anthropic);
  const anthropic = createAnthropicProvider({
    url: anthropicUrl ?? '',
    apiKey: anthropicUrl === undefined ? undefined : str('ANTHROPIC_API_KEY'),
    model: String(v.T2F_AI_ANTHROPIC_MODEL),
    version: String(v.T2F_AI_ANTHROPIC_VERSION),
  });
  // SPEC-16 W41: in the `test` class with doors the adapter is wrapped by the `chat-ai` door's controllable AI; without
  // an AI URL that wrapper answers itself (`ok`), so a test stack is never stuck in moderation `fallback`.
  const testAi = shouldLoadDoors(env) ? createTestAiControl(anthropic, anthropicUrl === undefined) : undefined;
  const provider = testAi?.provider ?? anthropic;
  // The counter is built after the layer; probes reach it through this reference (AC-26).
  const sink: { spend?: SpendCounter } = {};
  const layer = createProviderLayer({
    providers: { moderation: [provider], translation: [provider] },
    clock: monotonicClock,
    alarm: ports.alarm,
    log: ports.log,
    onProbe: (provider, answer) => sink.spend?.recordProbe(provider, answer),
    // Account-level budgets split across the server processes (S7).
    ratePerMin: {
      anthropic: perProcessRpm(Number(v.T2F_AI_ANTHROPIC_RPM), Number(v.T2F_AI_PROCESSES)),
    },
    toastsRpmShare: Number(v.T2F_AI_TOASTS_RPM_SHARE),
  });
  const settings = createPayloadModerationSettings({ payload, journal: createPayloadJournal(isRevertible), clock: ports.clock });
  const counter = createSpendCounter({
    store: createPgAiSpend(payload),
    settings,
    layer,
    prices: aiPricesFrom({
      anthropic: {
        input: String(v.T2F_AI_ANTHROPIC_PRICE_INPUT),
        output: String(v.T2F_AI_ANTHROPIC_PRICE_OUTPUT),
        cacheRead: String(v.T2F_AI_ANTHROPIC_PRICE_CACHE_READ),
        cacheWrite: String(v.T2F_AI_ANTHROPIC_PRICE_CACHE_WRITE),
      },
    }),
    clock: ports.clock,
    alarm: ports.alarm,
    log: ports.log,
    toastsShare: Number(v.T2F_AI_TOASTS_SPEND_SHARE),
  });
  sink.spend = counter;
  if (testAi !== undefined) registerTestAi(layer, testAi);
  return {
    layer,
    spend: counter,
    settings,
    verdict: createVerdictService({
      layer,
      spend: counter,
      rules: textRulesFor,
      fallback: fallbackVerdict,
      clock: monotonicClock,
      primary: anthropic.id,
      maxTokens: ANTHROPIC_MODERATION_MAX_TOKENS,
    }),
    depth: createDepthService({ layer, spend: counter, rules: textRulesFor, maxTokens: ANTHROPIC_DEPTH_MAX_TOKENS }),
    translate: createTranslationService({
      layer,
      spend: counter,
      clock: monotonicClock,
      primary: anthropic.id,
      maxTokens: ANTHROPIC_TRANSLATION_MAX_TOKENS,
    }),
  };
}

/**
 * AC-47: in `rehearsal` and `production`, one `page` per AI provider without a key, at process start
 * (never in `createDeps`, which CLIs call too). Returns the providers it paged for.
 */
export function pageMissingAiKeys(deps: Deps): string[] {
  if (deps.env.class !== 'rehearsal' && deps.env.class !== 'production') return [];
  const missing: string[] = [];
  for (const [provider, name] of [['anthropic', 'ANTHROPIC_API_KEY']] as const) {
    const key = deps.env.vars[name];
    if (typeof key === 'string' && key !== '') continue;
    missing.push(provider);
    deps.alarm.raise({ level: 'page', source: 'mod', code: 'provider_not_configured', details: { provider } });
  }
  return missing;
}

/**
 * Starts the moderation timers of one process (SPEC-09): the layer's probes of providers that are down
 * and the spend counter's flush and refresh, both `unref`. `stop` writes what is pending.
 */
export function startModerationTimers(deps: Deps): { stop(): Promise<void> } | undefined {
  const m = deps.moderation;
  if (!m) return undefined;
  const probes = m.layer.start();
  const counter = m.spend.start();
  return {
    stop: async () => {
      await probes.stop();
      await counter.stop();
    },
  };
}

/**
 * What the R2 copy of the catalog needs (AC-72), or `undefined` when the environment has no bucket
 * configured (a class that does not require R2): then nothing is copied.
 */
export function catalogCopyDepsOf(deps: Deps): CatalogCopyDeps | undefined {
  const v = deps.env.vars;
  const endpoint = v.T2F_R2_ENDPOINT;
  const bucket = v.T2F_R2_BUCKET;
  const accessKeyId = v.T2F_R2_ACCESS_KEY_ID;
  const secretAccessKey = v.T2F_R2_SECRET_ACCESS_KEY;
  const prefix = v.T2F_R2_PREFIX;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !prefix) return undefined;
  const raw = createS3ObjectStore({
    endpoint: String(endpoint),
    bucket: String(bucket),
    accessKeyId: String(accessKeyId),
    secretAccessKey: String(secretAccessKey),
  });
  // The site and live fan-outs reuse this store, so every R2 write of the process is counted (SPEC-13b AC-39).
  const objects = deps.r2Meter ? createMeteredObjectStore(raw, deps.r2Meter, r2PrefixOf(String(prefix)), realClock) : raw;
  return {
    store: catalogStoreOf(deps),
    objects,
    prefix: String(prefix),
    alarm: deps.alarm,
    log: deps.log,
  };
}

/**
 * The snapshot readers of the `site` state (SPEC-08 AC-8, AC-9): the record, the corrections' effective
 * patches and the catalog's season meta, over Payload.
 */
function siteSnapshotDeps(deps: Deps, payload: () => Promise<Payload>): SnapshotReadDeps {
  const corrections = createPayloadCorrectionReader(payload);
  const channels = lazySiteChannels(channelClassesFor(deps.env.class), () => deps.realtime?.prefix);
  return {
    store: createPayloadSiteStore({ payload, clock: realClock }),
    patches: async () => (await currentPatches(corrections)).patches,
    // The season row only: the whole catalog per request starves the pool under parallel readers (AC-37).
    catalogMeta: createPayloadCatalogMeta(payload),
    // SPEC-16 AC-1: the names the publisher uses, with the class prefix. Lazy: the site is wired before `deps.realtime`.
    // A16-06: memoised only after `deps.realtime` is wired.
    channels,
  };
}

/**
 * The site state of the process (SPEC-08 W20): the store, the products port, the journal and the outbox
 * publisher for toggle-with-reason and the product choice, and the snapshot readers of `GET /api/site/state`.
 * `products` is the empty port in every class (AC-18); in `test` it is a settable fake, empty until the
 * `POST /api/_test/site` door fills it, plus the door's record reset.
 */
function createSiteWiring(deps: Deps, payload: () => Promise<Payload>): SiteWiring {
  const store = createPayloadSiteStore({ payload, clock: deps.clock });
  const base = { store, journal: createPayloadJournal(isRevertible), publisher: eventsOf(deps).publisher, clock: deps.clock, snapshot: siteSnapshotDeps(deps, payload) };
  // SPEC-17 AC-42: `rehearsal` and `production` list the imported Creem products; other classes stay empty.
  if (deps.env.class === 'rehearsal' || deps.env.class === 'production') {
    const mode = deps.env.vars.CREEM_MODE === 'live' ? 'live' : 'test';
    return { ...base, products: createCreemProductCatalog(() => poolOf(payload), mode) };
  }
  if (deps.env.class !== 'test') return { ...base, products: emptyProducts };
  const fake = createFakeProducts();
  const resetRecord = createPayloadSiteReset({ payload, clock: deps.clock });
  return {
    ...base,
    products: fake,
    testProducts: fake,
    async resetForTests() {
      await resetRecord();
      fake.set([]);
    },
  };
}

/**
 * What the after-commit fan-out of the `site` snapshot needs (SPEC-08 W12 … W14): the snapshot readers over
 * Payload, the fan-out claim, the realtime publisher (when configured), the edge purge only with token, zone
 * and site URL (else every change logs `site/purge-skipped`, AC-34), the catalog's bucket and prefix (else
 * `site/r2-copy-skipped`).
 */
export function siteFanOutDepsOf(deps: Deps): FanOutDeps {
  const payload = payloadOf(deps);
  const v = deps.env.vars;
  let publisher: ChannelPublisher | undefined;
  try {
    publisher = publisherOf(deps);
  } catch {
    publisher = undefined;
  }
  const token = v.T2F_CF_PURGE_TOKEN;
  const zoneId = v.T2F_CF_ZONE_ID;
  const siteUrl = v.T2F_SITE_URL;
  const bucket = deps.catalogCopy?.();
  return {
    snapshot: deps.site?.snapshot ?? siteSnapshotDeps(deps, payload),
    claim: createPayloadFanOutClaim(payload),
    ...(publisher ? { publisher } : {}),
    ...(token && zoneId && siteUrl ? { purge: { sink: createCfPurge({ zoneId: String(zoneId), token: String(token) }), siteUrl: String(siteUrl) } } : {}),
    ...(bucket ? { copy: { objects: bucket.objects, prefix: bucket.prefix } } : {}),
    alarm: deps.alarm,
    log: deps.log,
  };
}

/**
 * What the after-commit fan-out of the live chains needs (SPEC-12 W21): the chains readers of the live wiring, the
 * fan-out claim, the server clock, the realtime publisher (when configured), the edge purge of `LIVE_CACHE_TAG` only
 * with token, zone and site URL (else `live/purge-skipped`, AC-14), the catalog's bucket and prefix (else
 * `live/r2-copy-skipped`), and the version bump of a correction.
 */
export function liveFanOutDepsOf(deps: Deps): LiveFanOutDeps {
  const payload = payloadOf(deps);
  const live = deps.live ?? createLiveWiring(deps, payload);
  const v = deps.env.vars;
  let publisher: ChannelPublisher | undefined;
  try {
    publisher = publisherOf(deps);
  } catch {
    publisher = undefined;
  }
  const token = v.T2F_CF_PURGE_TOKEN;
  const zoneId = v.T2F_CF_ZONE_ID;
  const siteUrl = v.T2F_SITE_URL;
  const bucket = deps.catalogCopy?.();
  return {
    chains: { store: live.store, events: live.events, cfg: live.cfg },
    claim: createPayloadLiveFanOutClaim(payload),
    clock: deps.clock,
    ...(publisher ? { publisher } : {}),
    ...(token && zoneId && siteUrl
      ? { purge: { sink: createCfPurge({ zoneId: String(zoneId), token: String(token), tag: LIVE_CACHE_TAG }), siteUrl: String(siteUrl) } }
      : {}),
    ...(bucket ? { copy: { objects: bucket.objects, prefix: bucket.prefix } } : {}),
    versions: { store: live.store, events: eventsOf(deps).publisher },
    alarm: deps.alarm,
    log: deps.log,
  };
}

/**
 * What the catalog rebuild launch needs (SPEC-08 W26): the rebuild state on the site record, the server clock,
 * the class and `T2F_REBUILD_PRODUCTION`, the GitHub dispatch only with `T2F_GITHUB_DISPATCH_TOKEN` (else every
 * scheduled launch logs `site/rebuild-not-configured` — boot never fails, AC-65), and the catalog version.
 * `dispatchBaseUrl` is for tests (a fake on port 0); the token never leaves the adapter's header.
 */
export function rebuildDepsOf(deps: Deps, opts: { dispatchBaseUrl?: string } = {}): RebuildDeps {
  const payload = payloadOf(deps);
  const token = deps.env.vars.T2F_GITHUB_DISPATCH_TOKEN;
  const snapshot = deps.site?.snapshot ?? siteSnapshotDeps(deps, payload);
  return {
    store: createPayloadRebuildStore(payload),
    clock: deps.clock,
    envClass: deps.env.class,
    productionFlag: deps.env.vars.T2F_REBUILD_PRODUCTION === '1',
    ...(typeof token === 'string' && token
      ? { launcher: createGithubDispatch({ token, ...(opts.dispatchBaseUrl ? { baseUrl: opts.dispatchBaseUrl } : {}) }) }
      : {}),
    catalogVersion: async () => {
      const meta = await snapshot.catalogMeta();
      return meta ? catalogVersionOf(meta) : null;
    },
    alarm: deps.alarm,
    log: deps.log,
  };
}

/** Which YouTube adapter a class uses (SPEC-12 AC-39, SPEC-22b, SPEC-21b): fake in test, real in production, real in rehearsal with a key. */
export { youtubeAdapterFor };

/**
 * The live wiring (SPEC-12): Postgres stores and leases, the configuration of `T2F_LIVE_CONFIG`, and the YouTube
 * source of `youtubeWiringFor` — the fake with `T2F_YOUTUBE_BASE_URL` in test, the real API with
 * `T2F_YOUTUBE_API_KEY` in production (SPEC-22b) and in a rehearsal that has the key (SPEC-21b). No source = no poller and no sources watch; a production process
 * without the key logs one line with the code only.
 */
function createLiveWiring(deps: Deps, payload: () => Promise<Payload>): LiveWiring {
  const parsed = parseLiveConfig(deps.env.vars.T2F_LIVE_CONFIG as string | undefined);
  if (!parsed.ok) throw new Error(`env: invalid ${parsed.failing.join(', ')}`);
  const youtube = youtubeWiringFor(deps.env.class, deps.env.vars);
  if (youtube.missing) deps.log.warn({ event: 'youtube_source', result: youtube.missing });
  return {
    store: createPayloadLiveStore({ payload, clock: deps.clock }),
    quota: createPayloadQuotaStore(payload),
    lease: createPgLiveLease({ payload, journal: createPayloadJournal(isRevertible), holderId: `${hostname()}:${process.pid}:${randomBytes(4).toString('hex')}` }),
    events: liveEventsFrom(createPayloadCorrectionReader(payload)),
    cfg: parsed.config,
    caller: { envClass: deps.env.class, adapter: youtube.adapter, ...(deps.env.class === 'rehearsal' && youtube.adapter === 'real' ? { wallNow: realClock.now } : {}) },
    ...(youtube.source ? { statuses: youtube.source } : {}),
  };
}

/**
 * The live status poller of one process (SPEC-12 AC-24, AC-43): a pass every 5 s on the server clock; only the
 * `live-poller` lease holder works. Not started without a status source. A failing pass raises a log-level alarm
 * (code only) and the ticker keeps going.
 */
export function startLivePoller(deps: Deps, intervalMs: number = LIVE_PASS_MS): Ticker | undefined {
  const live = deps.live;
  if (!live?.statuses) return undefined;
  const poller = createLivePoller({
    store: live.store,
    quota: live.quota,
    lease: live.lease,
    statuses: live.statuses,
    events: live.events,
    publisher: eventsOf(deps).publisher,
    alarm: deps.alarm,
    cfg: live.cfg,
    caller: live.caller,
    // SPEC-21a AC-10: approved candidates follow their source in the poller's transaction.
    follow: { streams: createPayloadStreamsStore({ payload: payloadOf(deps), clock: deps.clock }), journal: createPayloadJournal(isRevertible) },
  });
  const ticker = startTicker({
    tick: () => poller.tick(deps.clock.now()),
    onError: (err) => {
      const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
      deps.alarm.raise({ level: 'log', source: 'live', code: 'poller_tick_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
    },
    intervalMs,
  });
  return {
    async stop() {
      await ticker.stop();
      await poller.release().catch(() => {});
    },
  };
}

/**
 * The deps of the stream sources services (SPEC-21a S4) over the process deps — the one assembly of `SourcesDeps`
 * (the revert registry and the sources watch use it): the live and streams stores, the quota, the YouTube source
 * when one is wired (`LiveWiring.statuses` speaks statuses, channels, playlists and search), a journal marking rows
 * revertible, the outbox, the alarm and the server clock.
 */
export function sourcesDepsOf(deps: Deps): SourcesDeps {
  const live = liveOf(deps);
  return {
    live: live.store,
    streams: createPayloadStreamsStore({ payload: payloadOf(deps), clock: deps.clock }),
    quota: live.quota,
    ...(live.statuses ? { youtube: live.statuses } : {}),
    events: live.events,
    cities: worldCities(deps.alarm),
    journal: createPayloadJournal(isRevertible),
    publisher: eventsOf(deps).publisher,
    alarm: deps.alarm,
    clock: deps.clock,
    cfg: live.cfg,
    caller: live.caller,
  };
}

/**
 * The sources watch of the process deps (SPEC-21a [П-4]): the sources deps plus the lease and the YouTube source.
 * `undefined` without a YouTube source. `overrides` is for tests only (a scoped store, a test clock).
 */
export function streamsWatchOf(deps: Deps, overrides: Partial<WatchDeps> = {}): StreamsWatch | undefined {
  const live = deps.live;
  if (!live?.statuses) return undefined;
  const secret = pushSecretOf(deps.env.vars);
  const siteUrl = String(deps.env.vars.T2F_SITE_URL ?? 'https://time2fest.com');
  // The hub calls the public site back, so only the real YouTube subscribes.
  const push = secret !== undefined && youtubeAdapterFor(deps.env.class, deps.env.vars) === 'real' ? { subscribe: createPushSubscribe({ siteUrl, secret }) } : {};
  return createStreamsWatch({ ...sourcesDepsOf(deps), lease: live.lease, youtube: live.statuses, ...push, ...overrides });
}

/**
 * The sources watch ticker of one process (SPEC-21a [П-4]): a pass every `watchPassMs`; only the `live-sources` lease
 * holder works. Not started without a YouTube source. A failing pass raises a log-level alarm (code only).
 */
export function startStreamsWatch(deps: Deps, intervalMs?: number): Ticker | undefined {
  const watch = streamsWatchOf(deps);
  if (!watch) return undefined;
  const ticker = startTicker({
    tick: async () => {
      await watch.tick();
    },
    onError: (err) => {
      const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
      deps.alarm.raise({ level: 'log', source: 'live', code: 'watch_tick_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
    },
    intervalMs: intervalMs ?? (deps.live as NonNullable<Deps['live']>).cfg.watchPassMs,
  });
  return {
    async stop() {
      await ticker.stop();
      await watch.release().catch(() => {});
    },
  };
}

/** The review tab of the admin; `null` without an admin host. */
const reviewAdminUrl = (deps: Deps): string | null => (deps.env.vars.T2F_ADMIN_HOST ? `https://${String(deps.env.vars.T2F_ADMIN_HOST)}/admin?tab=live` : null);

const PLACES_TTL_MS = 5 * 60_000;
/** City, country and midnight of every event, read from the catalog at most every `PLACES_TTL_MS` per process deps. */
const placesCache = new WeakMap<Deps, { at: number; places: Promise<ReadonlyMap<string, ReviewPlace>> }>();
function reviewPlaces(deps: Deps): Promise<ReadonlyMap<string, ReviewPlace>> {
  const have = placesCache.get(deps);
  const at = performance.now();
  if (have && at - have.at < PLACES_TTL_MS) return have.places;
  const places = catalogStoreOf(deps).read().then(reviewPlacesFrom);
  placesCache.set(deps, { at, places });
  places.catch(() => placesCache.delete(deps));
  return places;
}

/** The deps of the stream review's decisions (SPEC-21b): the admin block, the agent API and the worker share them. */
export function reviewDepsOf(deps: Deps): ReviewDeps {
  return { ...sourcesDepsOf(deps), places: () => reviewPlaces(deps) };
}

/**
 * The judges of this environment (SPEC-21b): the cloud agent (`T2F_STREAM_REVIEW_FIRE_URL` + `_TOKEN`) and the API
 * reserve (`T2F_ANTHROPIC_API_KEY`). The `test` class never builds a real one; without either the owner decides alone.
 */
export function reviewJudgesOf(deps: Deps): Pick<ReviewWorkerDeps, 'cloud' | 'api'> {
  const v = deps.env.vars;
  if (deps.env.class === 'test') return {};
  const [url, token, apiKey] = [v.T2F_STREAM_REVIEW_FIRE_URL, v.T2F_STREAM_REVIEW_FIRE_TOKEN, v.T2F_ANTHROPIC_API_KEY];
  return {
    ...(url && token ? { cloud: createCloudFire({ url: String(url), token: String(token) }) } : {}),
    ...(apiKey
      ? {
          api: {
            judge: createApiJudge({ apiKey: String(apiKey), model: String(v.T2F_CLAUDE_REVIEW_MODEL ?? CLAUDE_REVIEW_MODEL) }),
            picture: createPictureSource(),
            dailyCalls: Number(v.T2F_CLAUDE_REVIEW_DAILY ?? 1_500),
          },
        }
      : {}),
  };
}

/** The owner's chat with buttons: the one of the alarms (`telegramRoute`); `undefined` without a bot or a chat. */
function ownerTelegramOf(deps: Deps): ReviewWorkerDeps['telegram'] {
  const route = telegramRoute(deps.env.class, deps.env.vars, isLoopbackUrl);
  if ('disabled' in route) return undefined;
  return { api: createReviewTelegram({ apiBase: route.apiBase, token: String(deps.env.vars.T2F_TELEGRAM_BOT_TOKEN).trim(), log: deps.log }), chatId: route.chatId };
}

/** Streamer Pass applications (2026-12-26): the owner's decisions and the letters; `undefined` without the bucket. */
export function applicationWorkOf(deps: Deps, overrides: Partial<ApplicationWorkDeps> = {}): ApplicationWork | undefined {
  const bucket = applicationsBucketOf(deps);
  if (!bucket) return undefined;
  return createApplicationWork({
    db: () => rightsDbOf(deps),
    bucket: () => bucket,
    streamers: streamersOf(deps),
    mail: () => deps.mail,
    siteUrl: () => String(deps.env.vars.T2F_SITE_URL ?? 'https://time2fest.com'),
    alarm: deps.alarm,
    log: deps.log,
    ...overrides,
  });
}
export function applicationBotOf(deps: Deps, overrides: Partial<ApplicationBotDeps> = {}): ApplicationBot | undefined {
  const [work, live] = [overrides.work ?? applicationWorkOf(deps), deps.live];
  if (!work || !live) return undefined;
  const telegram = ownerTelegramOf(deps);
  return createApplicationBot({ lease: live.lease, alarm: deps.alarm, ...(telegram ? { telegram } : {}), ...overrides, work });
}

/** The review worker of the process deps; the chat is the one of the alarms (`telegramRoute`). `overrides` is for tests. */
export function streamsReviewOf(deps: Deps, overrides: Partial<ReviewWorkerDeps> = {}): ReviewWorker | undefined {
  const live = deps.live;
  if (!live?.statuses) return undefined;
  const telegram = ownerTelegramOf(deps);
  return createReviewWorker({ ...reviewDepsOf(deps), lease: live.lease, adminUrl: reviewAdminUrl(deps), ...(telegram ? { telegram } : {}), ...reviewJudgesOf(deps), ...overrides });
}

/**
 * The owner's Telegram with buttons in one process: the stream review (SPEC-21b), the Streamer Pass applications
 * (2026-12-26) and the ONE long poll of the taps of both. Each works without the other: the poll belongs to the review when
 * there is one, else it is a poller of its own (a site without the stream search). Failures: code only.
 */
export function startStreamsReview(deps: Deps): Ticker | undefined {
  const bot = applicationBotOf(deps);
  const handlers: TapHandler[] = bot ? [bot] : [];
  const worker = streamsReviewOf(deps, { taps: handlers });
  if (!worker) return bot ? startApplicationsAlone(deps, bot) : undefined;
  const onError = (err: unknown) => {
    const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
    deps.alarm.raise({ level: 'log', source: 'live', code: 'review_tick_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
  };
  const pass = startTicker({ tick: () => worker.tick(), onError, intervalMs: REVIEW_PASS_MS });
  const poll = startTicker({ tick: () => worker.poll(), onError, intervalMs: 1_000 });
  const applications = bot ? startApplicationsTicker(deps, bot) : undefined;
  return {
    async stop() {
      bot?.stop();
      await worker.release().catch(() => {});
      await Promise.all([pass.stop(), poll.stop(), applications?.stop()]);
    },
  };
}

const applicationsFailed = (deps: Deps) => (err: unknown) => {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  deps.alarm.raise({ level: 'log', source: 'streamers', code: 'streamers/applications-tick-failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
};
const startApplicationsTicker = (deps: Deps, bot: ApplicationBot): Ticker => startTicker({ tick: () => bot.tick(), onError: applicationsFailed(deps), intervalMs: APPLICATIONS_TICK_MS });

function startApplicationsAlone(deps: Deps, bot: ApplicationBot): Ticker {
  const lease = (deps.live as NonNullable<Deps['live']>).lease;
  const telegram = ownerTelegramOf(deps);
  const abort = new AbortController();
  const sleep = (ms: number) => new Promise<void>((res) => void setTimeout(res, ms).unref?.());
  const applications = startApplicationsTicker(deps, bot);
  const poll = telegram && startTicker({ tick: createTapPoller({ telegram, lease, alarm: deps.alarm, handlers: [bot], signal: abort.signal, sleep }), onError: applicationsFailed(deps), intervalMs: 1_000 });
  return {
    async stop() {
      bot.stop();
      abort.abort();
      await Promise.all([applications.stop(), poll?.stop()]);
      await lease.release(TELEGRAM_LEASE).catch(() => {});
    },
  };
}

/**
 * The viewers ticker of one process (SPEC-12 AC-60): a pass every 30 s on real time; only the `live-viewers` lease
 * holder reads presence and publishes. A failing pass raises a log-level alarm (code only, never a count source)
 * and the ticker keeps going. Not started without the viewers wiring.
 */
export function startViewersTicker(deps: Deps, intervalMs: number = VIEWERS_PASS_MS): Ticker | undefined {
  const viewers = deps.live?.viewers;
  if (!viewers) return undefined;
  const ticker = startTicker({
    tick: async () => {
      await viewers.aggregator.tick();
    },
    onError: (err) => {
      const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
      deps.alarm.raise({ level: 'log', source: 'live', code: 'viewers_tick_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
    },
    intervalMs,
  });
  return {
    async stop() {
      await ticker.stop();
      await viewers.aggregator.release().catch(() => {});
    },
  };
}

/**
 * The catalog rebuild ticker of one process (SPEC-08 AC-61 … AC-63): every 15 s on the server clock. A failing
 * tick (database down) raises a log-level alarm (code only) and the ticker keeps going.
 */
export function startRebuildTicker(deps: Deps, intervalMs: number = REBUILD_TICK_MS): Ticker | undefined {
  const rebuild = deps.rebuild?.();
  if (!rebuild) return undefined;
  return startTicker({
    tick: () => tickRebuild(rebuild),
    onError: (err) => {
      const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
      deps.alarm.raise({ level: 'log', source: 'site', code: 'rebuild_tick_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
    },
    intervalMs,
  });
}

/**
 * Background work of one process: the internal-events delivery loop over the subscriber registry
 * (`testOnly` rows only in the `test` class). Called by `instrumentation.ts` once per process and
 * by integration helpers, which stop it themselves.
 */
export function startBackground(deps: Deps, subscribers: readonly EventSubscriber[] = subscriberRegistry): Promise<EventBus> {
  const uri = String(deps.env.vars.DATABASE_URI ?? '');
  return startEventBus({
    source: createPgEventSource({
      payload: payloadOf(deps),
      databaseUri: uri,
      channel: eventsOf(deps).channel,
      onError: (err) => {
        const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
        deps.alarm.raise({ level: 'log', source: 'events', code: 'listener_error', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
      },
    }),
    subscribers: subscribers.filter((s) => !s.testOnly || deps.env.class === 'test'),
    log: deps.log,
  });
}

/**
 * The unattended-mode ticker of one process (AC-32): `evaluate` every 10 s on the server clock. A
 * failing tick (database down) raises a log-level alarm (code only) and the ticker keeps going.
 */
export function startUnattendedTicker(deps: Deps, intervalMs?: number): Ticker {
  const unattended = unattendedDepsOf(deps);
  return startTicker({
    tick: () => evaluate(unattended, null),
    onError: (err) => {
      const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
      deps.alarm.raise({ level: 'log', source: 'unattended', code: 'tick_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
    },
    ...(intervalMs === undefined ? {} : { intervalMs }),
  });
}

/**
 * The clock refresh of one process (SPEC-07 AC-49, AC-50): loads the shared clock state now, then
 * every `intervalMs` (default 5 s) as a fallback to the `clock.changed` subscriber. A failed refresh
 * raises a log-level alarm (code only) and keeps the cache. Resolves to `undefined` in production
 * (no shared clock). Processes that start no background (CLI, tests) call it, or `refresh()`, themselves.
 */
export function startClockRefresher(deps: Deps, intervalMs?: number): Promise<ClockRefresh | undefined> {
  const shared = deps.sharedClock;
  if (!shared) return Promise.resolve(undefined);
  return startClockRefresh(shared, {
    onError: (err) => {
      const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
      deps.alarm.raise({ level: 'log', source: 'clock', code: 'refresh_failed', details: { pgCode: typeof code === 'string' ? code : 'unknown' } });
    },
    ...(intervalMs === undefined ? {} : { intervalMs }),
  });
}

/**
 * The presence intake sampler of one process (SPEC-14 [П-5], AC-14, AC-15): every 5 s one sample of this node at the
 * server clock's `now`, then the finalisation of every due window. Runs in every class, `test` included: a real
 * server process (`stack.mjs serve`, night-runs, e2e, the exclusive restart run) needs samples, or every window
 * reads `downtime/sample-gap`. Only `startProcessBackground` (a real server process) starts it; the integration
 * suites build deps directly and never call either, so no timer leaks into them — there the `presence-tick` door
 * drives the sampler. Door and ticker may both finalise a window: the record's unique key keeps the first one.
 * Failures raise `presence/finalise-failed` inside the services; an unexpected throw raises the same kind and the
 * ticker keeps going.
 */
export function startPresenceSampler(deps: Deps, intervalMs: number = SAMPLE_INTERVAL_MS): Ticker {
  const presence = presenceOf(deps);
  return startTicker({
    tick: async () => {
      const now = deps.clock.now();
      await presence.sampler.sampleOnce(now);
      await presence.finaliser.finaliseDue(now);
    },
    onError: () => {
      deps.alarm.raise({ level: 'log', source: 'presence', code: 'presence/finalise-failed', details: { stage: 'tick', node: presence.nodeId } });
    },
    intervalMs,
  });
}

/** How often a server process gives the stamps no page asked for (`stamps.sweep`). */
export const STAMP_SWEEP_MS = 5_000;

/** The stamps of people who left the page before it asked for one; several nodes at once are safe (one row per stamp). */
export function startStampSweeper(deps: Deps, intervalMs: number = STAMP_SWEEP_MS): Ticker {
  const { stamps } = presenceOf(deps);
  return startTicker({
    tick: async () => {
      const count = await stamps.sweep(deps.clock.now());
      if (count > 0) deps.log.info({ event: 'metric', metric: 'stamps.swept', count });
    },
    onError: () => {
      deps.log.warn({ event: 'stamp_sweep', result: 'failed' });
    },
    intervalMs,
  });
}

/**
 * The chat ticker of one process (SPEC-15 W13, [П-3]): every 250 ms the aggregated reaction updates and the chat
 * observers' `tick`, at the server clock's `now`. Not started in `test`: there the `chat-flush` door drives the same
 * tick (`chatOf(deps).flushNow`), so tests decide when updates go out. Only `startProcessBackground` starts it; an
 * unexpected throw writes one warn line (no text, no ids) and the ticker keeps going.
 */
export function startChatTicker(deps: Deps, intervalMs: number = UPDATE_TICK_MS): Ticker {
  const chat = chatOf(deps);
  return startTicker({
    tick: () => chat.tick(deps.clock.now()),
    onError: () => {
      deps.log.warn({ event: 'chat_tick', result: 'failed' });
    },
    intervalMs,
  });
}

/**
 * The hold sweeper of one process (SPEC-16 [П-3], AC-10): every second, held rows of new authors without a decision
 * 5 s after `held_at` (slow AI, or a node that restarted) are decided by the fallback filter. Started in every class
 * (a local `test` stack needs it too); tests that freeze the clock call `chatOf(deps).hold.sweep(now)` themselves.
 * The conditional UPDATE is the only gate, so several nodes sweeping at once decide each row once.
 */
export function startChatHoldTicker(deps: Deps, intervalMs: number = HOLD_SWEEP_MS): Ticker {
  const chat = chatOf(deps);
  return startTicker({
    tick: async () => {
      await chat.hold.sweep(deps.clock.now());
    },
    onError: () => {
      deps.log.warn({ event: 'chat_hold_sweep', result: 'failed' });
    },
    intervalMs,
  });
}

/** The chat re-reads the stored unattended mode every this many slow-mode passes (≈ 10 s; AC-45, a missed event). */
export const CHAT_MODE_REFRESH_PASSES = 10;

/**
 * The slow-mode ticker of one process (SPEC-16 [П-5], [П-6]; AC-20 … AC-23, AC-43 … AC-45): every second the effective
 * slow mode of the followed rooms, one `slow-mode` event per change across nodes (fast-store claim). Its first pass
 * and every 10th re-read the stored unattended mode (boot ≤ 10 s, and the net under a missed `unattended.changed`).
 * Like the chat ticker, not started in `test` unless `T2F_CHAT_TICKER=1`: tests call `chatOf(deps).slowMode.tick(now)`
 * and `chatOf(deps).mode.refresh()` themselves.
 */
export function startChatSlowTicker(deps: Deps, intervalMs: number = SLOW_TICK_MS): Ticker {
  const chat = chatOf(deps);
  let pass = 0;
  return startTicker({
    tick: async () => {
      if (pass % CHAT_MODE_REFRESH_PASSES === 0) await chat.mode.refresh();
      pass += 1;
      await chat.slowMode.tick(deps.clock.now());
    },
    onError: () => {
      deps.log.warn({ event: 'chat_slow_tick', result: 'failed' });
    },
    intervalMs,
  });
}

/**
 * The payments runner ticker of one process (SPEC-17 [П-5], W17): every 5 s `tick(server now)`; each job is spaced by
 * its interval and leased in the fast store. Started in every class (the `test` stack retries the inbox too).
 */
export function startPaymentsTicker(deps: Deps, intervalMs: number = PAYMENTS_TICK_MS): Ticker {
  const runner = paymentsRunnerOf(deps);
  return startTicker({
    tick: async () => {
      await runner.tick(deps.clock.now());
    },
    onError: () => {
      deps.log.warn({ event: 'payments_tick', result: 'failed' });
    },
    intervalMs,
  });
}

/**
 * The rating snapshot ticker of one process (SPEC-19 W46, AC-48/AC-49): every 5 s `tick(server now)` under the
 * runner's lease. Started in every class; tests drive single ticks through the `rating-tick` door.
 */
export function startRatingTicker(deps: Deps, intervalMs: number = RATING_TICK_MS): Ticker {
  const runner = ratingRunnerOf(deps);
  return startTicker({
    tick: async () => {
      await runner.tick(deps.clock.now());
    },
    onError: () => {
      deps.log.warn({ event: 'rating_tick', result: 'failed' });
    },
    intervalMs,
  });
}

/** Starts the ops runner of `deps` (SPEC-13b [П-5]) on its ticker; `undefined` without ops. */
export function startOpsTickerOf(deps: Deps, intervalMs?: number): OpsRunner | undefined {
  if (!deps.ops || !deps.opsRunner) return undefined;
  return startOpsTicker(deps.opsRunner, { ops: deps.ops, alarm: deps.alarm, log: deps.log }, intervalMs);
}

/**
 * Starts the process background once. First the shared clock is loaded (so nothing below starts
 * on a stale clock), then the internal-events delivery loop (a failed start, database down, is
 * retried every 5 s) and the unattended-mode ticker; once the delivery loop runs (so the
 * recompute rows reach it), the moment scheduler. Only `instrumentation.ts` calls it — never a CLI.
 */
export function startProcessBackground(): void {
  const g = globalThis as unknown as Record<symbol, true | Ticker | ClockRefresh | { stop(): Promise<void> } | undefined>;
  if (g[BACKGROUND_KEY]) return;
  g[BACKGROUND_KEY] = true;
  const attempt = () => {
    const deps = getDeps();
    startBackground(deps).then(() => deps.scheduler?.start(), () => {
      deps.alarm.raise({ level: 'log', source: 'events', code: 'background_start_failed' });
      setTimeout(attempt, BACKGROUND_RETRY_MS).unref?.();
    });
  };
  const rest = (refresher?: ClockRefresh) => {
    g[CLOCK_REFRESH_KEY] = refresher;
    g[UNATTENDED_TICKER_KEY] = startUnattendedTicker(getDeps());
    g[REBUILD_TICKER_KEY] ??= startRebuildTicker(getDeps());
    g[LIVE_POLLER_KEY] ??= startLivePoller(getDeps());
    g[LIVE_VIEWERS_KEY] ??= startViewersTicker(getDeps());
    g[STREAMS_WATCH_KEY] ??= startStreamsWatch(getDeps());
    g[STREAMS_REVIEW_KEY] ??= startStreamsReview(getDeps());
    g[OPS_TICKER_KEY] ??= startOpsTickerOf(getDeps());
    g[PRESENCE_SAMPLER_KEY] ??= startPresenceSampler(getDeps());
    g[STAMP_SWEEPER_KEY] ??= startStampSweeper(getDeps());
    g[PAYMENTS_TICKER_KEY] ??= startPaymentsTicker(getDeps());
    g[RATING_TICKER_KEY] ??= startRatingTicker(getDeps());
    g[STREAM_NOTIF_TICKER_KEY] ??= startStreamNotifTicker(getDeps());
    // `test` drives the tick through the `chat-flush` door, unless `T2F_CHAT_TICKER=1` (P4b stack proof).
    if (getDeps().env.class !== 'test' || getDeps().env.vars.T2F_CHAT_TICKER === '1') {
      g[CHAT_TICKER_KEY] ??= startChatTicker(getDeps());
      g[CHAT_SLOW_TICKER_KEY] ??= startChatSlowTicker(getDeps());
    } else {
      // `test` without the tickers still reads the unattended mode at boot (AC-45); events keep it current.
      void chatOf(getDeps()).mode.refresh();
    }
    g[CHAT_HOLD_TICKER_KEY] ??= startChatHoldTicker(getDeps());
    if (!g[MODERATION_TIMERS_KEY]) {
      pageMissingAiKeys(getDeps());
      g[MODERATION_TIMERS_KEY] = startModerationTimers(getDeps());
    }
    attempt();
  };
  // A failed refresh is reported by the refresher itself; the rest starts in either case.
  void startClockRefresher(getDeps()).then(rest, () => rest());
}

/** The lazy Payload accessor of deps built by `createDeps`. For the composition root and tests only. */
export function payloadOf(deps: Deps): () => Promise<Payload> {
  const payload = (deps as unknown as Record<symbol, (() => Promise<Payload>) | undefined>)[PAYLOAD_KEY];
  if (!payload) throw new Error('deps: not built by createDeps');
  return payload;
}

/** The row store the test doors seed through, over the Payload of `deps`. */
export function seedStoreOf(deps: Deps): SeedStore {
  // Resolved on first use, so building the doors never needs Payload.
  return createPayloadSeedStore(() => payloadOf(deps)());
}

/** The process dependencies, built once from `process.env`. */
export function getDeps(): Deps {
  const g = globalThis as unknown as Record<symbol, Deps | undefined>;
  return (g[DEPS_KEY] ??= createDeps(process.env));
}

/** The edge gate of `deps` (SPEC-05): active in rehearsal/production, and in test with a secret. */
export function edgeGateOf(deps: Deps): EdgeGate {
  const secret = deps.env.vars.T2F_EDGE_SECRET;
  const previousSecret = deps.env.vars.T2F_EDGE_SECRET_PREVIOUS;
  return createEdgeGate({
    envClass: deps.env.class,
    secret: typeof secret === 'string' ? secret : undefined,
    previousSecret: typeof previousSecret === 'string' ? previousSecret : undefined,
    salts: daySalts({ fast: deps.redis, clock: deps.clock }),
    clock: deps.clock,
  });
}

/** `first`, and when it finds nobody, the resolver `second()` (read per call). */
function withFallback(first: SubjectResolver, second: () => SubjectResolver | undefined): SubjectResolver {
  return {
    async resolve(req) {
      return (await first.resolve(req)) ?? (await second()?.resolve(req)) ?? null;
    },
  };
}

/** The dispatcher for `deps`: production routes, plus the doors when `shouldLoadDoors`. */
export async function buildDispatcher(deps: Deps, routes: readonly RouteRow[] = routeRegistry): Promise<Dispatcher> {
  const doors = shouldLoadDoors(deps.env) ? (await import('./test-doors/index')).createDoors(deps, seedStoreOf(deps)) : undefined;
  // With the doors only: the routes see `deps` plus the doors' own subject resolver (AC-57) — the remembered test
  // subject first, else the session's (SPEC-10 AC-30); `deps` itself stays as built.
  const served: Deps = doors
    ? Object.create(deps, { subjects: { value: withFallback(doors.subjects, () => deps.subjects), enumerable: true } })
    : deps;
  return createDispatcher({ routes: [...routes, ...(doors?.routes ?? [])], middleware: middlewareRegistry, deps: served, edge: edgeGateOf(deps) });
}

/**
 * The Access gate for `deps` (AC-1 … AC-10). An invalid config refuses boot earlier
 * (`instrumentation.ts`); here it fails closed (no config → every gated path is 403). The test
 * signer is reached only through the dynamic `import()` of the `test-signer:` branch, and only
 * in the `test` class.
 */
export async function buildAccessGate(deps: Deps, raw: RawEnv): Promise<AccessGate> {
  const parsed = parseAccessConfig(raw, deps.env.class);
  const config = parsed.ok ? parsed.config : undefined;
  let keys: JWTVerifyGetKey | undefined;
  if (config?.jwks.kind === 'test-signer' && deps.env.class === 'test') {
    const { getTestSigner } = await import('./adapters/testSigner');
    keys = localKeys(await getTestSigner());
  } else if (config?.jwks.kind === 'remote') {
    keys = remoteKeys(config.jwks.url);
  }
  const verifier = keys
    ? createAccessVerifier({ issuer: config?.issuer ?? '', audience: config?.audience ?? '', keys, alarm: deps.alarm })
    : { verify: async () => ({ ok: false, reason: 'invalid' }) as const };
  return createAccessGate({ config: keys ? config : undefined, verifier, denyLog: createDenyLog(deps.log, realClock), cls: deps.env.class });
}

/** The Access gate of the process, built once. */
export function getAccessGate(): Promise<AccessGate> {
  const g = globalThis as unknown as Record<symbol, Promise<AccessGate> | undefined>;
  return (g[ACCESS_GATE_KEY] ??= buildAccessGate(getDeps(), process.env));
}

/** The identity marker of the process (its key is per process). */
export function getIdentityMarker(): IdentityMarker {
  return createIdentityMarker(realClock);
}

/** The dispatcher of the process, built once. */
export function getDispatcher(): Promise<Dispatcher> {
  const g = globalThis as unknown as Record<symbol, Promise<Dispatcher> | undefined>;
  return (g[DISPATCHER_KEY] ??= buildDispatcher(getDeps()));
}
