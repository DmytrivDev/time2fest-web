/**
 * The chat send service (SPEC-15 [П-4]; AC-1 … AC-14, AC-23, AC-26, AC-27, [А1], [А14], [А15]), application ring.
 * Order: room → normalise → `decideSend` (chat-closed, banned, room-forbidden, text, nick-required, slow-mode) →
 * per-subject interval → reply target → `verdict({kind:'message'})` → pass badge → `lang` → insert → publish (only
 * `moderation: 'ok'`) → observers → reply event. The quiet-mode score is asked beside the verdict and waited for at most `DEPTH_GRACE_MS` more. Every port is injected; time is `clock.now()` (NFR-8). Logs never
 * carry the text, the nick or the subject id (NFR-7). There is no `toast` field (В1).
 */
import { isEnabled, type ApiError, type ChatHistoryWire, type ChatMessageWire, type ChatReactionId, type SiteSwitches } from '@time2fest/contracts';
import type { Outcome as VerdictOutcome } from '../domain/moderation/verdict';
import type { Blocked } from '../domain/rights/blocked';
import type { ChatConfig } from '../domain/chat/config';
import { newMessageId } from '../domain/chat/ids';
import { holdsNewAuthors, trustedModeration } from '../domain/chat/hold';
import { detectLang } from '../domain/chat/lang';
import type { ChatModerationSettings } from '../domain/chat/moderationSettings';
import { parseRoom } from '../domain/chat/rooms';
import { decideSend } from '../domain/chat/sendDecision';
import { targetOk } from '../domain/chat/targets';
import { excerptOf, normaliseText } from '../domain/chat/text';
import type { Alarm } from '../ports';
import type { RightsDb } from '../rights/ports';
import { publishReply, type ChatEventPorts } from './events';
import type { ChatHold } from './hold';
import type { ChatLimits } from './limits';
import { runObservers, type ChatObserver, type ChatObserverCtx } from './observers';
import type { ChatMessageRow, ChatModeration, ModePort, NewChatMessage, QueueStore, ReactionStore, RoomSettingsStore } from './ports';
import type { ChatPublisher } from './publisher';
import type { ChatSlowMode } from './slowMode';
import type { ChatUpdates } from './updates';
import type { ChatMessageStore } from './store';
import { depthPercent } from '../domain/chat/quiet';
import { messageWireOf, quietMarkFor } from './wire';

/** `retryAfterMs` of a failed database write (AC-14). */
export const DB_DOWN_RETRY_MS = 5_000;

export interface ChatSendInput {
  subject: string;
  subjectKind?: 'guest' | 'account';
  device: string;
  /** The edge country (`unknown` when absent): the flag fallback of the profile. */
  edgeCountry: string;
  room: string;
  text: string;
  replyToId?: string;
}

export type ChatSendResult = { ok: true; value: ChatMessageWire } | { ok: false; error: ApiError };

export interface ChatSendDeps {
  config: Pick<ChatConfig, 'sendIntervalMs' | 'roomsPer10Min' | 'roomWindowMs' | 'slowModeSeconds'>;
  db(): Promise<RightsDb>;
  messages: ChatMessageStore;
  publisher: Pick<ChatPublisher, 'publishMessages'>;
  limits: ChatLimits;
  observers: readonly ChatObserver[];
  observerCtx(now: number): ChatObserverCtx;
  clock: { now(): number };
  /** Upper-case ISO codes of the season catalog. */
  catalogIsos(): Promise<ReadonlySet<string>>;
  switches(): Promise<SiteSwitches>;
  isBlocked(subject: string, ctx: { device: string; subjectKind?: 'guest' | 'account' }): Promise<Blocked>;
  hasPass(subject: string, device: string): Promise<boolean>;
  profile(subject: string, edgeCountry: string): Promise<{ nick: string | null; flagCode: string | null; detectedFlag: string | null }>;
  verdict(text: string): Promise<VerdictOutcome>;
  /** Quiet mode: how much the text says, 0 … 1, or null. Absent → no scores. */
  depth?(text: string): Promise<number | null>;
  /** The quiet-mode mark of the moment, percent; absent → no `brief` on the wire. */
  quietMark?(): Promise<number>;
  authorIdOf(subject: string, now: number): Promise<string>;
  /** The project's own account (`T2F_OWNER_USER_ID`): its messages carry the `owner` badge. */
  ownerId?: string;
  events: ChatEventPorts;
  log: { warn(fields: Record<string, unknown>): void };
  /** [0,1); the random tail of message ids. */
  random(): number;
  /** Raises `chat/unavailable` (W33); absent → no watch. */
  alarm?: Alarm;
  /** SPEC-16 hold pipeline ([П-3]); absent → the SPEC-15 rule (allow → ok, anything else → hidden). */
  hold?: ChatSendHold;
}

