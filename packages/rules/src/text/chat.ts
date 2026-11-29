/**
 * Chat rules shared by the site and the server (SPEC-15 AC-6, AC-26, AC-49; A15-02): one source, no copies.
 * Pure; `now` is injected.
 */

/** Longest reply excerpt (AC-26). */
export const EXCERPT_MAX = 60;

/** Reply excerpt (AC-26): trimmed, whitespace runs collapsed, at most `EXCERPT_MAX` with an ellipsis. */
export function excerptOf(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length <= EXCERPT_MAX ? t : `${t.slice(0, EXCERPT_MAX - 1).trimEnd()}…`;
}

export interface RoomWindowCfg {
  roomsPer10Min: number;
  roomWindowMs: number;
}

/**
 * Room window (AC-6, AC-49): at most `roomsPer10Min` distinct rooms written to in the sliding window; a room already
 * in the window is always allowed. A write counts while `now - roomWindowMs < at <= now + roomWindowMs`: the upper
 * bound drops writes far ahead of the clock (the clock was moved back, e.g. a test reset).
 */
export function roomWriteAllowed(recent: readonly { room: string; at: number }[], room: string, now: number, cfg: RoomWindowCfg): boolean {
  const rooms = new Set<string>();
  for (const r of recent) if (r.at > now - cfg.roomWindowMs && r.at <= now + cfg.roomWindowMs) rooms.add(r.room);
  return rooms.has(room) || rooms.size < cfg.roomsPer10Min;
}
