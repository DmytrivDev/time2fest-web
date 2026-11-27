/** Room window (SPEC-15 AC-6, [А13]): at most `roomsPer10Min` distinct rooms in a sliding window. Pure; `now` is injected. */
export interface RoomWindowCfg {
  roomsPer10Min: number;
  roomWindowMs: number;
}

export function roomAllowed(
  recent: readonly { room: string; at: number }[],
  room: string,
  now: number,
  cfg: RoomWindowCfg,
): boolean {
  const rooms = new Set<string>();
  for (const r of recent) if (r.at > now - cfg.roomWindowMs) rooms.add(r.room);
  return rooms.has(room) || rooms.size < cfg.roomsPer10Min;
}
