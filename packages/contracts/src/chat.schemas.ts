/** Zod wire schemas of the chat contract (SPEC-15). Server and tests only. */
import { z } from 'zod';
import { CHAT_REACTION_IDS, CHAT_SYSTEM_KINDS_ALLOWED } from './chat';

const ms = z.number().int().nonnegative();
const room = z.string().min(1).max(64);
const reaction = z.enum(CHAT_REACTION_IDS);
const moderation = z.enum(['ok', 'hidden']);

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
    badges: z.array(z.enum(['pass', 'vip'])).max(4),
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
      id: z.string().min(1).max(64),
      patch: z.object({ reactions: chatReactionsSchema.optional(), moderation: moderation.optional() }).strict(),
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
