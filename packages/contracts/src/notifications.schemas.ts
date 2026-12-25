/** Zod wire schemas of the notifications contract (SPEC-19). Server and tests only. */
import { z } from 'zod';
import { ACCOUNT_ACTIONS, GOAL_WHATS, NOTIF_LIST_MAX, NOTIF_STREAM_CLASSES, NOTIF_STREAM_SWITCH, NOTIF_TOGGLE_KINDS, PAY_CHANGES, PAY_REASONS, type NotifStreamSwitch } from './notifications';

const ms = z.number().int().nonnegative();
const id = z.string().min(1).max(128);
const str = (max: number) => z.string().min(1).max(max);

const base = { id, createdAt: ms, read: z.boolean(), href: str(512), flag: str(16).optional() };
const item = <K extends string, P extends z.ZodTypeAny>(kind: K, params: P) => z.object({ ...base, kind: z.literal(kind), params }).strict();

const cityName = z.object({ uk: str(120), en: str(120), es: str(120), fr: str(120) }).strict();
const stream = z.object({ class: z.enum(NOTIF_STREAM_CLASSES), city: cityName.optional() }).strict();

export const notifParamsSchemas = {
  live: z.object({ eventId: id, flagCode: str(16), midnight: ms, stream: stream.optional() }).strict(),
  stamp: z.object({ eventId: id, flagCode: str(16) }).strict(),
  reply: z.object({ messageId: id, nick: str(64), text: z.string().max(90) }).strict(),
  goal: z.object({ count: z.number().int().positive(), what: z.enum(GOAL_WHATS) }).strict(),
  streak: z.object({ count: z.number().int().positive() }).strict(),
  pay: z.object({ change: z.enum(PAY_CHANGES), reason: z.enum(PAY_REASONS).optional(), orderId: id }).strict(),
  account: z.object({ action: z.enum(ACCOUNT_ACTIONS) }).strict(),
} as const;

export const notifSchema = z.discriminatedUnion('kind', [
  item('live', notifParamsSchemas.live),
  item('stamp', notifParamsSchemas.stamp),
  item('reply', notifParamsSchemas.reply),
  item('goal', notifParamsSchemas.goal),
  item('streak', notifParamsSchemas.streak),
  item('pay', notifParamsSchemas.pay),
  item('account', notifParamsSchemas.account),
]);
export const notifListSchema = z.array(notifSchema).max(NOTIF_LIST_MAX);

const toggles = Object.fromEntries(NOTIF_TOGGLE_KINDS.map((k) => [k, z.boolean()])) as Record<(typeof NOTIF_TOGGLE_KINDS)[number], z.ZodBoolean>;
/** The switches of SPEC-21b: absent in the answer of an older server (`notifSettingsFrom` puts the defaults). */
const streamSwitches = Object.fromEntries(Object.values(NOTIF_STREAM_SWITCH).map((k) => [k, z.boolean().optional()])) as Record<NotifStreamSwitch, z.ZodOptional<z.ZodBoolean>>;
export const notifSettingsSchema = z.object({ enabled: z.boolean(), kinds: z.object({ ...toggles, ...streamSwitches }).strict() }).strict();
/** `PATCH /api/me/notification-settings`: a service kind (`pay`, `account`) or an unknown one is rejected. */
export const notifSettingsPatchBody = z.object({ enabled: z.boolean().optional(), kinds: z.object({ ...toggles, ...streamSwitches }).partial().strict().optional() }).strict();
export type NotifSettingsPatchBody = z.infer<typeof notifSettingsPatchBody>;

/** `POST /api/me/notifications/read`: up to 60 ids, or all. */
export const notifReadBody = z.union([z.object({ ids: z.array(id).min(1).max(NOTIF_LIST_MAX) }).strict(), z.object({ all: z.literal(true) }).strict()]);
export type NotifReadBodyParsed = z.infer<typeof notifReadBody>;

const readTarget = z.union([z.object({ ids: z.array(id).max(NOTIF_LIST_MAX) }).strict(), z.literal('all')]);
export const notifEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('added'), item: notifSchema }).strict(),
  z.object({ type: z.literal('read'), target: readTarget }).strict(),
  z.object({ type: z.literal('snapshot'), items: notifListSchema }).strict(),
  z.object({ type: z.literal('settings'), settings: notifSettingsSchema }).strict(),
]);
