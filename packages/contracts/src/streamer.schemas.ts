/** Zod wire schemas of the Streamer Pass (SPEC-27). Server and tests only. */
import { z } from 'zod';
import { CHANNEL_NAME_MAX, CHANNEL_URL_MAX, STREAMER_INVITE_STATUSES, STREAMER_PLATFORMS } from './streamer';

const ms = z.number().int().nonnegative();
const avatarPath = z.string().regex(/^\/api\/streamers\/avatar\/[A-Za-z0-9_-]{16,40}$/);

export const streamerChannelSchema = z
  .object({
    name: z.string().min(1).max(CHANNEL_NAME_MAX),
    url: z.string().min(1).max(CHANNEL_URL_MAX).startsWith('https://'),
    platform: z.enum(STREAMER_PLATFORMS),
  })
  .strict();

export const streamerPublicSchema = z
  .object({
    authorId: z.string().min(1).max(64),
    nick: z.string().min(1).max(64),
    flagCode: z.string().max(16),
    avatar: avatarPath.optional(),
    channel: streamerChannelSchema.optional(),
    owner: z.literal(true).optional(),
    online: z.boolean(),
  })
  .strict();

export const streamerDirectorySchema = z
  .object({
    at: ms,
    streamers: z.array(streamerPublicSchema).max(2000),
    product: z
      .object({ price: z.object({ amount: z.number().int().min(0), currency: z.literal('USD') }).strict(), priceVersion: z.number().int().min(1) })
      .strict()
      .optional(),
  })
  .strict();

export const myStreamerSchema = z
  .object({ source: z.enum(['purchase', 'invite']), channel: streamerChannelSchema.nullable(), avatar: avatarPath.nullable(), hidden: z.boolean() })
  .strict()
  .nullable();

/** Raw body: the server cleans the name and the link (`normalizeChannelUrl`) and answers a `STREAMER_PATCH_REASONS` reason. */
export const myStreamerPatchBody = z
  .object({
    channel: z
      .object({ name: z.string().max(CHANNEL_NAME_MAX * 4), url: z.string().max(CHANNEL_URL_MAX * 2), platform: z.enum(STREAMER_PLATFORMS) })
      .strict()
      .nullable(),
  })
  .strict();

export const streamerCodeBody = z.object({ code: z.string().max(64) }).strict();

export const streamerInvitePublicSchema = z
  .object({ status: z.enum(STREAMER_INVITE_STATUSES), nick: z.string().min(1).max(64), channelName: z.string().min(1).max(CHANNEL_NAME_MAX).optional(), mine: z.boolean() })
  .strict();

export const streamerClaimResultSchema = z.object({ status: z.literal('activated'), nickApplied: z.boolean() }).strict();
