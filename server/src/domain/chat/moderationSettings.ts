/** Chat moderation settings (SPEC-16 AC-25), ring 1: pure parse with bounds over `CHAT_MODERATION_DEFAULTS`. */
import { CHAT_MODERATION_DEFAULTS } from '@time2fest/contracts';

export interface ChatModerationSettings {
  newAuthorMessages: number;
  holdNewAuthorsRooms: readonly string[];
  reviewHoldMinutes: number;
  fallbackSlowSeconds: number;
  spikePerMinute: number;
  spikeSlowSeconds: number;
  reportLimit: number;
  reportWindowMinutes: number;
  nightReportHide: number;
  unattendedWorldSlowSeconds: number;
  commentPassPercent: number;
  quietPassPercent: number;
}

export type ChatModerationField = keyof ChatModerationSettings;

export const DEFAULT_CHAT_MODERATION: ChatModerationSettings = { ...CHAT_MODERATION_DEFAULTS };

/** Inclusive integer bounds per numeric field (same as the owner body schema). */
export const CHAT_MODERATION_BOUNDS: Record<Exclude<ChatModerationField, 'holdNewAuthorsRooms'>, readonly [number, number]> = {
  newAuthorMessages: [1, 20],
  reviewHoldMinutes: [1, 120],
  fallbackSlowSeconds: [0, 300],
  spikePerMinute: [50, 10_000],
  spikeSlowSeconds: [0, 300],
  reportLimit: [1, 100],
  reportWindowMinutes: [1, 1440],
  nightReportHide: [1, 20],
  unattendedWorldSlowSeconds: [0, 300],
  commentPassPercent: [0, 100],
  quietPassPercent: [0, 100],
};

export type ParsedChatModeration = { ok: true; value: ChatModerationSettings } | { ok: false; failing: ChatModerationField[] };

const isRoomList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every((r) => typeof r === 'string' && r.length > 0 && r.length <= 64);

/** Absent (or `null`) fields take the default; a present field out of bounds is named in `failing`. */
export function parseChatModeration(raw: unknown): ParsedChatModeration {
  const doc = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const value: ChatModerationSettings = { ...DEFAULT_CHAT_MODERATION };
  const failing: ChatModerationField[] = [];
  for (const key of Object.keys(CHAT_MODERATION_BOUNDS) as (keyof typeof CHAT_MODERATION_BOUNDS)[]) {
    const v = doc[key];
    if (v === undefined || v === null) continue;
    const [min, max] = CHAT_MODERATION_BOUNDS[key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) value[key] = v;
    else failing.push(key);
  }
  const rooms = doc.holdNewAuthorsRooms;
  if (rooms !== undefined && rooms !== null) {
    if (isRoomList(rooms)) value.holdNewAuthorsRooms = [...rooms];
    else failing.push('holdNewAuthorsRooms');
  }
  return failing.length === 0 ? { ok: true, value } : { ok: false, failing };
}
