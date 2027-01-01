/**
 * Subject-data registry (AC-57, AC-62): one row per capability that stores data about a
 * subject, sorted by `capability`. Empty in SPEC-02; domain waves add their rows.
 * SPEC-10: `auth` (handler; callers run the registry through `runSubjectDataInScope`, the handler reads deps from the
 * auth scope) and `auth-codes` (declarative: a sign-in code lives 10 min).
 * SPEC-11: handlers `bans`, `passes`, `profile` (`rights/subjectData.ts`, wired to the scope in `auth/subjectData.ts`).
 *   2026-12-18: `profile` also covers the schedule share links (`schedule_shares`: export `scheduleShares`, erase deletes).
 * SPEC-14: handler `stamps` (`presence/subjectData.ts`, same scope wiring) and declarative `presence-beats` (Redis beat
 * keys, TTL 48 h, `presence/intake.ts` `PRESENCE_KEY_TTL_MS`).
 * SPEC-15: handler `chat` (`chat/subjectData.ts`; messages and reactions over `chatOf` of the scope's deps).
 * SPEC-16: the `chat` handler also covers reports, held messages and the translation cache (AC-52, AC-53); declarative
 * `chat-reports` states the retention of reports (30 days after the holiday; purge job SPEC-20).
 * SPEC-19: handler `notifications` (`notifications/subjectData.ts`; items and settings, erase deletes both).
 * SPEC-17: handler `orders` (`payments/subjectData.ts`; export, erase = anonymise — rows kept 3 years for accounting, К5).
 * SPEC-26: handler `gifts` (`gifts/subjectData.ts`; buyer and recipient sides, the token is never exported).
 * SPEC-27: handler `streamers` (`streamers/subjectData.ts`; tier, channel, picture, used invitations; no code in the export).
 *   2026-12-26: handler `streamer-applications` (`streamers/applications.ts`; the application from `/apply/` in the edge's R2 bucket, by email).
 * SPEC-20: handler `events` (`privacy/eventsSubjectData.ts`; the subject id leaves the payloads of the event outbox).
 */
import { rightsDbOf } from '../auth/pool';
import { requireSubjectDataDeps } from '../auth/scope';
import { authSubjectData, rightsSubjectData } from '../auth/subjectData';
import { intervalKey, REACTION_WINDOW_MS, reactionsKey, roomsKey } from '../chat/limits';
import { trustedKey } from '../chat/hold';
import { CHAT_RETENTION, createChatSubjectData } from '../chat/subjectData';
import { idemKey } from '../platform/idempotency';
import type { FastStore } from '../ports';
import { chatOf, notificationsOf, ratingOf } from '../endpoints/deps';
import { createNotificationsSubjectData } from '../notifications/subjectData';
import { createRatingSubjectData } from '../rating/subjectData';
import { createOrdersSubjectData } from '../payments/subjectData';
import { createGiftsSubjectData } from '../gifts/subjectData';
import { applicationsBucketOf, createStreamerApplicationsSubjectData } from '../streamers/applications';
import { createStreamersSubjectData } from '../streamers/subjectData';
import { createSurveySubjectData } from '../survey/subjectData';
import { createPresenceSubjectData } from '../presence/subjectData';
import { createEventsSubjectData } from '../privacy/eventsSubjectData';
import { assertRegistry } from '../platform/registry';
import type { SubjectDataRow } from '../platform/subjectData';

/** The idempotency method of chat sends (`registries/idempotency.ts`). */
const CHAT_SEND_METHOD = 'chat-send';

export const subjectDataRegistry: readonly SubjectDataRow[] = [
  authSubjectData,
  {
    capability: 'auth-codes',
    declarative: true,
    retention: '10 min',
    description:
      'Pending sign-in code of an email address (Better Auth verification row `sign-in-otp-<email>`, hashed code): removed on use, after 5 wrong tries, on expiry (10 min) and by the `auth` erase.',
  },
  rightsSubjectData.bans,
  createChatSubjectData(async () => {
    const deps = requireSubjectDataDeps();
    const chat = chatOf(deps);
    return {
      db: await chat.db(),
      markDirty: (room, id) => chat.updates.markDirty(room, id, deps.clock.now()),
      // S15-06: the subject's chat limit keys, the new-author cache key (S16-06) and `chat-send` idempotency results, in Redis and in this node's memory.
      async forgetFast(subjectId) {
        const forget = async (s: FastStore) => {
          const minute = Math.floor(deps.clock.now() / REACTION_WINDOW_MS);
          const keys = [roomsKey(subjectId), intervalKey(subjectId), reactionsKey(subjectId, minute), reactionsKey(subjectId, minute - 1), trustedKey(subjectId)];
          await Promise.all(keys.map((k) => s.del(k)));
          await s.deleteByPrefix(idemKey(subjectId, CHAT_SEND_METHOD, ''));
        };
        for (const s of [deps.redis, deps.memory]) {
          await forget(s).catch(() => deps.log.warn({ event: 'chat-erase-fast', outcome: 'failed' }));
        }
      },
    };
  }),
  {
    capability: 'chat-reports',
    declarative: true,
    retention: CHAT_RETENTION,
    description:
      'Chat reports (`chat_reports`: message, reporter subject, room, time): handled by the `chat` row — export lists the reports of the subject, erase/anonymise replaces the reporter with `erased:<uuid>` so queue counts stay. Kept 30 days after the holiday (`privacy-retention` deletes them with their message, SPEC-20).',
  },
  createEventsSubjectData(async () => {
    const deps = requireSubjectDataDeps();
    return { db: await rightsDbOf(deps), now: () => deps.clock.now() };
  }),
  createGiftsSubjectData(
    () => rightsDbOf(requireSubjectDataDeps()),
    () => requireSubjectDataDeps().clock.now(),
  ),
  {
    capability: 'ip-day-fingerprint',
    declarative: true,
    retention: '<= 24 h',
    description:
      'Daily IP fingerprint: rate-limit key only, no handler. Pseudonymous, not anonymous (a keyed hash of the address with a daily salt); IPv6 is counted per /64; all per-IP counters reset at UTC midnight.',
  },
  createNotificationsSubjectData(() => notificationsOf(requireSubjectDataDeps()).store),
  createOrdersSubjectData(
    () => rightsDbOf(requireSubjectDataDeps()),
    () => requireSubjectDataDeps().clock.now(),
  ),
  rightsSubjectData.passes,
  {
    capability: 'presence-beats',
    declarative: true,
    retention: '<= 48 h',
    description:
      'Presence beat keys in Redis (`pr:` prefix: per subject, event and moment, plus per-window intake counters): written by `POST /api/presence`, TTL 48 h, no handler. The lasting proof is the `stamps` handler.',
  },
  rightsSubjectData.profile,
  createRatingSubjectData(
    () => ratingOf(requireSubjectDataDeps()).store,
    () => requireSubjectDataDeps().clock,
  ),
  createPresenceSubjectData(() => rightsDbOf(requireSubjectDataDeps())),
  createStreamerApplicationsSubjectData(
    () => rightsDbOf(requireSubjectDataDeps()),
    () => applicationsBucketOf(requireSubjectDataDeps()),
  ),
  createStreamersSubjectData(
    () => rightsDbOf(requireSubjectDataDeps()),
    () => requireSubjectDataDeps().clock.now(),
  ),
  createSurveySubjectData(() => rightsDbOf(requireSubjectDataDeps())),
];

assertRegistry('subject-data', subjectDataRegistry, (h) => h.capability);
