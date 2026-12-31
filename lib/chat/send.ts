/**
 * Відправлення з чату (US4, FR-051/052, `contracts/chat.md`, «Повідомлення клієнта → сервер»).
 * Чисті функції: «зараз» і стан гостя приходять аргументами. Імітатор виконує ті самі перевірки, що й майбутній сервер:
 * `nick-required`, `link-forbidden`, `too-long`, `slow-mode`, `banned`, `room-forbidden`, `unavailable`.
 * Власне повідомлення створюється одразу (оптимістично, `author.isMine`) і лишається видимим лише на цьому пристрої.
 */
import type { Author, AuthorBadge, ChatMessage, Ms, ReactionId, RoomId } from '@/lib/data/types';
import { EXCERPT_MAX, excerptOf, findLink, hasLink, MAX_TEXT, NICK_MAX, NICK_MIN, roomWriteAllowed as roomWriteRule } from '@time2fest/rules/text';
import { CHAT_DEFAULTS } from '@time2fest/contracts';
import { messageId } from './message';

// Правила тексту живуть в `packages/rules/src/text` (SPEC-09); тут — повторний експорт для споживачів сайту.
export { findLink, hasLink, MAX_TEXT, NICK_MIN, NICK_MAX };
// Уривок цитати — спільне правило з сервером (A15-02).
export { EXCERPT_MAX, excerptOf };

/** З якого символу показуємо лічильник; оголошення на 180, 195, 200. */
export const COUNTER_FROM = 180;
export const ANNOUNCE_AT = [180, 195, 200] as const;

export const REACTIONS: readonly ReactionId[] = ['clap', 'heart', 'glasses', 'fireworks', 'laugh', 'hug'];

export interface SendMessageRequest {
  clientId: string;
  room: RoomId;
  text: string;
  replyToId?: string;
}

export type SendMessageError =
  | 'nick-required'
  | 'link-forbidden'
  | 'too-long'
  | 'slow-mode'
  | 'banned'
  | 'room-forbidden'
  | 'unavailable';

/** Порожній текст відсікає сам інтерфейс; функція все одно його не пропускає. */
export type SendError = SendMessageError | 'empty';

export interface SendContext {
  now: Ms;
  guestId: string;
  nick?: string;
  flagCode?: string;
  hasPass: boolean;
  /** Акаунт проєкту: своє повідомлення одразу з його позначкою; лише йому можна посилання (власник 2026-12-31). */
  isOwner?: boolean;
  /** Кімнати, до яких людина має доступ. */
  canWrite: (room: RoomId) => boolean;
  /** Повільний режим кімнати зараз, с (0 — вимкнено). */
  slowSeconds: number;
  /** Моменти останніх відправлень гостя (`guest.chat.sentAt`). */
  sentAt: readonly Ms[];
  available: boolean;
  banned?: boolean;
  /** Цитата для `replyTo`. */
  replyTo?: { id: string; nick: string; excerpt: string };
}

export type SendResult =
  | { ok: true; message: ChatMessage }
  | { ok: false; error: SendError; /** Для `slow-mode`: скільки секунд лишилось. */ retryInSec?: number };

/** Найменша пауза між своїми повідомленнями, с (та сама, що на сервері: `CHAT_DEFAULTS.sendIntervalMs`). */
export const SEND_INTERVAL_SEC = 2;

/** Скільки секунд лишилось до наступного відправлення (0 — можна). */
export function slowRemainingSec(sentAt: readonly Ms[], now: Ms, seconds: number): number {
  // Час відкотили назад («машина часу») — позначки з майбутнього не блокують і не ховають відлік від справжнього останнього.
  const past = sentAt.filter((at) => at <= now + 1_000);
  if (seconds <= 0 || past.length === 0) return 0;
  const until = Math.max(...past) + seconds * 1_000;
  return until > now ? Math.ceil((until - now) / 1_000) : 0;
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1_048_576;
  return h;
}

