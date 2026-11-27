/**
 * The chat send service (SPEC-15 [П-4]; AC-1 … AC-14, AC-23, AC-26, AC-27, [А1], [А14], [А15]), application ring.
 * Order: room → normalise → `decideSend` (chat-closed, banned, room-forbidden, text, nick-required, slow-mode) →
 * per-subject interval → reply target → `verdict({kind:'message'})` → pass badge → `lang` → insert → publish (only
 * `moderation: 'ok'`) → observers → reply event. Every port is injected; time is `clock.now()` (NFR-8). Logs never
 * carry the text, the nick or the subject id (NFR-7). There is no `toast` field (В1).
 */
import { isEnabled, type ApiError, type ChatMessageWire, type SiteSwitches } from '@time2fest/contracts';
import type { Outcome as VerdictOutcome } from '../domain/moderation/verdict';
import type { Blocked } from '../domain/rights/blocked';
import type { ChatConfig } from '../domain/chat/config';
import { newMessageId } from '../domain/chat/ids';
import { detectLang } from '../domain/chat/lang';
import { parseRoom } from '../domain/chat/rooms';
import { decideSend } from '../domain/chat/sendDecision';
import { targetOk } from '../domain/chat/targets';
import { excerptOf, normaliseText } from '../domain/chat/text';
import type { RightsDb } from '../rights/ports';
import { publishReply, type ChatEventPorts } from './events';
import type { ChatLimits } from './limits';
import { runObservers, type ChatObserver, type ChatObserverCtx } from './observers';
import type { ChatMessageRow, NewChatMessage } from './ports';
import type { ChatPublisher } from './publisher';
import type { ChatMessageStore } from './store';
import { messageWireOf } from './store';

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
  authorIdOf(subject: string, now: number): Promise<string>;
  events: ChatEventPorts;
  log: { warn(fields: Record<string, unknown>): void };
  /** [0,1); the random tail of message ids. */
  random(): number;
}

export interface ChatSendService {
  send(input: ChatSendInput): Promise<ChatSendResult>;
}

const refuse = (error: ApiError): ChatSendResult => ({ ok: false, error });

export function createChatSendService(deps: ChatSendDeps): ChatSendService {
  return {
    async send(input) {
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
      const refusal = decideSend({
        chatOpen: isEnabled(switches, { kind: 'room', room }),
        banned: blocked.blocked,
        roomAllowed,
        text,
        nick: profile.nick,
        slowSeconds: slow.slowSeconds,
        lastSentInRoomAt: slow.lastSentInRoomAt,
        now,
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

      const [outcome, pass, authorId] = await Promise.all([
        deps.verdict(text),
        deps.hasPass(input.subject, input.device),
        deps.authorIdOf(input.subject, now),
      ]);
      const row: NewChatMessage = {
        id: newMessageId(now, deps.random),
        room,
        kind: 'regular',
        createdAt: now,
        subjectId: input.subject,
        authorId,
        nick: profile.nick,
        flagCode: profile.flagCode ?? profile.detectedFlag ?? null,
        badges: pass ? ['pass'] : [],
        lang: detectLang(text),
        text,
        replyTo: target === null ? null : { id: target.id, nick: target.nick ?? '', excerpt: excerptOf(target.text ?? '') },
        replyToSubject: target?.subjectId ?? null,
        system: null,
        moderation: outcome === 'allow' ? 'ok' : 'hidden',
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

      await deps.limits.recordRoom(input.subject, room, now).catch(() => deps.log.warn({ event: 'chat-room-window-failed' }));

      if (stored.moderation === 'ok') {
        const status = await deps.publisher.publishMessages(room, [stored]).catch(() => 'failed' as const);
        if (status === 'failed') deps.log.warn({ event: 'chat-send-publish', result: status });
        await runObservers(deps.observers, (o) => o.onAccepted(stored, deps.observerCtx(now)));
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
      return { ok: true, value: messageWireOf(stored, {}, input.subject) };
    },
  };
}
