/**
 * Test-door registry (AC-32, AC-35 … AC-38, AC-62; SPEC-07 AC-67, AC-68): sorted, unique rows under
 * `/api/_test/*` — 45 rows (SPEC-19 W46: + `rating-tick`, `test-doors/rating.ts`; SPEC-19 W21: + `notif-create`, `test-doors/notifications.ts`; SPEC-17 W32: the old payment-provider stub became `payments-config` + `payments-tick`, `test-doors/payments.ts`; SPEC-16 W41: + `chat-ai`, `chat-spike`; SPEC-15 W37: four `chat-*` rows, `test-doors/chat.ts`; SPEC-12 W38: the `video-status` stub became the `live` door; SPEC-13b W18: + `ops-tick`;
 * SPEC-10 W26–W27: the `last-code` stub became `auth-last-code` under `/api/_test/auth/`, + `auth-expire-code`,
 * `auth-google-user`, `auth-write-probe`, `mail-counter`, `auth-free-gap`, `mail-break-delivery`; SPEC-11 W34: six `rights-*`
 * rows, `test-doors/rights.ts`; SPEC-14 W21–W22: four `presence-*` rows, `test-doors/presence.ts`). Evaluated only in the `test` class with `T2F_TEST_DOORS=1` (see
 * `shouldLoadDoors`). `reset` empties this worktree's data (run records and scheduler runs included)
 * and seeds it (AC-47); `fixtures` applies one named fixture row of the seed registry.
 */
import {
  TestClockSetSchema,
  TestFixturesBodySchema,
  type TestClockSet,
  type TestFixturesBody,
} from '@time2fest/contracts/schemas';
import type { ZodType } from 'zod';
import type { TestClock } from '../clock';
import { failure } from '../endpoints/pipeline';
import { accessTokenDoor } from './accessToken';
import { adminTestSliceDoor } from './adminTestSlice';
import { alarmDoor } from './alarm';
import { authDoors, clearAuthTables, mailBreakDeliveryDoorRow, mailCounterDoorRow, restoreDelivery } from './auth';
import { chatDoors, clearChatTables } from './chat';
import type { Ctx, Deps, HttpMethod, Outcome } from '../endpoints/types';
import { assertRegistry } from '../platform/registry';
import type { SeedStore } from '../ports';
import { collectionRegistry } from '../registries/collections';
import { clearRunFault } from '../scheduler/recorder';
import { resetWorktree, runSeed, type ResettableCollection } from '../seed/index';
import { seedRegistry, type SeedRow } from '../seed/registry';
import { edgeEchoDoors } from './edgeEcho';
import { liveDoor } from './live';
import { moderationDoor } from './moderation';
import { clearNotificationsTables, notifCreateDoor } from './notifications';
import { opsTickDoor } from './ops';
import { clearPaymentsTables, paymentsDoors } from './payments';
import { clearPresenceTables, presenceDoors } from './presence';
import { clearRatingTables, ratingTickDoor } from './rating';
import { realtimeTokenDoor, type TestSubjects } from './realtimeToken';
import { clearRightsTables, restoreLinkFault, rightsDoors } from './rights';
import { schedulerDoors } from './scheduler';
import { siteDoor } from './site';

/** What a door may use beyond the request context. */
export interface DoorTools {
  clock: TestClock;
  /** The seed's row store; doors never see Payload itself. */
  seed: SeedStore;
  /** The current realtime test subject of this doors construction (AC-57). */
  subjects: TestSubjects;
  /** The composition root's deps (the ones the sign-in hooks read), not the served per-dispatcher view. */
  deps: Deps;
}

export interface DoorRow {
  key: string;
  method: HttpMethod;
  path: string;
  body?: ZodType;
  /** Breaks a shared dependency: runs only while this worktree holds the exclusive lock (AC-33). */
  dependencyBreaking?: true;
  /** The edge probe door only (SPEC-05 W16): copied to the route row, see `RouteRow.edgeProbe`. */
  edgeProbe?: true;
  /** Copied to the route row, see `RouteRow.subject` (SPEC-10 write probe). */
  subject?: 'required';
  handler(ctx: Ctx, tools: DoorTools): Promise<Outcome>;
}