export function ownAuthor(ctx: Pick<SendContext, 'guestId' | 'nick' | 'flagCode' | 'hasPass' | 'isOwner'>): Author {
  const badges: AuthorBadge[] = [];
  if (ctx.isOwner) badges.push('owner');
  if (ctx.hasPass) badges.push('pass');
  return {
    id: ctx.guestId,
    nick: ctx.nick ?? '',
    flagCode: ctx.flagCode ?? 'earth',
    badges,
    isMine: true,
  };
}

/** Перевірки відправлення; `null` — можна. Порядок: доступність → заборона → текст → нік → повільний режим. */
export function validateSend(req: SendMessageRequest, ctx: SendContext): { error: SendError; retryInSec?: number } | null {
  if (!ctx.available) return { error: 'unavailable' };
  if (ctx.banned) return { error: 'banned' };
  if (!ctx.canWrite(req.room)) return { error: 'room-forbidden' };
  const text = req.text.trim();
  if (!text) return { error: 'empty' };
  if (req.text.length > MAX_TEXT || text.length > MAX_TEXT) return { error: 'too-long' };
  if (!ctx.isOwner && hasLink(text)) return { error: 'link-forbidden' };
  if (!ctx.nick || ctx.nick.trim().length < NICK_MIN) return { error: 'nick-required' };
  const wait = slowRemainingSec(ctx.sentAt, ctx.now, ctx.slowSeconds);
  if (wait > 0) return { error: 'slow-mode', retryInSec: wait };
  return null;
}

/** Відправити: або власне повідомлення (оптимістично), або причина відмови. Текст при відмові не стирається (це справа поля). */
export function sendMessage(req: SendMessageRequest, ctx: SendContext): SendResult {
  const bad = validateSend(req, ctx);
  if (bad) return { ok: false, ...bad };
  const text = req.text.trim();
  const message: ChatMessage = {
    id: messageId(ctx.now, 3_000 + (hashString(req.clientId) % 1_000), hashString(req.clientId), req.room),
    room: req.room,
    kind: 'regular',
    createdAt: ctx.now,
    author: ownAuthor(ctx),
    text,
    moderation: 'ok',
    ...(ctx.replyTo ? { replyTo: { ...ctx.replyTo, excerpt: excerptOf(ctx.replyTo.excerpt) } } : {}),
  };
  return { ok: true, message };
}

/** Поставити або зняти реакцію: нові `reactions` повідомлення. */
export function toggleReaction(
  reactions: ChatMessage['reactions'],
  reaction: ReactionId,
  on: boolean,
): NonNullable<ChatMessage['reactions']> {
  const next = { ...(reactions ?? {}) };
  const cur = next[reaction] ?? { count: 0, mine: false };
  if (on === cur.mine) return next;
  const count = Math.max(0, cur.count + (on ? 1 : -1));
  if (count === 0 && !on) delete next[reaction];
  else next[reaction] = { count, mine: on };
  return next;
}

/**
 * Кімнати, до яких людина пише: нова шоста за вікно — `room-forbidden` (AC-49, ті самі сталі, що й на сервері).
 * `recent` — відправлення `{room, at}`; дивитись кімнату можна скільки завгодно, рахується лише запис.
 * Правило спільне з сервером (`@time2fest/rules/text`, A15-02).
 */
export function roomWriteAllowed(recent: readonly { room: RoomId; at: Ms }[], room: RoomId, now: Ms, cfg: { roomsPer10Min: number; roomWindowMs: number } = CHAT_DEFAULTS): boolean {
  return roomWriteRule(recent, room, now, cfg);
}

/** Реакцій за хвилину не більше `limit` (AC-49); `times` — моменти попередніх реакцій. */
export function reactionAllowed(times: readonly Ms[], now: Ms, limit: number = CHAT_DEFAULTS.reactionsPerMin): boolean {
  return times.filter((t) => t > now - 60_000 && t <= now).length < limit;
}