/** What send needs of the hold pipeline (SPEC-16 W15). */
export interface ChatSendHold {
  pipeline: Pick<ChatHold, 'start' | 'queueReview'>;
  /** [А2] fewer than `newAuthorMessages` ok messages across rooms. */
  isNewAuthor(subject: string, newAuthorMessages: number): Promise<boolean>;
  settings(): Promise<Pick<ChatModerationSettings, 'newAuthorMessages' | 'holdNewAuthorsRooms'>>;
  mode: ModePort;
}

export interface ChatSendService {
  send(input: ChatSendInput): Promise<ChatSendResult>;
}

const refuse = (error: ApiError): ChatSendResult => ({ ok: false, error });

/** The `chat/unavailable` window (AC-41): share of `unavailable` sends over the last minute. */
export const UNAVAILABLE_WINDOW_MS = 60_000;
export const UNAVAILABLE_SHARE = 0.05;
/** Fewer sends than this in the window never page (one failed send of three is noise, not an outage). */
export const UNAVAILABLE_MIN_SENDS = 20;

export interface UnavailableWatch {
  /** Records one finished send at server time `now`; raises the alarm when the share passes the bar. */
  record(result: ChatSendResult, now: number): void;
}

/**
 * Per-node sliding window of send outcomes (W33). `unavailable` without a reason (a failed write) counts as failed;
 * `chat-closed` is the owner's switch, not an outage, and is not counted. Raised at most once per window; time is the
 * server clock (NFR-8).
 */
export function createUnavailableWatch(alarm: Alarm): UnavailableWatch {
  let samples: { at: number; failed: boolean }[] = [];
  let lastRaisedAt: number | undefined;
  return {
    record(result, now) {
      const failed = !result.ok && result.error.code === 'unavailable' && result.error.reason === undefined;
      samples = samples.filter((s) => s.at > now - UNAVAILABLE_WINDOW_MS && s.at <= now);
      samples.push({ at: now, failed });
      if (samples.length < UNAVAILABLE_MIN_SENDS) return;
      const share = samples.filter((s) => s.failed).length / samples.length;
      if (share <= UNAVAILABLE_SHARE) return;
      if (lastRaisedAt !== undefined && now - lastRaisedAt < UNAVAILABLE_WINDOW_MS && now >= lastRaisedAt) return;
      lastRaisedAt = now;
      alarm.raise({ level: 'page', source: 'chat', code: 'chat/unavailable', details: { share: Math.round(share * 1000) / 10, window: '1m' } });
    },
  };
}

export function createChatSendService(deps: ChatSendDeps): ChatSendService {
  const watch = deps.alarm === undefined ? undefined : createUnavailableWatch(deps.alarm);
  return {
    async send(input) {
      const result = await sendOnce(deps, input);
      watch?.record(result, deps.clock.now());
      return result;
    },
  };
}

/** A quiet-mode score on its way: `known()` is what has come so far, in percent. */
interface PendingDepth {
  known(): number | null;
  done: Promise<number | null>;
}

/** After the verdict the send waits this long for a score still on its way: the live event then carries `brief`. */
export const DEPTH_GRACE_MS = 700;

async function depthGrace(depth: PendingDepth): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([depth.done, new Promise<void>((done) => (timer = setTimeout(done, DEPTH_GRACE_MS)))]);
  clearTimeout(timer);
}

function startDepth(deps: Pick<ChatSendDeps, 'depth'>, text: string): PendingDepth {
  let value: number | null = null;
  const run = async () => {
    value = depthPercent((await deps.depth?.(text)) ?? null);
    return value;
  };
  return { known: () => value, done: run().catch(() => null) };
}

