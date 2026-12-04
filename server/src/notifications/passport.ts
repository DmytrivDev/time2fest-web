/**
 * SPEC-19 W48 — `stamp` / `goal` / `streak` items from the passport events (AC-53, AC-54, NFR-10), application ring.
 * - `passport.stamp-granted {subject, season, eventId, newKeys}` → `stamp:<season>:<eventId>` (`params {eventId, flagCode}`,
 *   `href` the passport) and, for every key of `newKeys`, the `goal`/`streak` item whose id IS that key (keys as published
 *   by SPEC-14: `goal:<season>:countries|zones:<n>`, `streak:<season>:<n>`).
 * - `passport.merged {subject, season, newKeys}` → the `goal`/`streak` items only, no `stamp`.
 * Settings (toggle kinds) and the keyed insert are the service's job; a repeat of an event adds nothing. The bus does not
 * redeliver, so a failed attempt is retried here in the background (`retryNotif`); a log line carries ids only, never text.
 */
import { GOAL_WHATS, type GoalWhat } from '@time2fest/contracts';
import type { EventSubscriber, InternalEvent } from '../events/ports';
import { PASSPORT_MERGED_TOPIC } from '../presence/links';
import { STAMP_GRANTED_TOPIC } from '../presence/events';
import type { NewNotif } from './ports';
import type { NotificationsService } from './service';

export const PASSPORT_NOTIF_HREF = '/passport/';
export const NOTIF_RETRY_DELAYS_MS: readonly number[] = [1_000, 5_000, 25_000];

export interface PassportNotifDeps {
  service: Pick<NotificationsService, 'create'>;
  /** The flag code of the event's country (catalog), or `null` when the event is unknown. */
  flagOf(eventId: string): Promise<string | null>;
  now(): number;
  log: { warn(fields: Record<string, unknown>): void };
  retryDelaysMs?: readonly number[];
}

/** The `goal`/`streak` item of an achievement key, or `null` for a key of another shape. */
export function achievementItem(key: string, createdAt: number): NewNotif | null {
  const p = key.split(':');
  if (p[0] === 'goal' && p.length === 4) {
    const what = GOAL_WHATS.find((w): w is GoalWhat => w === p[2]);
    const count = Number(p[3]);
    if (!p[1] || what === undefined || !Number.isInteger(count) || count <= 0) return null;
    return { id: key, kind: 'goal', season: p[1], params: { count, what }, href: PASSPORT_NOTIF_HREF, createdAt };
  }
  if (p[0] === 'streak' && p.length === 3) {
    const count = Number(p[2]);
    if (!p[1] || !Number.isInteger(count) || count <= 0) return null;
    return { id: key, kind: 'streak', season: p[1], params: { count }, href: PASSPORT_NOTIF_HREF, createdAt };
  }
  return null;
}

/** Runs `task` now and, when it throws, again after each delay (background timers, never holding the bus). */
export function retryNotif(
  task: () => Promise<void>,
  delays: () => readonly number[],
  warn: (fields: Record<string, unknown>) => void,
  tag: string,
  n = 0,
): Promise<void> {
  return task().catch(() => {
    const delay = delays()[n];
    if (delay === undefined) {
      warn({ event: tag, result: 'undelivered' });
      return;
    }
    warn({ event: tag, result: 'retry', attempt: n + 1 });
    const timer = setTimeout(() => void retryNotif(task, delays, warn, tag, n + 1), delay);
    timer.unref?.();
  });
}

const safeWarn = (deps: PassportNotifDeps | undefined) => (fields: Record<string, unknown>) => {
  try {
    deps?.log.warn(fields);
  } catch {
    // A logger never throws.
  }
};

async function createAchievements(deps: PassportNotifDeps, subject: string, newKeys: readonly string[]): Promise<void> {
  const now = deps.now();
  for (const key of newKeys) {
    const item = achievementItem(key, now);
    if (item) await deps.service.create(subject, item);
  }
}

export async function deliverStamp(deps: PassportNotifDeps, p: { subject: string; season: string; eventId: string; newKeys: readonly string[] }): Promise<void> {
  const flagCode = await deps.flagOf(p.eventId);
  if (flagCode !== null && flagCode !== '') {
    const stamp: NewNotif = {
      id: `stamp:${p.season}:${p.eventId}`,
      kind: 'stamp',
      season: p.season,
      params: { eventId: p.eventId, flagCode },
      href: PASSPORT_NOTIF_HREF,
      flag: flagCode,
      createdAt: deps.now(),
    };
    await deps.service.create(p.subject, stamp);
  } else {
    safeWarn(deps)({ event: 'notif-passport', result: 'unknown-event' });
  }
  await createAchievements(deps, p.subject, p.newKeys);
}

function parse(payload: unknown): { subject: string; season: string; eventId?: string; newKeys: string[] } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  if (typeof p.subject !== 'string' || p.subject === '' || typeof p.season !== 'string' || !Array.isArray(p.newKeys)) return null;
  const newKeys = p.newKeys.filter((k): k is string => typeof k === 'string');
  return { subject: p.subject, season: p.season, newKeys, ...(typeof p.eventId === 'string' ? { eventId: p.eventId } : {}) };
}

/** The two subscriber rows (keys `notif-stamp`, `notif-merged`); `depsOf` is resolved lazily on the first event. */
export function createPassportNotifSubscribers(depsOf: () => Promise<PassportNotifDeps>): readonly [EventSubscriber, EventSubscriber] {
  function row(key: string, topic: string, run: (deps: PassportNotifDeps, p: NonNullable<ReturnType<typeof parse>>) => Promise<void>): EventSubscriber {
    return {
      key,
      topic,
      async handle(event: InternalEvent) {
        const p = parse(event.payload);
        if (p === null) return;
        let deps: PassportNotifDeps | undefined;
        await retryNotif(
          async () => {
            deps = await depsOf();
            await run(deps, p);
          },
          () => deps?.retryDelaysMs ?? NOTIF_RETRY_DELAYS_MS,
          (f) => safeWarn(deps)(f),
          key,
        );
      },
    };
  }
  return [
    row('notif-stamp', STAMP_GRANTED_TOPIC, (deps, p) => (p.eventId === undefined ? Promise.resolve() : deliverStamp(deps, { ...p, eventId: p.eventId }))),
    row('notif-merged', PASSPORT_MERGED_TOPIC, (deps, p) => createAchievements(deps, p.subject, p.newKeys)),
  ];
}