/**
 * `POST /api/_test/reset`: own rows and prefixed keys emptied, clock real, seed applied (AC-47, AC-39).
 * SPEC-07: `run-records` and `scheduler-runs` are resettable collections; an armed scheduler fault is
 * dropped, a paused scheduler resumes and reloads its moments from the new seed.
 */
export function resetDoor(
  rows: readonly SeedRow[] = seedRegistry,
  collections: readonly ResettableCollection[] = collectionRegistry,
): DoorRow {
  return {
    key: 'reset',
    method: 'POST',
    path: '/api/_test/reset',
    async handler(ctx, { clock, seed, subjects, deps }) {
      await resetWorktree({
        store: seed,
        fast: ctx.deps.redis,
        redisPrefix: ctx.env.vars.T2F_REDIS_PREFIX,
        clock,
        collections,
        rows: rows.filter((r) => !r.fixture),
      });
      // SPEC-10: users, sessions, accounts and codes of Better Auth (`auth:*`, `mail:*` keys went with the prefix above).
      await clearAuthTables(ctx.deps);
      // SPEC-11: passes, bans, profiles (`ban:*` keys went with the prefix above); an armed link fault is dropped.
      await clearRightsTables(ctx.deps);
      restoreLinkFault();
      // SPEC-14: stamps, proofs, achievements, the health log, author ids; the fault switch is dropped (`pr:*` went above).
      await clearPresenceTables(ctx.deps);
      restoreDelivery();
      // SPEC-15: messages, reactions, room settings, update markers, the fault switch (`chat:*` went with the prefix above);
      // SPEC-16: reports, queue items, translations, held rows; the controllable AI back to `ok`.
      await clearChatTables(ctx.deps);
      // SPEC-17: orders and payment events, the Creem base back to the env, autopause / card-testing / reconcile marks.
      await clearPaymentsTables(ctx.deps, deps);
      // SPEC-19: notifications and their settings.
      await clearNotificationsTables(ctx.deps);
      // SPEC-19 part B: rating votes and the snapshot state.
      await clearRatingTables(ctx.deps);
      subjects.clear();
      clearRunFault();
      ctx.deps.scheduler?.resume();
      ctx.deps.scheduler?.recompute();
      return { ok: true, value: {} };
    },
  };
}

/** `POST /api/_test/fixtures`: applies the fixture row of that name; an unknown name is `not_found`. */
export function fixturesDoor(rows: readonly SeedRow[] = seedRegistry): DoorRow {
  return {
    key: 'fixtures',
    method: 'POST',
    path: '/api/_test/fixtures',
    body: TestFixturesBodySchema,
    async handler(ctx, { seed }) {
      const { name } = ctx.body as TestFixturesBody;
      const row = rows.find((r) => r.fixture && r.key === name);
      if (!row) return failure('not_found');
      await runSeed(seed, [row]);
      return { ok: true, value: {} };
    },
  };
}

export const doorRegistry: readonly DoorRow[] = [
  accessTokenDoor,
  adminTestSliceDoor,
  alarmDoor,
  ...authDoors,
  ...chatDoors,
  {
    key: 'clock-get',
    method: 'GET',
    path: '/api/_test/clock',
    async handler(_ctx, { clock }) {
      return { ok: true, value: clock.state() };
    },
  },
  {
    key: 'clock-set',
    method: 'POST',
    path: '/api/_test/clock',
    body: TestClockSetSchema,
    async handler(ctx, { clock }) {
      await clock.set(ctx.body as TestClockSet);
      return { ok: true, value: clock.state() };
    },
  },
  ...edgeEchoDoors,
  fixturesDoor(),
  liveDoor,
  mailBreakDeliveryDoorRow,
  mailCounterDoorRow,
  moderationDoor,
  notifCreateDoor,
  opsTickDoor,
  ...paymentsDoors,
  ...presenceDoors,
  ratingTickDoor,
  realtimeTokenDoor,
  resetDoor(),
  ...rightsDoors,
  ...schedulerDoors,
  siteDoor,
];

assertRegistry('test-doors', doorRegistry, (d) => d.key);