async function sendOnce(deps: ChatSendDeps, input: ChatSendInput): Promise<ChatSendResult> {
  const isos = await deps.catalogIsos();
  const room = parseRoom(input.room, isos);
  if (room === null) return refuse({ code: 'validation', reason: 'invalid-input', message: 'room' });
  const text = normaliseText(input.text);
  const now = deps.clock.now();
  const db = await deps.db();

  // Everything the ordered decision needs, read together; the order of the reasons is the rule's.
  const [switches, blocked, roomAllowed, profile, slow] = await Promise.all([
    deps.switches(),
    deps.isBlocked(input.subject, { device: input.device, ...(input.subjectKind ? { subjectKind: input.subjectKind } : {}) }),
    deps.limits.roomAllowed(input.subject, room, now),
    deps.profile(input.subject, input.edgeCountry),
    deps.limits.slow(db, room, input.subject),
  ]);
  const own = deps.ownerId !== undefined && input.subject === deps.ownerId;
  const refusal = decideSend({
    chatOpen: isEnabled(switches, { kind: 'room', room }),
    banned: blocked.blocked,
    roomAllowed,
    text,
    nick: profile.nick,
    slowSeconds: slow.slowSeconds,
    lastSentInRoomAt: slow.lastSentInRoomAt,
    now,
    linksAllowed: own,
  });
  if (refusal) {
    const error: ApiError = { code: refusal.code, reason: refusal.reason };
    if (refusal.retryAfterMs !== undefined) error.retryAfterMs = Math.ceil(refusal.retryAfterMs);
    return refuse(error);
  }

  // The per-subject interval (AC-8): no reason, only how long to wait.
  const claim = await deps.limits.claimInterval(input.subject, now);
  if (!claim.ok) return refuse({ code: 'rate_limited', retryAfterMs: claim.retryAfterMs });
  const giveBack = () => deps.limits.releaseInterval(input.subject, now);

  let target: ChatMessageRow | null = null;
  if (input.replyToId !== undefined) {
    target = await deps.messages.get(db, input.replyToId);
    if (!targetOk(target === null ? null : { ...target, deleted: target.deletedAt !== null }, room)) {
      await giveBack();
      return refuse({ code: 'not_found' });
    }
  }

  // SPEC-16 [А3]: a new author in a hold room is stored `held` without waiting for the AI (AC-6); everybody else
  // gets the verdict before the insert (AC-5). The spike count is recorded with the room window (`recordRoom`).
  // The project's own account is never moderated (owner decision 2026-12-30): no hold, no AI verdict, no fallback filter.
  let holdNew = false;
  if (deps.hold !== undefined && !own) {
    const s = await deps.hold.settings();
    holdNew = holdsNewAuthors(room, deps.hold.mode.unattended(), s.holdNewAuthorsRooms) && (await deps.hold.isNewAuthor(input.subject, s.newAuthorMessages));
  }
  // Quiet mode: asked beside the verdict; only a short wait after it (`depthGrace`), a score that comes later is written to the row below.
  const depth = startDepth(deps, text);
  const [outcome, pass, authorId] = await Promise.all([
    own ? Promise.resolve('allow' as const) : holdNew ? Promise.resolve(null) : deps.verdict(text),
    deps.hasPass(input.subject, input.device),
    deps.authorIdOf(input.subject, now),
  ]);
  const moderation: ChatModeration =
    outcome === null ? 'held' : deps.hold !== undefined ? trustedModeration(outcome) : outcome === 'allow' ? 'ok' : 'hidden';
  if (moderation === 'ok') await depthGrace(depth);
  const row: NewChatMessage = {
    id: newMessageId(now, deps.random),
    room,
    kind: 'regular',
    createdAt: now,
    subjectId: input.subject,
    authorId,
    nick: profile.nick,
    flagCode: profile.flagCode ?? profile.detectedFlag ?? null,
    badges: [...(own ? ['owner'] : []), ...(pass ? ['pass'] : [])],
    lang: detectLang(text),
    text,
    replyTo: target === null ? null : { id: target.id, nick: target.nick ?? '', excerpt: excerptOf(target.text ?? '') },
    replyToSubject: target?.subjectId ?? null,
    system: null,
    moderation,
    heldAt: moderation === 'held' ? now : null,
    depth: depth.known(),
  };

  let stored: ChatMessageRow;
  try {
    stored = (await deps.messages.insert(db, row)).row;
  } catch {
    // Nothing stored, nothing published (AC-14).
    deps.log.warn({ event: 'chat-send-write-failed' });
    await giveBack();
    return refuse({ code: 'unavailable', retryAfterMs: DB_DOWN_RETRY_MS });
  }

  if (row.depth === null) {
    void depth.done
      .then(async (late) => {
        if (late !== null) await deps.messages.setDepth(await deps.db(), stored.id, late);
      })
      .catch(() => deps.log.warn({ event: 'chat-depth-write-failed' }));
  }

  await deps.limits.recordRoom(input.subject, room, now).catch(() => deps.log.warn({ event: 'chat-room-window-failed' }));

  // The score may have come while the row was being written: the event below then carries it.
  stored = { ...stored, depth: stored.depth ?? depth.known() };

  // Held: nothing is published, no observer, no reply event until the release (AC-12).
  if (stored.moderation === 'held' && deps.hold !== undefined) {
    if (holdNew) deps.hold.pipeline.start(stored);
    else await deps.hold.pipeline.queueReview(stored, now).catch(() => deps.log.warn({ event: 'chat-queue-failed' }));
  }

  if (stored.moderation === 'ok') {
    const status = await deps.publisher.publishMessages(room, [stored]).catch(() => 'failed' as const);
    if (status === 'failed') deps.log.warn({ event: 'chat-send-publish', result: status });
    // Observers never delay the answer (A15-05): started here, not awaited; a failure is only logged.
    void runObservers(deps.observers, (o) => o.onAccepted(stored, deps.observerCtx(now)))
      .then((failed) => {
        if (failed > 0) deps.log.warn({ event: 'chat-observer-failed', failed });
      })
      .catch(() => deps.log.warn({ event: 'chat-observer-failed' }));
    // Only a visible reply to someone else is announced (AC-27; a hidden one would leak to the person answered).
    if (target !== null && stored.replyToSubject !== null && stored.replyToSubject !== input.subject) {
      await publishReply(deps.events, {
        toSubject: stored.replyToSubject,
        fromSubject: input.subject,
        messageId: stored.id,
        replyToId: target.id,
        room,
      });
    }
  }
  return { ok: true, value: messageWireOf(stored, {}, input.subject, await quietMarkFor([stored], deps.quietMark)) };
}

