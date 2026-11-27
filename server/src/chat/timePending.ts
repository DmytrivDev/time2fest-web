/**
 * Subscriber `chat-time-pending` (SPEC-15 W30, [П-10], [А12]; AC-37, AC-38, EC-8, EC-9). On every committed
 * `event-patch.changed` it decides with `timePendingDecision` and, when it passes, publishes `time-pending {eventId}`
 * into the event's country room and World through the system-message interface. Ids come from (event, correction
 * version): `tp:<eventId>:<version>:<room>`, so a replay of the same event (another node, a redelivery) adds nothing,
 * and every new correction that passes gives one message per room (EC-8). Non-blocking: `handle` schedules the work
 * and returns; a failure is logged (`chat/time-pending-failed`) and not retried (the message is time-sensitive).
 */
import { createHash } from 'node:crypto';
import { EventPatchChangedSchema } from '@time2fest/contracts/schemas';
import { EVENT_PATCH_CHANGED_TOPIC } from '../corrections/service';
import { timePendingId } from '../domain/chat/ids';
import { timePendingDecision } from '../domain/chat/timePending';
import type { EventSubscriber, InternalEvent } from '../events/ports';
import type { Logger } from '../ports';
import type { ChatSystem } from './system';

export const CHAT_TIME_PENDING = 'chat-time-pending';

/** Message ids are at most 64 characters on the wire. */
const ID_MAX = 64;

export interface TimePendingEventBase {
  countryIso: string;
  /** The catalog moment (epoch ms) without any correction. */
  moment: number;
}

export interface TimePendingDeps {
  system: Pick<ChatSystem, 'publishSystem'>;
  /** The event's catalog base, or `null` when the catalog does not know it. */
  eventOf(eventId: string): Promise<TimePendingEventBase | null>;
  now(): number;
  log: Logger;
}

/** `tp:<eventId>:<version>:<room>`; a long event id is replaced by a short hash so the id stays ≤ 64 characters. */
export function timePendingMessageId(eventId: string, version: number, room: string): string {
  const id = timePendingId(eventId, version, room);
  if (id.length <= ID_MAX) return id;
  return timePendingId(createHash('sha256').update(eventId).digest('hex').slice(0, 16), version, room);
}

/** Handles one event; resolves to the rooms it created a message in (tests read it). */
export async function runTimePending(deps: TimePendingDeps, payload: unknown): Promise<string[]> {
  const parsed = EventPatchChangedSchema.safeParse(payload);
  if (!parsed.success) return [];
  const { eventId, before, after, version } = parsed.data;
  const at = Date.parse(parsed.data.at);
  if (!Number.isFinite(at)) return [];
  const base = await deps.eventOf(eventId);
  if (base === null || !/^[A-Z]{2}$/.test(base.countryIso.toUpperCase())) return [];
  const now = deps.now();
  const decision = timePendingDecision({ before, after, baseMoment: base.moment, at, now });
  if (!decision.publish) return [];
  const created: string[] = [];
  for (const room of [`country:${base.countryIso.toUpperCase()}`, 'world']) {
    const res = await deps.system.publishSystem({ room, kind: 'time-pending', payload: { eventId }, id: timePendingMessageId(eventId, version, room), createdAt: now });
    if (res.created) created.push(room);
  }
  return created;
}

export type TimePendingSubscriber = EventSubscriber & {
  /** Resolves when every scheduled run of this process has ended (tests). */
  idle(): Promise<void>;
};

/** The subscriber row. `resolve` returns the deps lazily (the registry does not import the composition root). */
export function createTimePendingSubscriber(resolve: () => Promise<TimePendingDeps | undefined>): TimePendingSubscriber {
  const inFlight = new Set<Promise<unknown>>();
  return {
    key: CHAT_TIME_PENDING,
    topic: EVENT_PATCH_CHANGED_TOPIC,
    handle(event: InternalEvent) {
      const task = resolve()
        .then(async (deps) => {
          if (!deps) return;
          try {
            await runTimePending(deps, event.payload);
          } catch (err) {
            deps.log.warn({ event: 'chat/time-pending-failed', eventId: event.id, err: err instanceof Error ? err.name : 'unknown' });
          }
        })
        .catch(() => undefined);
      inFlight.add(task);
      void task.finally(() => inFlight.delete(task));
    },
    async idle() {
      while (inFlight.size > 0) await Promise.all([...inFlight]);
    },
  };
}
