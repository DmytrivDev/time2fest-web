/**
 * The chat publisher (SPEC-15 W12, [П-3]; AC-15, AC-16, AC-21, [А16]). Every chat event goes through the batched
 * publish port into the room's channel (`chat:world` / `chat:country` + ISO), one envelope per event
 * `{type, id, data: ChatEventWire}`. When the batch carrying a `messages` event settles — published or dropped,
 * never retried ([А16]) — the message rows get `published_at`: that column is the cross-node gate the update
 * ticker reads before any `update` (AC-16). A dropped batch raises `chat/publish-failed` at most once a minute
 * per node (AC-21). Never throws into the caller; log lines carry the class and counts only (NFR-7).
 */
import { createHash } from 'node:crypto';
import type { ChatEventWire, ChatMessageWire, ChatReactionsWire, RealtimeEnvelope } from '@time2fest/contracts';
import type { Alarm, Clock, Logger } from '../ports';
import type { ChannelPublisher } from '../realtime/ports';
import type { RightsQuery } from '../rights/ports';
import type { ChatFaultSwitch } from './faults';
import type { ChatMessageRow, MessageStore } from './ports';
import { messageWireOf, quietMarkFor } from './wire';

/** `chat/publish-failed` is raised at most this often per node (AC-21). */
export const PUBLISH_ALARM_EVERY_MS = 60_000;
/** Envelope ids are at most 64 characters (C3). */
const ENVELOPE_ID_MAX = 64;

/** What the caller learns: `queued` (in a batch), `failed` (refused or faulted), `off` (realtime not configured). */
export type ChatPublishStatus = 'queued' | 'failed' | 'off';

export interface ChatPublisherDeps {
  /** The publish port; `undefined` without Centrifugo. */
  channel: () => ChannelPublisher | undefined;
  db: () => Promise<RightsQuery>;
  messages: Pick<MessageStore, 'markPublished'>;
  alarm: Alarm;
  clock: Clock;
  log: Logger;
  faults: ChatFaultSwitch;
  /** The quiet-mode mark of the moment, percent; absent → events carry no `brief`. */
  quietMark?(): Promise<number>;
}

export interface ChatPublisher {
  /** One `messages` event per row (only `moderation: 'ok'` rows are published; others are skipped). */
  publishMessages(room: string, rows: readonly ChatMessageRow[]): Promise<ChatPublishStatus>;
  /** One `update` event with the message's current counts; `onSettled` fires once when its batch ends. */
  publishUpdate(room: string, id: string, reactions: ChatReactionsWire, tick: number, onSettled: () => void): Promise<ChatPublishStatus>;
  publishDeleted(room: string, id: string): Promise<ChatPublishStatus>;
  /** SPEC-16 AC-19: a shown message became hidden → room `update {id, patch: {moderation: 'hidden'}}`. */
  publishHidden(room: string, id: string): Promise<ChatPublishStatus>;
  /**
   * SPEC-16 AC-32: the owner restored a message hidden after it was shown → one `messages` event with the row as it is
   * (its original `createdAt`), under a fresh envelope id (the first publication's id may still be deduplicated).
   */
  publishRestored(room: string, row: ChatMessageRow): Promise<ChatPublishStatus>;
  publishSlowMode(room: string, seconds: number): Promise<ChatPublishStatus>;
  /**
   * SPEC-16 [А6], AC-14: the author's own `update {room, id, patch}` of a held message, into the personal channel
   * `user#<subject>` (class `user`; the test-class prefix is the port's). Never into a room channel.
   */
  publishPersonal(subject: string, event: Extract<ChatEventWire, { type: 'update' }>): Promise<ChatPublishStatus>;
  /** Resolves when every pending `published_at` write is done (tests, door flush). */
  settled(): Promise<void>;
}

/** `world` → the fixed class; `country:<ISO>` → the keyed class and the ISO. */
export function channelOfRoom(room: string): { classKey: 'chat:world' | 'chat:country'; key: string | undefined } | null {
  if (room === 'world') return { classKey: 'chat:world', key: undefined };
  const m = /^country:([A-Z]{2})$/.exec(room);
  return m ? { classKey: 'chat:country', key: m[1] } : null;
}

/** A unique envelope id `<prefix>:<parts>`; longer than 64 characters → `<prefix>:` + a hash of the parts. */
export function envelopeId(prefix: string, ...parts: (string | number)[]): string {
  const plain = [prefix, ...parts].join(':');
  if (plain.length <= ENVELOPE_ID_MAX) return plain;
  return `${prefix}:${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, ENVELOPE_ID_MAX - prefix.length - 1)}`;
}

