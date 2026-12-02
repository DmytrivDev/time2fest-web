/** SPEC-19 W5 (AC-55, FR-NOTIF-07): trimming of the only user text a notification carries. Pure. */
export const REPLY_TEXT_MAX = 90;

/** At most `max` characters (code points, never half a surrogate pair), single line, trimmed. */
export function trimReplyText(text: string, max: number = REPLY_TEXT_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : chars.slice(0, max).join('');
}
