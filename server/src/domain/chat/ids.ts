/** Deterministic ids (SPEC-15 AC-33/37, [А13]) and message ids (same shape as `lib/chat/message.ts`, random tail from the server). */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function encodeBase32(value: number, length: number): string {
  let out = '';
  let v = Math.max(0, Math.floor(value));
  for (let i = 0; i < length; i++) {
    out = CROCKFORD[v % 32] + out;
    v = Math.floor(v / 32);
  }
  return out;
}

export const metId = (momentAt: number, room: string): string => `met:${momentAt}:${room}`;
export const timePendingId = (eventId: string, version: number, room: string): string => `tp:${eventId}:${version}:${room}`;
/** `minute` = whole minute index (ms / 60000). */
export const greetingsCounterId = (room: string, minute: number): string => `gc:${room}:${minute}`;

/** 10 time chars + 16 random chars; `random` returns [0,1) (injected, so tests are deterministic). */
export function newMessageId(now: number, random: () => number): string {
  let tail = '';
  for (let i = 0; i < 16; i++) tail += CROCKFORD[Math.floor(random() * 32) % 32];
  return encodeBase32(now, 10) + tail;
}
