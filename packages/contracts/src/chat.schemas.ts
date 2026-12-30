/** Zod wire schemas of the chat contract (SPEC-15). Server and tests only. */
import { z } from 'zod';
import { CHAT_QUEUE_ACTIONS, CHAT_REACTION_IDS, CHAT_SYSTEM_KINDS_ALLOWED, CHAT_TRANSLATE_LANGS } from './chat';

const ms = z.number().int().nonnegative();
const room = z.string().min(1).max(64);
const reaction = z.enum(CHAT_REACTION_IDS);
const moderation = z.enum(['ok', 'hidden', 'held']);
const messageId = z.string().min(1).max(64);

/** `POST /api/chat/send` body. */
export const chatSendBody = z
  .object({ clientId: z.string().min(1).max(64), room, text: z.string(), replyToId: z.string().min(1).max(64).optional() })
  .strict();
export type ChatSendBody = z.infer<typeof chatSendBody>;

/** `POST /api/chat/react` body. */
export const chatReactBody = z.object({ room, messageId: z.string().min(1).max(64), reaction, on: z.boolean() }).strict();
export type ChatReactBody = z.infer<typeof chatReactBody>;

/** `GET /api/chat/rooms/:room/history` query (coerced: it arrives as a string). */
export const chatHistoryQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).optional() }).strict();
export type ChatHistoryQuery = z.infer<typeof chatHistoryQuery>;

export const chatAuthorSchema = z
  .object({
    id: z.string().min(1).max(64),
    nick: z.string().min(1).max(64),
    flagCode: z.string().min(1).max(16),
    badges: z.array(z.enum(['pass', 'vip', 'owner'])).max(4),
    isMine: z.boolean().optional(),
    deleted: z.literal(true).optional(),
  })
  .strict();

/** Allowed system payloads only (AC-32): `poll-open`, `toast`, `toast-midnight` are not in the union. */
export const chatSystemSchema = z.union([
  z
    .object({
      kind: z.literal('country-midnight'),
      countries: z.array(z.object({ iso: z.string().min(1).max(16), gender: z.enum(['m', 'f', 'n', 'pl']).nullable() }).strict()).max(256),
      eventIds: z.array(z.string().min(1).max(128)).max(256),
    })
    .strict(),
  z
    .object({
      kind: z.literal('greetings-counter'),
      count: z.number().int().nonnegative(),
      flagCodes: z.array(z.string().min(1).max(16)).max(5),
      eventId: z.string().min(1).max(128),
    })
    .strict(),
  z.object({ kind: z.literal('slow-mode'), seconds: z.number().int().nonnegative() }).strict(),
  z
    .object({
      kind: z.literal('rating-leader'),
      eventId: z.string().min(1).max(128),
      city: z.string().min(1).max(128),
      flagCode: z.string().min(1).max(16),
      score: z.number().nonnegative(),
    })
    .strict(),
  z.object({ kind: z.literal('announcement'), text: z.string().min(1).max(500) }).strict(),
  z.object({ kind: z.literal('time-pending'), eventId: z.string().min(1).max(128) }).strict(),
]);

/** Kind names of `chatSystemSchema`, for tests that pin it to `CHAT_SYSTEM_KINDS_ALLOWED`. */
export const chatSystemKindSchema = z.enum(CHAT_SYSTEM_KINDS_ALLOWED);

export const chatReactionsSchema = z.partialRecord(reaction, z.object({ count: z.number().int().nonnegative(), mine: z.boolean().optional() }).strict());

export const chatMessageSchema = z
  .object({
    id: z.string().min(1).max(64),
    room,
    kind: z.enum(['regular', 'system']),
    createdAt: ms,
    author: chatAuthorSchema.optional(),
    text: z.string().optional(),
    replyTo: z.object({ id: z.string().min(1).max(64), nick: z.string(), excerpt: z.string() }).strict().optional(),
    reactions: chatReactionsSchema.optional(),
    system: chatSystemSchema.optional(),
    moderation,
    deleted: z.boolean().optional(),
    lang: z.string().min(2).max(35).optional(),
    brief: z.boolean().optional(),
  })
  .strict();

/** `GET /api/chat/rooms/:room/history` value. */
export const chatHistoryResponse = z
  .object({
    messages: z.array(chatMessageSchema).max(200),
    viewerAuthorId: z.string().min(1).max(64).optional(),
    channel: z.string().min(1).max(128),
    slowModeSeconds: z.number().int().min(1).max(3600).optional(),
  })
  .strict();

