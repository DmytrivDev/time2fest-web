/**
 * Send limits of the chat (SPEC-15 AC-6, AC-7, AC-8, [А7]), application ring. Values come from `T2F_CHAT_CONFIG`
 * (a change needs no code change, AC-55); time is always the server clock passed in as `now` (NFR-8), so the test clock
 * drives every window. Fast-store keys carry a real-time TTL only for cleanup; the decision compares stored clock times.
 * - Room window: the rooms a subject wrote to in the sliding window (`chat:rooms:<subject>`, JSON list), rule `roomAllowed`.
 * - Interval: one send per `sendIntervalMs` per subject (`chat:int:<subject>`, `SET NX PX` + stored time).
 * - Slow mode: the room's effective seconds (SPEC-16 [П-5]: max of manual, spike, fallback, night — `slowMode`; without
 *   it the SPEC-15 rule: `chat_room_settings`, else the config) and the subject's last send into the room. An accepted
 *   send is also counted for the spike (`recordRoom`).
 * - Reactions: `reactionsPerMin` per subject per clock minute (`chat:react:<subject>:<minute index>`, one atomic
 *   counter, S15-05; AC-25).
 * The room window is a read-modify-write list; it is not raced because the interval claim (`SET NX`) lets only one send
 * of a subject through at a time.
 * When Redis is down, the room window, the interval and the reaction window are kept in this node's memory store (AC-8).
 */
import type { ChatConfig } from '../domain/chat/config';
import { roomWriteAllowed as roomRule } from '@time2fest/rules/text';
import type { FastStore } from '../ports';
import type { RightsQuery } from '../rights/ports';
import type { RoomSettingsStore } from './ports';
import type { ChatSlowMode } from './slowMode';
import type { ChatMessageStore } from './store';

export interface ChatLimitsDeps {
  /** Read on each call: a test may swap it. */
  fast(): FastStore;
  /** The in-process fallback store. */
  memory: FastStore;
  settings: RoomSettingsStore;
  /** The slow-mode read of the subject's last message in a room (A15-04). */
  messages: Pick<ChatMessageStore, 'lastSentAt'>;
  config: Pick<ChatConfig, 'sendIntervalMs' | 'roomsPer10Min' | 'roomWindowMs' | 'slowModeSeconds'> & Partial<Pick<ChatConfig, 'reactionsPerMin'>>;
  /** SPEC-16 effective slow mode and spike counting; absent → the room's own row (SPEC-15). */
  slowMode?: Pick<ChatSlowMode, 'effective' | 'recordSend'>;
}

export type IntervalClaim = { ok: true } | { ok: false; retryAfterMs: number };

export interface ChatLimits {
  /** Whether the subject may write into `room` now (the room is already used, or a room is still free). */
  roomAllowed(subject: string, room: string, now: number): Promise<boolean>;
  /** Records an accepted send into `room`. */
  recordRoom(subject: string, room: string, now: number): Promise<void>;
  /** Slow-mode seconds of the room and, only when they are > 0, the subject's last send into it. */
  slow(db: RightsQuery, room: string, subject: string): Promise<{ slowSeconds: number; lastSentInRoomAt: number | null }>;
  /** Takes the subject's interval at `now`, or tells how long to wait. */
  claimInterval(subject: string, now: number): Promise<IntervalClaim>;
  /** Gives back an interval taken at `now` (the send did not happen). */
  releaseInterval(subject: string, now: number): Promise<void>;
  /** Counts one reaction call of the subject at `now`, or tells how long to wait (AC-25). */
  claimReaction(subject: string, now: number): Promise<IntervalClaim>;
}

/** The reaction window (`reactionsPerMin` is per minute). */
export const REACTION_WINDOW_MS = 60_000;

/** Cleanup lifetime on top of the window, so a slightly ahead test clock still finds the list. */
const TTL_SLACK_MS = 60_000;

interface RoomHit {
  room: string;
  at: number;
}