export function createChatPublisher(deps: ChatPublisherDeps): ChatPublisher {
  let lastAlarmAt: number | undefined;
  /** Ids whose batch settled and whose `published_at` is not written yet. */
  let pendingIds: string[] = [];
  let flushing: Promise<void> | undefined;
  const writes = new Set<Promise<void>>();

  function alarmFailed(room: string, classKey: string): void {
    const now = deps.clock.now();
    if (lastAlarmAt !== undefined && now - lastAlarmAt < PUBLISH_ALARM_EVERY_MS && now >= lastAlarmAt) return;
    lastAlarmAt = now;
    deps.alarm.raise({ level: 'log', source: 'chat', code: 'chat/publish-failed', details: { room, class: classKey } });
  }

  /** Writes `published_at` of every settled id in one statement per microtask burst. */
  function markSettled(id: string): void {
    pendingIds.push(id);
    if (flushing !== undefined) return;
    const run = (async () => {
      await Promise.resolve();
      flushing = undefined;
      const ids = pendingIds;
      pendingIds = [];
      if (ids.length === 0) return;
      try {
        await deps.messages.markPublished(await deps.db(), ids, deps.clock.now());
      } catch {
        // The gate stays closed for these ids: their updates are skipped until the dirty entry expires.
        deps.log.warn({ event: 'chat_mark_published', result: 'failed', count: ids.length });
      }
    })();
    flushing = run;
    writes.add(run);
    void run.finally(() => writes.delete(run));
  }

  async function send(room: string, type: ChatEventWire['type'], id: string, data: ChatEventWire, onSettled?: (result: 'ok' | 'failed') => void): Promise<ChatPublishStatus> {
    const target = channelOfRoom(room);
    if (target === null) {
      onSettled?.('failed');
      return 'failed';
    }
    if (deps.faults.get().publish) {
      onSettled?.('failed');
      alarmFailed(room, target.classKey);
      return 'failed';
    }
    const channel = deps.channel();
    if (channel === undefined) {
      onSettled?.('ok');
      return 'off';
    }
    const envelope: RealtimeEnvelope = { type, id, data };
    let settledOnce = false;
    const settle = (result: 'ok' | 'failed') => {
      if (settledOnce) return;
      settledOnce = true;
      if (result === 'failed') alarmFailed(room, target.classKey);
      onSettled?.(result);
    };
    const result = await channel.publish(target.classKey, target.key, envelope, { onSettled: settle });
    if (result.status === 'queued' || result.status === 'ok') return 'queued';
    settle('failed');
    return 'failed';
  }

  return {
    async publishMessages(room, rows) {
      let status: ChatPublishStatus = 'queued';
      const mark = await quietMarkFor(rows, deps.quietMark);
      for (const row of rows) {
        if (row.moderation !== 'ok') continue;
        const wire: ChatMessageWire = messageWireOf(row, undefined, null, mark);
        const s = await send(room, 'messages', envelopeId('msg', row.id), { type: 'messages', messages: [wire] }, () => markSettled(row.id));
        if (s === 'failed') status = 'failed';
        else if (s === 'off' && status !== 'failed') status = 'off';
      }
      return status;
    },
    publishUpdate(room, id, reactions, tick, onSettled) {
      return send(room, 'update', envelopeId('upd', id, tick), { type: 'update', id, patch: { reactions } }, () => onSettled());
    },
    publishDeleted(room, id) {
      return send(room, 'deleted', envelopeId('del', id), { type: 'deleted', id });
    },
    publishHidden(room, id) {
      return send(room, 'update', envelopeId('hid', id, deps.clock.now()), { type: 'update', id, patch: { moderation: 'hidden' } });
    },
    async publishRestored(room, row) {
      if (row.moderation !== 'ok') return 'failed';
      const mark = await quietMarkFor([row], deps.quietMark);
      return send(room, 'messages', envelopeId('rst', row.id, deps.clock.now()), { type: 'messages', messages: [messageWireOf(row, undefined, null, mark)] });
    },
    publishSlowMode(room, seconds) {
      return send(room, 'slow-mode', envelopeId('slow', room, seconds, deps.clock.now()), { type: 'slow-mode', seconds });
    },
    async publishPersonal(subject, event) {
      if (deps.faults.get().publish) return 'failed';
      const channel = deps.channel();
      if (channel === undefined) return 'off';
      const envelope: RealtimeEnvelope = { type: 'update', id: envelopeId('own', event.id, event.patch.moderation ?? 'upd'), data: event };
      const result = await channel.publish('user', subject, envelope).catch(() => ({ status: 'failed' as const }));
      if (result.status === 'queued' || result.status === 'ok') return 'queued';
      deps.log.warn({ event: 'chat_personal_publish', result: 'failed' });
      return 'failed';
    },
    async settled() {
      while (writes.size > 0) await Promise.all([...writes]);
    },
  };
}
