/**
 * Composition of the payments module (SPEC-17; review A17-03, A17-04, A17-05). One bundle per process root deps:
 * the Creem client, the autopause, the card-testing guard, the reconciliation, the service, the refunds, the consent
 * mail, the processor and the runner are built ONCE and share their parts (the processor and the runner hold the same
 * `refunds`; one runner `holderId` per process). Served deps (`Object.create(root, …)`, the dispatcher and the doors)
 * resolve to the same root, so the ticker (root) and the requests (served) use one bundle. The application ring must
 * not import endpoints, so the wiring lives here; `deps.ts` re-exports the accessors.
 * Ports: the rights pool, the server clock, the site record, personal channels through `deps.realtime.publisher`
 * (the same path as the session and chat events; `eventsOf` is the internal events port), mail through `mailOf`.
 */
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { saleEndAt } from '../domain/payments/saleWindow';
import { rightsDbOf } from '../auth/pool';
import { CAP_PAY_ACTOR, createAutopause, type Autopause } from '../payments/health';
import { createCardTesting, type CardTesting } from '../payments/cardTesting';
import { consentMailRetryJob, createConsentMail, type ConsentMail } from '../payments/consentMail';
import { expireJob } from '../payments/expire';
import { creemFromEnv } from '../payments/fromEnv';
import type { CreemPort } from '../payments/ports';
import type { OrderEventsPort } from '../payments/events';
import { createMetaCapi } from '../payments/metaCapi';
import { createProcessor, type Processor } from '../payments/process';
import { publishOrder } from '../payments/publish';
import { createReconcile, type Reconcile } from '../payments/reconcile';
import { createRefunds, refundRetryJob, type PaymentsMailPort, type Refunds } from '../payments/refunds';
import { createPaymentsRunner, inboxRetryJob, type PaymentsRunner } from '../payments/runner';
import { createPaymentsService, type PaymentsService, type PaymentsServiceDeps } from '../payments/service';
import { createGiftsService, type GiftsService } from '../gifts/service';
import { ownerIdOf } from '../auth/owner';
import { createStreamersOnline } from '../streamers/online';
import { createStreamersService, type StreamersService } from '../streamers/service';
import { newAuthorId } from '../presence/authorIds';
import { processSingleton } from '../platform/singleton';
import { DEFAULT_MAIL_FROM } from '../registries/env';
import { toggle as toggleSite } from '../site/service';
import { eventsOf, mailOf, moderationOf, rightsOf, rootDepsOf, seasonCtxOf, siteOf } from './deps';
import type { Deps } from './types';

export interface PaymentsBundle {
  /** The Creem client of the active mode (rebuilt when the `payments-config` door moves the test base). */
  creem(): CreemPort | undefined;
  /** A fresh copy of the service ports (tests spread it with their own clock). */
  serviceDeps(): PaymentsServiceDeps;
  autopause: Autopause;
  cardTesting: CardTesting;
  reconcile: Reconcile;
  service: PaymentsService;
  refunds: Refunds;
  consentMail: ConsentMail;
  processor: Processor;
  runner: PaymentsRunner;
  /** SPEC-26: gift orders, the link and its activation. */
  gifts: GiftsService;
  /** SPEC-27: the streamer tier, the public directory, pictures and invitations. */
  streamers: StreamersService;
}

const bundles = processSingleton('deps.paymentsBundle', () => new WeakMap<Deps, PaymentsBundle>());
/** The Creem base set by the `payments-config` test door (SPEC-17 W32); honoured in the `test` class only. */
const creemTestBase = processSingleton('deps.creemTestBase', () => ({ base: null as string | null }));

/** Points every Creem client of this process at `base` (a loopback fake; `null` = back to the env). `test` class doors only. */
export function setCreemTestBase(base: string | null): void {
  creemTestBase.base = base;
}

export function creemTestBaseOf(): string | null {
  return creemTestBase.base;
}

