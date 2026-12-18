/**
 * "Share my schedule" by a short link (owner decision 2026-12-18). Types, constants and zod-free guards; the zod
 * schemas are in `scheduleShare.schemas.ts`.
 * - `POST /api/schedule/share {showNick}` → `ScheduleShare`: a pass is needed (`forbidden` otherwise); one active link
 *   per account — sharing again returns the same id with the new `showNick`.
 * - `DELETE /api/schedule/share` → `{ok: true}`: the active link stops working; the next share makes a NEW id.
 * - `GET /api/schedule/share/:id` → `SharedSchedule` (public, no session): the CURRENT schedule of the owner, nick and
 *   flag at view time only when the owner shows the nick. Unknown id → `not_found`; a link that was turned off →
 *   `not_found` with reason `gone`.
 */

export const SCHEDULE_SHARE_PATH = '/api/schedule/share';

/** URL-safe, lowercase, without look-alikes (`0 o 1 i l`). */
export const SCHEDULE_SHARE_ID_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
export const SCHEDULE_SHARE_ID_LENGTH = 10;

/** `ApiError.reason` of the read: the link existed and was turned off by its owner. */
export const SCHEDULE_SHARE_REASONS = ['gone'] as const;
export type ScheduleShareReason = (typeof SCHEDULE_SHARE_REASONS)[number];

export interface ScheduleShare {
  id: string;
  showNick: boolean;
}

export interface ScheduleShareDisabled {
  ok: true;
}

/** What a visitor of the link sees: never an email, a subject id or anything else. */
export interface SharedSchedule {
  /** `null`: the owner hides the nick (the page shows "Traveller") or has none. */
  nick: string | null;
  /** `null` whenever `nick` is hidden, or the owner has no flag. */
  flagCode: string | null;
  /** Event ids of the owner's current schedule (ids the catalog no longer has are left out). */
  schedule: string[];
}

const ID_RE = new RegExp(`^[${SCHEDULE_SHARE_ID_ALPHABET}]{${SCHEDULE_SHARE_ID_LENGTH}}$`);

export function isScheduleShareId(x: unknown): x is string {
  return typeof x === 'string' && ID_RE.test(x);
}

/** The read address of one link (the id is checked first: no request for a malformed one). */
export function scheduleSharePath(id: string): string {
  return `${SCHEDULE_SHARE_PATH}/${encodeURIComponent(id)}`;
}

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const FLAG = /^(?:[A-Z]{2}|GB-[A-Z]{3}|[a-z]{2,8})$/;

export function parseScheduleShare(x: unknown): ScheduleShare | null {
  if (!isRec(x) || !onlyKeys(x, ['id', 'showNick'])) return null;
  return isScheduleShareId(x.id) && typeof x.showNick === 'boolean' ? { id: x.id, showNick: x.showNick } : null;
}

export function parseScheduleShareDisabled(x: unknown): ScheduleShareDisabled | null {
  return isRec(x) && onlyKeys(x, ['ok']) && x.ok === true ? { ok: true } : null;
}

export function parseSharedSchedule(x: unknown): SharedSchedule | null {
  if (!isRec(x) || !onlyKeys(x, ['nick', 'flagCode', 'schedule'])) return null;
  const nickOk = x.nick === null || (typeof x.nick === 'string' && x.nick.length <= 64);
  const flagOk = x.flagCode === null || (typeof x.flagCode === 'string' && FLAG.test(x.flagCode));
  const s = x.schedule;
  const listOk = Array.isArray(s) && s.length <= 512 && s.every((e) => typeof e === 'string' && e.length >= 1 && e.length <= 128);
  return nickOk && flagOk && listOk ? { nick: x.nick as string | null, flagCode: x.flagCode as string | null, schedule: [...(s as string[])] } : null;
}
