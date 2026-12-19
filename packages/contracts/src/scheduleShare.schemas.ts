/** Zod wire schemas of "share my schedule" (`scheduleShare.ts`). Server and tests only. */
import { z } from 'zod';
import { SCHEDULE_SHARE_ID_ALPHABET, SCHEDULE_SHARE_ID_LENGTH } from './scheduleShare';
import { flagCodeSchema } from './profile.schemas';

export const scheduleShareIdSchema = z.string().regex(new RegExp(`^[${SCHEDULE_SHARE_ID_ALPHABET}]{${SCHEDULE_SHARE_ID_LENGTH}}$`));

/** `POST /api/schedule/share`. */
export const scheduleShareBody = z.object({ showNick: z.boolean() }).strict();
export type ScheduleShareBody = z.infer<typeof scheduleShareBody>;

export const scheduleShareSchema = z.object({ id: scheduleShareIdSchema, showNick: z.boolean() }).strict();
export const scheduleShareDisabledSchema = z.object({ ok: z.literal(true) }).strict();

export const sharedScheduleSchema = z
  .object({
    nick: z.string().max(64).nullable(),
    flagCode: flagCodeSchema.nullable(),
    schedule: z.array(z.string().min(1).max(128)).max(512),
  })
  .strict();