// ---------------------------------------------------------------------------------------------------------------
// History, react, remove (SPEC-15 W20 … W22; AC-10, AC-17 … AC-19, AC-22 … AC-25, AC-28, AC-29, AC-56, [А4], [А5]).

export interface ChatHistoryInput {
  room: string;
  /** 1 … `historyLimit`; absent → `historyLimit`. */
  limit?: number;
  /** The session's subject; absent → the public view, the same for everybody. */
  viewer?: string;
}

export interface ChatReactInput {
  subject: string;
  /** The request's device and subject kind: the ban check (S15-04), as in send. */
  device?: string;
  subjectKind?: 'guest' | 'account';
  room: string;
  messageId: string;
  reaction: ChatReactionId;
  on: boolean;
}

export interface ChatRemoveInput {
  subject: string;
  messageId: string;
}

export type ChatActionResult<T> = { ok: true; value: T } | { ok: false; error: ApiError };

export interface ChatActionsDeps {
  config: Pick<ChatConfig, 'historyLimit'>;
  db(): Promise<RightsDb>;
  messages: ChatMessageStore;
  reactions: ReactionStore;
  /** Room settings: the history answer carries the room's slow mode (P14b). */
  settings: Pick<RoomSettingsStore, 'get'>;
  publisher: Pick<ChatPublisher, 'publishDeleted'>;
  updates: Pick<ChatUpdates, 'markDirty'>;
  limits: Pick<ChatLimits, 'claimReaction'>;
  clock: { now(): number };
  catalogIsos(): Promise<ReadonlySet<string>>;
  switches(): Promise<SiteSwitches>;
  authorIdOf(subject: string, now: number): Promise<string>;
  /** The ban check of send (S15-04): a banned subject may not react either. Absent → no check (unit doubles). */
  isBlocked?(subject: string, ctx: { device: string; subjectKind?: 'guest' | 'account' }): Promise<Blocked>;
  /** The exact channel name of the room (with the test-class prefix, AC-56); undefined when it has none. */
  channelOf(room: string): string | undefined;
  log: { warn(fields: Record<string, unknown>): void };
  /** SPEC-16 AC-13: the author's remove of a held message takes its owner queue item away. Absent → no queue. */
  queue?: Pick<QueueStore, 'remove'>;
  /** SPEC-16 AC-23: the history carries the effective slow mode; absent → the room's own row (SPEC-15). */
  slowMode?: Pick<ChatSlowMode, 'effective'>;
  /** The quiet-mode mark of the moment, percent; absent → no `brief` in the history. */
  quietMark?(): Promise<number>;
}

export interface ChatActionsService {
  history(input: ChatHistoryInput): Promise<ChatActionResult<ChatHistoryWire>>;
  react(input: ChatReactInput): Promise<ChatActionResult<null>>;
  remove(input: ChatRemoveInput): Promise<ChatActionResult<null>>;
}

const fail = <T>(error: ApiError): ChatActionResult<T> => ({ ok: false, error });
const CLOSED: ApiError = { code: 'unavailable', reason: 'chat-closed' };