function build(deps: Deps): PaymentsBundle {
  const db = () => rightsDbOf(deps);
  const now = () => deps.clock.now();
  const fast = () => deps.redis;
  const alarm = { raise: (a: Parameters<Deps['alarm']['raise']>[0]) => deps.alarm.raise(a) };
  const log = { info: (f: Record<string, unknown>) => deps.log.info(f), warn: (f: Record<string, unknown>) => deps.log.warn(f) };
  const passes = () => rightsOf(deps).passes;
  const mode = deps.env.vars.CREEM_MODE === 'live' ? 'live' : 'test';

  let creemHit: { client: CreemPort | undefined; base: string | null } | undefined;
  const creem = (): CreemPort | undefined => {
    const base = deps.env.class === 'test' ? creemTestBase.base : null;
    if (creemHit === undefined || creemHit.base !== base) {
      const vars = base === null ? deps.env.vars : { ...deps.env.vars, CREEM_API_BASE: base };
      creemHit = { client: creemFromEnv(vars, mode, (r) => autopause.onOutcome(r)), base };
    }
    return creemHit.client;
  };

  const productId = typeof deps.env.vars.CREEM_PRODUCT_PASS_ID === 'string' ? deps.env.vars.CREEM_PRODUCT_PASS_ID : undefined;
  const autopause = createAutopause({
    fast,
    now,
    site: () => siteOf(deps).store.read(),
    toggle: (value, reason) => toggleSite(siteOf(deps), null, CAP_PAY_ACTOR, { key: 'payments', value, reason }, 'auto'),
    creem,
    productId: () => productId,
    alarm,
    log,
  });
  const cardTesting = createCardTesting({
    fast,
    memory: () => deps.memory,
    db,
    passes: { view: (input) => passes().view(input) },
    alarm,
    log: { info: log.info },
  });
  const reconcile = createReconcile({ db, creem, fast, alarm, log });

  const saleEnd = Date.parse(String(deps.env.vars.T2F_PASS_SALE_END ?? '2027-01-01T14:00:00Z'));
  // The env registry already refuses a malformed value at boot (z.iso.datetime); this guard keeps a bad value that
  // slipped past it (a test double, a hand-built env) from silently closing or opening the sale (security review S10).
  if (!Number.isFinite(saleEnd)) throw new Error('T2F_PASS_SALE_END is not a valid ISO instant');
  // SPEC-26: the gifts service shares the rights pool, the clock and the passes; `signInGate` is the payments one (late-bound).
  const gifts = createGiftsService({
    db,
    now,
    seasonEnd: () => seasonCtxOf(deps).currentEndMs,
    signInGate: (input) => service.signInGate(input),
    passes: {
      view: (input) => passes().view(input),
      passOwnedByEmail: (email) => passes().passOwnedByEmail(email),
      grantPass: (input) => passes().grantPass(input),
      revokePass: (grantRef) => passes().revokePass(grantRef),
    },
    newId: () => randomUUID(),
    log,
  });
  // SPEC-27: shares the pool, the clock and the passes; the gate and the sale are the payments ones (late-bound).
  const streamers = createStreamersService({
    db,
    now,
    season: () => seasonCtxOf(deps),
    signInGate: (input) => service.signInGate(input),
    sale: () => service.streamerSale(),
    passes: { grantPass: (input) => passes().grantPass(input), revokePass: (grantRef) => passes().revokePass(grantRef) },
    profiles: {
      get: (subject, country) => rightsOf(deps).profiles.get(subject, country),
      patch: (subject, patch, country) => rightsOf(deps).profiles.patch(subject, patch, country),
    },
    verdict: () => moderationOf(deps).verdict,
    newAuthorId,
    online: createStreamersOnline(fast),
    ownerId: ownerIdOf(deps.env),
    newId: () => randomUUID(),
    log,
  });
  const serviceDeps = (): PaymentsServiceDeps => ({
    db,
    now,
    creem,
    site: () => siteOf(deps).store.read(),
    // SPEC-22a AC-28: after the holiday the sale reopens for the next one (its sale end, a year on).
    saleEnd: () => saleEndAt(now(), saleEnd, seasonCtxOf(deps)),
    passes: { passOwnedByEmail: (email) => passes().passOwnedByEmail(email), view: (input) => passes().view(input) },
    cardTesting,
    publish: (accountId, order) => publishOrder({ publisher: () => deps.realtime?.publisher, log: deps.log }, accountId, order),
    accounts: { hasNick: (subject) => rightsOf(deps).profiles.hasNick(subject) },
    gifts,
    streamers,
    newId: () => randomUUID(),
    log: { warn: log.warn },
  });
  const service = createPaymentsService(serviceDeps());

  // Read at send time: a test may swap `deps.mail`.
  const mail: PaymentsMailPort = {
    service: () => (deps.mail === undefined ? undefined : mailOf(deps)),
    from: () => String(deps.env.vars.T2F_MAIL_FROM ?? DEFAULT_MAIL_FROM),
  };
  // SPEC-19 W11: `payments.order-changed` through the internal events port (absent without the event log).
  const events: OrderEventsPort = {
    internal: () => (deps.events === undefined ? undefined : eventsOf(deps).publisher),
    season: () => seasonCtxOf(deps),
  };
  const refunds = createRefunds({ db, now, creem, mail, events, alarm, log });
  const consentMail = createConsentMail({ db, now, mail, log, gifts });
  // Meta Conversions API (2026-12-21): live mode only, token from the env, read at send time.
  const marketing = createMetaCapi({
    db,
    now,
    live: () => mode === 'live',
    token: () => (typeof deps.env.vars.META_CAPI_TOKEN === 'string' ? deps.env.vars.META_CAPI_TOKEN : undefined),
    testEventCode: () => (typeof deps.env.vars.META_CAPI_TEST_EVENT_CODE === 'string' ? deps.env.vars.META_CAPI_TEST_EVENT_CODE : undefined),
    log,
  });
  const processor = createProcessor({
    db,
    now,
    payments: service,
    passes: {
      view: (input) => passes().view(input),
      passOwnedByEmail: (email) => passes().passOwnedByEmail(email),
      grantPass: (input) => passes().grantPass(input),
      revokePass: (grantRef) => passes().revokePass(grantRef),
    },
    refunds,
    consentMail,
    events,
    alarm,
    log,
    gifts,
    streamers,
    marketing,
  });
  const runner = createPaymentsRunner({
    jobs: [
      autopause.job,
      inboxRetryJob({ db, processor, alarm, log: { warn: log.warn } }),
      refundRetryJob({ db, refunds, alarm, log }),
      consentMailRetryJob({ db, consentMail, alarm, log }),
      expireJob({ db, creem, payments: service, cardTesting, fast, alarm, log }),
      reconcile.job,
    ],
    fast,
    log: { warn: log.warn },
    holderId: `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
  });
  return { creem, serviceDeps, autopause, cardTesting, reconcile, service, refunds, consentMail, processor, runner, gifts, streamers };
}

/** The payments bundle of the process root of `served` (built once). */
export function paymentsBundleOf(served: Deps): PaymentsBundle {
  const deps = rootDepsOf(served);
  let built = bundles.get(deps);
  if (built === undefined) {
    built = build(deps);
    bundles.set(deps, built);
  }
  return built;
}

/** The Creem client (SPEC-17 [А1]): the mode's key and `CREEM_API_BASE` (test class only) from the env. */
export const creemOf = (deps: Deps): CreemPort | undefined => paymentsBundleOf(deps).creem();
/** The ports of the payments service (SPEC-17 W11), a fresh copy. */
export const paymentsDepsOf = (deps: Deps): PaymentsServiceDeps => paymentsBundleOf(deps).serviceDeps();
/** The Creem failure window and the payments autopause (SPEC-17 W25, [П-8]). */
export const autopauseOf = (deps: Deps): Autopause => paymentsBundleOf(deps).autopause;
/** The card-testing guard (SPEC-17 W26, [П-9]). */
export const cardTestingOf = (deps: Deps): CardTesting => paymentsBundleOf(deps).cardTesting;
/** The reconciliation with Creem (SPEC-17 W29, AC-39). */
export const reconcileOf = (deps: Deps): Reconcile => paymentsBundleOf(deps).reconcile;
/** The payments service. */
export const paymentsOf = (deps: Deps): PaymentsService => paymentsBundleOf(deps).service;
/** Auto-refunds (SPEC-17 W19). */
export const paymentsRefundsOf = (deps: Deps): Refunds => paymentsBundleOf(deps).refunds;
/** The consent-confirmation mail (SPEC-17 W54). */
export const consentMailOf = (deps: Deps): ConsentMail => paymentsBundleOf(deps).consentMail;
/** The Creem event processor (SPEC-17 W16). */
export const paymentsProcessorOf = (deps: Deps): Processor => paymentsBundleOf(deps).processor;
/**
 * The payments runner (SPEC-17 [П-5], W17): its jobs over the server clock; ticked by the process background
 * (`startPaymentsTicker` in `container.ts`) and the `payments-tick` door. No timer here.
 */
export const paymentsRunnerOf = (deps: Deps): PaymentsRunner => paymentsBundleOf(deps).runner;
/** The gift pass service (SPEC-26). */
export const giftsOf = (deps: Deps): GiftsService => paymentsBundleOf(deps).gifts;
/** The Streamer Pass service (SPEC-27). */
export const streamersOf = (deps: Deps): StreamersService => paymentsBundleOf(deps).streamers;