/** Channel events (`chat:world`, `chat:country.<ISO>`); `snapshot` is sim-only and not on the wire. */
export const chatEventSchema = z.union([
  z.object({ type: z.literal('messages'), messages: z.array(chatMessageSchema).max(500) }).strict(),
  z
    .object({
      type: z.literal('update'),
      room: room.optional(),
      id: z.string().min(1).max(64),
      patch: z.object({ reactions: chatReactionsSchema.optional(), moderation: moderation.optional(), createdAt: ms.optional() }).strict(),
    })
    .strict(),
  z.object({ type: z.literal('deleted'), id: z.string().min(1).max(64) }).strict(),
  z.object({ type: z.literal('slow-mode'), seconds: z.number().int().nonnegative() }).strict(),
]);

/** Test doors (class `test` only). */
export const chatSeedDoor = z
  .object({
    room,
    messages: z
      .array(
        z
          .object({
            text: z.string().min(1).max(500),
            nick: z.string().min(1).max(64),
            flagCode: z.string().min(1).max(16),
            createdAt: ms.optional(),
            badges: z.array(z.enum(['pass', 'vip'])).max(4).optional(),
            lang: z.string().min(2).max(35).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();
export const chatSlowDoor = z.object({ room, seconds: z.number().int().min(0).max(3600) }).strict();
export const chatFlushDoor = z.object({}).strict();
export const chatTrafficDoor = z
  .object({
    room,
    messages: z.number().int().min(0).max(5000).optional(),
    reactions: z.number().int().min(0).max(5000).optional(),
    messageId: z.string().min(1).max(64).optional(),
  })
  .strict();

/** Admin: `POST /cms-api/chat/announcements` body. */
export const announcementBody = z.object({ text: z.string().min(1).max(500) }).strict();
export type AnnouncementBody = z.infer<typeof announcementBody>;

/** `POST /api/chat/reports` body (SPEC-16 AC-26). */
export const chatReportBody = z.object({ room, messageId }).strict();
export type ChatReportBody = z.infer<typeof chatReportBody>;

/** `POST /api/chat/translate` body (SPEC-16 AC-34): unknown keys (`text`, `from`) are stripped, never rejected. */
export const chatTranslateBody = z.object({ messageId, to: z.enum(CHAT_TRANSLATE_LANGS) });
export type ChatTranslateBody = z.infer<typeof chatTranslateBody>;

/** `POST /api/chat/translate` value. */
export const chatTranslateResponse = z.object({ text: z.string().min(1).max(2000), from: z.string().min(2).max(35) }).strict();

/** Owner: `POST /cms-api/chat/queue` body. */
export const chatQueueActionBody = z.object({ messageId, action: z.enum(CHAT_QUEUE_ACTIONS) }).strict();
export type ChatQueueActionBody = z.infer<typeof chatQueueActionBody>;

/** Owner: `POST /cms-api/chat/slow` body (SPEC-16 AC-20). */
export const chatOwnerSlowBody = z.object({ room, seconds: z.number().int().min(0).max(300) }).strict();
export type ChatOwnerSlowBody = z.infer<typeof chatOwnerSlowBody>;

/** Owner: `POST /cms-api/chat/settings` body (SPEC-16 AC-25): any subset, every field bounded. */
export const chatModerationSettingsBody = z
  .object({
    newAuthorMessages: z.number().int().min(1).max(20),
    holdNewAuthorsRooms: z.array(room).max(64),
    reviewHoldMinutes: z.number().int().min(1).max(120),
    fallbackSlowSeconds: z.number().int().min(0).max(300),
    spikePerMinute: z.number().int().min(50).max(10_000),
    spikeSlowSeconds: z.number().int().min(0).max(300),
    reportLimit: z.number().int().min(1).max(100),
    reportWindowMinutes: z.number().int().min(1).max(1440),
    nightReportHide: z.number().int().min(1).max(20),
    unattendedWorldSlowSeconds: z.number().int().min(0).max(300),
    commentPassPercent: z.number().int().min(0).max(100),
    quietPassPercent: z.number().int().min(0).max(100),
  })
  .partial()
  .strict();
export type ChatModerationSettingsBody = z.infer<typeof chatModerationSettingsBody>;
