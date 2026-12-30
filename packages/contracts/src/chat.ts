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
  badges: ('pass' | 'vip' | 'owner')[];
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
  /** `held` (SPEC-16): the author's own message awaiting review; only its author ever receives it. */
  moderation: 'ok' | 'hidden' | 'held';
  deleted?: boolean;
  /** BCP 47 tag of the original language or `und`. */
  lang?: string;
  /**
   * Quiet mode: the AI's score of how much the comment says is below the owner's mark (`quietPassPercent`) - `true`, or
   * not below it - `false`. Absent when there is no score (the page then uses its own list of greetings).
   */
  brief?: boolean;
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
  | {
      type: 'update';
      /** Present on the personal-channel event (SPEC-16 AC-14). */
      room?: string;
      id: string;
      patch: { reactions?: ChatReactionsWire; moderation?: 'ok' | 'hidden' | 'held'; createdAt?: number };
    }
  | { type: 'deleted'; id: string }
  | { type: 'slow-mode'; seconds: number };

/** Languages of the chat translation (SPEC-16 AC-36); the target of `POST /api/chat/translate`. */
export const CHAT_TRANSLATE_LANGS = ['uk', 'en', 'es', 'fr'] as const;
export type ChatTranslateLang = (typeof CHAT_TRANSLATE_LANGS)[number];

/** `POST /api/chat/reports` body (SPEC-16 AC-26): a report is about a message. */
export interface ChatReportBodyWire {
  room: string;
  messageId: string;
}

/** `POST /api/chat/translate` body (SPEC-16 AC-34): the server takes the text by `messageId`; other keys are stripped. */
export interface ChatTranslateBodyWire {
  messageId: string;
  to: ChatTranslateLang;
}

/** `POST /api/chat/translate` value. */
export interface ChatTranslateResponseWire {
  text: string;
  from: string;
}

/** Owner actions over a moderation queue item (`/cms-api/chat/queue`, SPEC-16). */
export const CHAT_QUEUE_ACTIONS = ['restore', 'hide', 'dismiss'] as const;
export type ChatQueueAction = (typeof CHAT_QUEUE_ACTIONS)[number];

/** Chat moderation settings defaults (SPEC-16 AC-25); the server, the owner endpoint and the sim use the same numbers. */
export const CHAT_MODERATION_DEFAULTS = {
  newAuthorMessages: 3,
  holdNewAuthorsRooms: ['world'] as readonly string[],
  reviewHoldMinutes: 10,
  fallbackSlowSeconds: 10,
  spikePerMinute: 600,
  spikeSlowSeconds: 5,
  reportLimit: 10,
  reportWindowMinutes: 10,
  nightReportHide: 3,
  unattendedWorldSlowSeconds: 15,
  /** The AI's mark of a comment, 0 (worst) … 100 (fine): below it the comment is rejected at once (owner, 2026-12-29). */
  commentPassPercent: 50,
  /** Quiet mode: a comment whose "how much it says" score, 0 … 100, is below this is `brief` (owner, 2026-12-29). */
  quietPassPercent: 30,
} as const;