export const roomsKey = (subject: string): string => `chat:rooms:${subject}`;
export const intervalKey = (subject: string): string => `chat:int:${subject}`;
/** The reaction counter of the subject in clock minute `index` (⌊now / 60 s⌋). */
export const reactionsKey = (subject: string, index: number): string => `chat:react:${subject}:${index}`;

function parseHits(raw: string | null): RoomHit[] {
  if (raw === null) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((h): h is RoomHit => typeof h === 'object' && h !== null && typeof h.room === 'string' && typeof h.at === 'number');
  } catch {
    return [];
  }
}

export function createChatLimits(deps: ChatLimitsDeps): ChatLimits {
  const cfg = deps.config;
  /** Runs `op` on the fast store; on its failure, on the node's memory store. */
  async function withFallback<T>(op: (s: FastStore) => Promise<T>): Promise<T> {
    try {
      return await op(deps.fast());
    } catch {
      return op(deps.memory);
    }
  }

  return {
    async roomAllowed(subject, room, now) {
      const hits = await withFallback(async (s) => parseHits(await s.get(roomsKey(subject))));
      return roomRule(hits, room, now, cfg);
    },

    async recordRoom(subject, room, now) {
      await withFallback(async (s) => {
        const hits = parseHits(await s.get(roomsKey(subject))).filter((h) => h.at > now - cfg.roomWindowMs && h.room !== room);
        hits.push({ room, at: now });
        await s.set(roomsKey(subject), JSON.stringify(hits), cfg.roomWindowMs + TTL_SLACK_MS);
      });
      await deps.slowMode?.recordSend(room, now);
    },

    async slow(db, room, subject) {
      let slowSeconds: number;
      if (deps.slowMode !== undefined) slowSeconds = await deps.slowMode.effective(db, room);
      else {
        const row = await deps.settings.get(db, room);
        slowSeconds = row !== null ? row.slowSeconds : cfg.slowModeSeconds;
      }
      if (slowSeconds <= 0) return { slowSeconds: 0, lastSentInRoomAt: null };
      return { slowSeconds, lastSentInRoomAt: await deps.messages.lastSentAt(db, room, subject) };
    },

    async claimInterval(subject, now) {
      const key = intervalKey(subject);
      const ttl = cfg.sendIntervalMs;
      return withFallback(async (s): Promise<IntervalClaim> => {
        if (await s.setIfAbsent(key, String(now), ttl)) return { ok: true };
        const prev = Number(await s.get(key));
        const since = now - prev;
        // Missing or unreadable, elapsed by the clock, or the clock went back (test reset): take it.
        if (!Number.isFinite(prev) || since >= ttl || since < 0) {
          await s.set(key, String(now), ttl);
          return { ok: true };
        }
        return { ok: false, retryAfterMs: Math.max(1, ttl - since) };
      });
    },

    async releaseInterval(subject, now) {
      const key = intervalKey(subject);
      await withFallback(async (s) => {
        if ((await s.get(key)) === String(now)) await s.del(key);
      }).catch(() => undefined);
    },

    async claimReaction(subject, now) {
      // One atomic counter per subject and clock minute (S15-05): `incrWindow` is INCR + PEXPIRE, so parallel calls
      // never all pass on one read. The window is the clock minute (index ⌊now / 60 s⌋), so the test clock drives it;
      // the price of atomicity is a fixed window (up to 2× the limit across a minute boundary).
      const limit = cfg.reactionsPerMin ?? 30;
      const index = Math.floor(now / REACTION_WINDOW_MS);
      return withFallback(async (s): Promise<IntervalClaim> => {
        const { count } = await s.incrWindow(reactionsKey(subject, index), REACTION_WINDOW_MS + TTL_SLACK_MS);
        if (count > limit) return { ok: false, retryAfterMs: Math.max(1, (index + 1) * REACTION_WINDOW_MS - now) };
        return { ok: true };
      });
    },
  };
}
