/**
 * Effective slow mode of the chat rooms (SPEC-16 [П-5]; AC-20 … AC-23, AC-43, AC-44), application ring.
 *
 * Sources (rule `domain/chat/slowMode.ts`): manual (`chat_room_settings`, else the config default), spike (counted by
 * send in the fast store), fallback (the moderation task state, read through `AiStatePort`), night (the unattended
 * mode, `world` only). Send and history read `effective(db, room)`; nobody ever writes an automatic value into the
 * manual one.
 *
 * Shared state lives in the fast store (memory fallback when Redis is down), so every node sees the same values:
 * - `chat:spike:n:<room>:<second>` — sends per second (`incrWindow`, one INCR per accepted send);
 * - `chat:spike:on:<room>` — the server-clock time of the last second whose 60 s rate was at or above the threshold;
 * - `chat:slow:last:<room>` — `<seconds>:<at>` of the last published `slow-mode` event of the room.
 * The 1 s ticker (`tick`) follows the rooms this node saw a send in during the last 10 minutes, plus `world`, plus any
 * room whose last published value is not yet the effective one. Per room it reads the completed seconds it has not
 * read yet, updates the spike mark, and when the effective value differs from the last published one, the node that
 * wins `setIfAbsent(chat:slow:claim:<room>:<last>)` publishes ONE `slow-mode {seconds}` and stores the new last value —
 * other nodes seeing the same change lose the claim. Time is the injected server clock (NFR-7).
 */
import type { ChatModerationSettings } from '../domain/chat/moderationSettings';
import { effectiveSlow, nextLastAbove, secondOf, spikeOn, spikeRate, SPIKE_OFF_MS, SPIKE_WINDOW_S } from '../domain/chat/slowMode';
import type { FastStore } from '../ports';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { AiStatePort, ModePort, RoomSettingsStore } from './ports';
import type { ChatPublisher } from './publisher';

/** The ticker's period on real time (a change is published ≤ 3 s, AC-21, AC-23). */
export const SLOW_TICK_MS = 1_000;
/** A room is followed this long after the last send this node saw in it. */
export const ACTIVE_ROOM_MS = 10 * 60_000;
/** Cleanup lifetimes (real time); decisions compare stored server-clock times. */
const COUNT_TTL_MS = (SPIKE_WINDOW_S + 60) * 1000;
const SPIKE_TTL_MS = SPIKE_OFF_MS + 60_000;
const LAST_TTL_MS = 24 * 3_600_000;
const CLAIM_TTL_MS = 30_000;

export const spikeCountKey = (room: string, second: number): string => `chat:spike:n:${room}:${second}`;
export const spikeOnKey = (room: string): string => `chat:spike:on:${room}`;
export const slowLastKey = (room: string): string => `chat:slow:last:${room}`;
export const slowClaimKey = (room: string, last: string): string => `chat:slow:claim:${room}:${last}`;

export interface ChatSlowModeDeps {
  db(): Promise<RightsDb>;
  /** Read on each call: a test may swap it. */
  fast(): FastStore;
  memory: FastStore;
  settings: Pick<RoomSettingsStore, 'get' | 'all'>;
  /** The config default of a room without a settings row (`T2F_CHAT_CONFIG.slowModeSeconds`). */
  defaultSeconds: number;
  moderation(): Promise<Pick<ChatModerationSettings, 'spikePerMinute' | 'spikeSlowSeconds' | 'fallbackSlowSeconds' | 'unattendedWorldSlowSeconds'>>;
  ai: AiStatePort;
  mode: ModePort;
  publisher: Pick<ChatPublisher, 'publishSlowMode'>;
  clock: { now(): number };
  log: { warn(fields: Record<string, unknown>): void };
}

export interface ChatSlowMode {
  /** The effective seconds of `room` now (send and history). */
  effective(db: RightsQuery, room: string): Promise<number>;
  /** Counts one accepted send into `room` at `now` (spike) and follows the room on this node. */
  recordSend(room: string, now: number): Promise<void>;
  /** One ticker pass at server time `now`; returns the rooms whose `slow-mode` event this node published. */
  tick(now: number): Promise<string[]>;
  /** SPEC-16 P6: follows `room` on this node (the owner changed its manual value; the next pass publishes a change). */
  watch(room: string): void;
}

interface Followed {
  lastSendAt: number | null;
  /** Second index → count, the last 60 completed seconds this node read. */
  buckets: Map<number, number>;
  /** The last completed second read; `null` = never (the first pass reads the whole window). */
  readUpTo: number | null;
}

const parseLast = (raw: string | null): number => {
  if (raw === null) return 0;
  const seconds = Number(raw.split(':')[0]);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
};