export function createChatActionsService(deps: ChatActionsDeps): ChatActionsService {
  const roomOf = async (raw: string) => parseRoom(raw, await deps.catalogIsos());
  const open = async (room: string) => isEnabled(await deps.switches(), { kind: 'room', room });

  return {
    async history(input) {
      const room = await roomOf(input.room);
      if (room === null) return fail({ code: 'validation', reason: 'invalid-input', message: 'room' });
      const channel = deps.channelOf(room);
      if (channel === undefined) return fail({ code: 'unavailable' });
      const limit = Math.min(input.limit ?? deps.config.historyLimit, deps.config.historyLimit);
      const viewer = input.viewer ?? null;
      const db = await deps.db();
      // Newest first from the store; the wire order is `compareMessages` (oldest first, AC-17).
      const rows = (await deps.messages.visibleHistory(db, room, limit, viewer)).reverse();
      const counts = await deps.reactions.counts(db, rows.map((r) => r.id), viewer ?? undefined);
      const mark = await quietMarkFor(rows, deps.quietMark);
      const value: ChatHistoryWire = { messages: rows.map((r) => messageWireOf(r, counts.get(r.id), viewer, mark)), channel };
      // Slow mode for a reader who opens the room while it is on (otherwise only a `slow-mode` push tells).
      const slow = deps.slowMode !== undefined ? await deps.slowMode.effective(db, room) : ((await deps.settings.get(db, room))?.slowSeconds ?? 0);
      if (slow > 0) value.slowModeSeconds = slow;
      // Viewer fields only in the private (session) answer ([А4], AC-18).
      if (viewer !== null) value.viewerAuthorId = await deps.authorIdOf(viewer, deps.clock.now());
      return { ok: true, value };
    },

    async react(input) {
      const room = await roomOf(input.room);
      if (room === null) return fail({ code: 'validation', reason: 'invalid-input', message: 'room' });
      if (!(await open(room))) return fail(CLOSED);
      if (deps.isBlocked !== undefined) {
        const ctx = { device: input.device ?? '', ...(input.subjectKind ? { subjectKind: input.subjectKind } : {}) };
        if ((await deps.isBlocked(input.subject, ctx)).blocked) return fail({ code: 'forbidden', reason: 'banned' });
      }
      const db = await deps.db();
      const target = await deps.messages.get(db, input.messageId);
      if (!targetOk(target === null ? null : { ...target, deleted: target.deletedAt !== null }, room)) return fail({ code: 'not_found' });
      const now = deps.clock.now();
      const claim = await deps.limits.claimReaction(input.subject, now);
      if (!claim.ok) return fail({ code: 'rate_limited', retryAfterMs: claim.retryAfterMs });
      // The row is written first; only then is the message marked dirty. Every `update` reads the full counts from
      // the table, so a node lost between the two only loses this interval's realtime `update` (Planner decisions).
      const changed = input.on
        ? await deps.reactions.add(db, { messageId: input.messageId, subjectId: input.subject, reaction: input.reaction, createdAt: now })
        : await deps.reactions.remove(db, input.messageId, input.subject, input.reaction);
      if (changed) deps.updates.markDirty(room, input.messageId, now);
      return { ok: true, value: null };
    },

    async remove(input) {
      const db = await deps.db();
      const row = await deps.messages.get(db, input.messageId);
      if (row === null) return fail({ code: 'not_found' });
      if (!(await open(row.room))) return fail(CLOSED);
      if (row.kind !== 'regular' || row.subjectId !== input.subject) return fail({ code: 'forbidden' });
      // A repeat is `ok` and publishes nothing (AC-28).
      if (row.deletedAt !== null) return { ok: true, value: null };
      const marked = await deps.messages.markDeleted(db, row.id, input.subject, deps.clock.now());
      // A held message (AC-13): no room event; its queue item goes; a pending decision loses (deleted rows never decide).
      if (marked && row.moderation === 'held' && deps.queue !== undefined) {
        await deps.queue.remove(db, row.id).catch(() => deps.log.warn({ event: 'chat-queue-failed' }));
      }
      // A hidden message was never broadcast, so there is nothing to take back on the channel.
      if (marked && row.moderation === 'ok') {
        const status = await deps.publisher.publishDeleted(row.room, row.id).catch(() => 'failed' as const);
        if (status === 'failed') deps.log.warn({ event: 'chat-remove-publish', result: status });
      }
      return { ok: true, value: null };
    },
  };
}
