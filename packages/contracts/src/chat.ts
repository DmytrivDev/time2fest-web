/**
 * Chat wire vocabulary (SPEC-15). Types and constants only, zod-free: schemas live in `chat.schemas.ts`,
 * guards in `chatGuard.ts`. Twins of `lib/data/types.ts` (`ChatMessage`, `Author`, `SystemPayload`) and
 * `lib/api/contracts/chat.ts` (`ChatSendReason`, `ChatEvent`); the web seam test pins the equality.
 */

/** Limits shared by server and tests (AC-3, AC-6, AC-22, AC-17). */
export const CHAT_DEFAULTS = {
  sendIntervalMs: 2000,
  roomsPer10Min: 5,
  roomWindowMs: 600_000,
  reactionsPerMin: 30,
  slowModeSeconds: 0,
  historyLimit: 200,
  historyPerMin: 120,
} as const;

/** Reasons of a refused send; equal to `ChatSendReason` in `lib/api/contracts/chat.ts`. */
export const CHAT_SEND_REASONS = [
  'nick-required',
  'link-forbidden',
  'too-long',
  'empty',
  'slow-mode',
  'banned',
  'room-forbidden',
  'chat-closed',
] as const;
export type ChatSendReasonWire = (typeof CHAT_SEND_REASONS)[number];

/** Equal to `ReactionId` in `lib/data/types.ts` (the web seam test proves it). */
export const CHAT_REACTION_IDS = [
  'clap',
  'heart',
  'glasses',
  'fireworks',
  'laugh',
  'hug',
  'party',
  'champagne',
  'sparkles',
  'pray',
  'loveeyes',
  'fire',
  'applause',
  'starstruck',
  'smile',
  'sad',
  'tree',
  'thumbs',
  'raised',
  'dancer',
  'dancing',
  'gift',
  'star',
  'earth',
  'yellowheart',
] as const;
export type ChatReactionId = (typeof CHAT_REACTION_IDS)[number];

/** System kinds other capabilities may publish (AC-32). */
export const CHAT_SYSTEM_KINDS_ALLOWED = [
  'country-midnight',
  'greetings-counter',
  'slow-mode',
  'rating-leader',
  'announcement',
  'time-pending',
] as const;
/** System kinds the server refuses (AC-32, AC-51): no toasts this season, no polls. */
export const CHAT_SYSTEM_KINDS_REFUSED = ['poll-open', 'toast', 'toast-midnight'] as const;
export type ChatSystemKind = (typeof CHAT_SYSTEM_KINDS_ALLOWED)[number];

export interface ChatAuthorWire {
  id: string;
  nick: string;
  flagCode: string;
  badges: ('pass' | 'vip')[];
  /** Only in responses that have a session. */
  isMine?: boolean;
  deleted?: true;
}

export type ChatSystemWire =
  | { kind: 'country-midnight'; countries: { iso: string; gender: 'm' | 'f' | 'n' | 'pl' | null }[]; eventIds: string[] }
  | { kind: 'greetings-counter'; count: number; flagCodes: string[]; eventId: string }
  | { kind: 'slow-mode'; seconds: number }
  | { kind: 'rating-leader'; eventId: string; city: string; flagCode: string; score: number }
  | { kind: 'announcement'; text: string }
  | { kind: 'time-pending'; eventId: string };

export type ChatReactionsWire = Partial<Record<ChatReactionId, { count: number; mine?: boolean }>>;

/** `ChatMessage` on the wire: no `deleteAt`, no `toast`; adds `lang` and `author.deleted`. */
export interface ChatMessageWire {
  id: string;
  room: string;
  kind: 'regular' | 'system';
  createdAt: number;
  author?: ChatAuthorWire;
  text?: string;
  replyTo?: { id: string; nick: string; excerpt: string };
  reactions?: ChatReactionsWire;
  system?: ChatSystemWire;
  moderation: 'ok' | 'hidden';
  deleted?: boolean;
  /** BCP 47 tag of the original language or `und`. */
  lang?: string;
}

/** `POST /api/chat/send` body. */
export interface ChatSendBodyWire {
  clientId: string;
  room: string;
  text: string;
  replyToId?: string;
}

/** `POST /api/chat/react` body. */
export interface ChatReactBodyWire {
  room: string;
  messageId: string;
  reaction: ChatReactionId;
  on: boolean;
}

/** `GET /api/chat/rooms/:room/history` value. */
export interface ChatHistoryWire {
  messages: ChatMessageWire[];
  viewerAuthorId?: string;
  /** Channel name from the server (test class adds a prefix). */
  channel: string;
  /** The room's slow mode, seconds; present only while it is on (absent = off). Lets a reader who opens the room
   * during slow mode see it without waiting for a `slow-mode` push (SPEC-15 P14b). */
  slowModeSeconds?: number;
}

export type ChatEventWire =
  | { type: 'messages'; messages: ChatMessageWire[] }
  | { type: 'update'; id: string; patch: { reactions?: ChatReactionsWire; moderation?: 'ok' | 'hidden' } }
  | { type: 'deleted'; id: string }
  | { type: 'slow-mode'; seconds: number };