export function createChatSlowMode(deps: ChatSlowModeDeps): ChatSlowMode {
  const rooms = new Map<string, Followed>();

  async function withFallback<T>(op: (s: FastStore) => Promise<T>): Promise<T> {
    try {
      return await op(deps.fast());
    } catch {
      return op(deps.memory);
    }
  }

  const follow = (room: string): Followed => {
    let f = rooms.get(room);
    if (f === undefined) {
      f = { lastSendAt: null, buckets: new Map(), readUpTo: null };
      rooms.set(room, f);
    }
    return f;
  };

  async function spikeIsOn(room: string, now: number): Promise<boolean> {
    const raw = await withFallback((s) => s.get(spikeOnKey(room)));
    const at = raw === null ? NaN : Number(raw);
    return spikeOn(Number.isFinite(at) ? at : null, now);
  }

  async function effectiveOf(manual: number, room: string, now: number): Promise<number> {
    const cfg = await deps.moderation();
    return effectiveSlow({ room, manual, spikeOn: await spikeIsOn(room, now), fallback: deps.ai.fallback(), unattended: deps.mode.unattended() }, cfg);
  }

  /** Reads the completed seconds of `room` not read yet (whole window on the first pass or after a clock jump back). */
  async function readCounts(room: string, f: Followed, now: number): Promise<number> {
    const last = secondOf(now) - 1;
    const from = f.readUpTo === null || f.readUpTo > last ? last - SPIKE_WINDOW_S + 1 : Math.max(f.readUpTo + 1, last - SPIKE_WINDOW_S + 1);
    if (f.readUpTo !== null && f.readUpTo > last) f.buckets.clear();
    for (let sec = from; sec <= last; sec += 1) {
      const raw = await withFallback((s) => s.get(spikeCountKey(room, sec)));
      const n = raw === null ? 0 : Number(raw);
      if (Number.isFinite(n) && n > 0) f.buckets.set(sec, n);
      else f.buckets.delete(sec);
    }
    for (const sec of f.buckets.keys()) if (sec <= last - SPIKE_WINDOW_S) f.buckets.delete(sec);
    f.readUpTo = last;
    return spikeRate(f.buckets, now);
  }

  async function tickRoom(room: string, manual: number, now: number, perMinute: number): Promise<boolean> {
    const f = follow(room);
    const rate = await readCounts(room, f, now);
    if (rate >= perMinute) {
      await withFallback((s) => s.set(spikeOnKey(room), String(nextLastAbove(null, rate, perMinute, now)), SPIKE_TTL_MS));
    }
    const seconds = await effectiveOf(manual, room, now);
    const lastRaw = await withFallback((s) => s.get(slowLastKey(room)));
    const last = parseLast(lastRaw);
    const idle = f.lastSendAt === null || now < f.lastSendAt || now - f.lastSendAt >= ACTIVE_ROOM_MS;
    if (seconds === last) {
      // Nothing to tell: an idle room (other than `world`) is no longer followed.
      if (idle && room !== 'world') rooms.delete(room);
      return false;
    }
    // One node publishes a change: the claim names the last value it replaces.
    if (!(await withFallback((s) => s.setIfAbsent(slowClaimKey(room, lastRaw ?? 'none'), String(seconds), CLAIM_TTL_MS)))) return false;
    await withFallback((s) => s.set(slowLastKey(room), `${seconds}:${now}`, LAST_TTL_MS));
    const status = await deps.publisher.publishSlowMode(room, seconds).catch(() => 'failed' as const);
    if (status === 'failed') deps.log.warn({ event: 'chat-slow-publish', result: status });
    return true;
  }

  return {
    async effective(db, room) {
      const row = await deps.settings.get(db, room);
      return effectiveOf(row !== null ? row.slowSeconds : deps.defaultSeconds, room, deps.clock.now());
    },

    watch(room) {
      follow(room);
    },

    async recordSend(room, now) {
      follow(room).lastSendAt = now;
      await withFallback((s) => s.incrWindow(spikeCountKey(room, secondOf(now)), COUNT_TTL_MS));
    },

    async tick(now) {
      follow('world');
      const manual = await deps.settings.all(await deps.db());
      const { spikePerMinute } = await deps.moderation();
      const published: string[] = [];
      for (const room of [...rooms.keys()]) {
        try {
          if (await tickRoom(room, manual.get(room) ?? deps.defaultSeconds, now, spikePerMinute)) published.push(room);
        } catch {
          deps.log.warn({ event: 'chat-slow-tick-failed' });
        }
      }
      return published;
    },
  };
}
