/**
 * Send decision (SPEC-15 AC-3, [А15]): pure ordered checks, the first failing one wins. Order and codes follow
 * `lib/chat/send.ts` `validateSend`: chat-closed, banned, room-forbidden, text (empty/too-long/link-forbidden),
 * nick-required, slow-mode. Text is judged only by `@time2fest/rules/text`.
 */
import { NICK_MIN } from '@time2fest/rules/text';
import { checkText } from './text';

export type SendReason =
  | 'chat-closed'
  | 'banned'
  | 'room-forbidden'
  | 'empty'
  | 'too-long'
  | 'link-forbidden'
  | 'nick-required'
  | 'slow-mode';

/** Seam error codes of the http layer. */
export type SendCode = 'unavailable' | 'forbidden' | 'validation' | 'rate_limited';

export interface SendDecisionInput {
  chatOpen: boolean;
  banned: boolean;
  roomAllowed: boolean;
  /** Already normalised text. */
  text: string;
  nick?: string | null;
  slowSeconds: number;
  /** Time of the subject's previous send into this room, if any. */
  lastSentInRoomAt?: number | null;
  now: number;
  /** The project's own account may post links (owner decision 2026-12-31). */
  linksAllowed?: boolean;
}

export interface SendRefusal {
  code: SendCode;
  reason: SendReason;
  retryAfterMs?: number;
}

export function decideSend(i: SendDecisionInput): SendRefusal | null {
  if (!i.chatOpen) return { code: 'unavailable', reason: 'chat-closed' };
  if (i.banned) return { code: 'forbidden', reason: 'banned' };
  if (!i.roomAllowed) return { code: 'forbidden', reason: 'room-forbidden' };
  const bad = checkText(i.text);
  if (bad && !(i.linksAllowed && bad.reason === 'link-forbidden')) {
    // textRulesFor('message') yields only these three reasons.
    return { code: 'validation', reason: bad.reason as 'empty' | 'too-long' | 'link-forbidden' };
  }
  if (!i.nick || i.nick.trim().length < NICK_MIN) return { code: 'validation', reason: 'nick-required' };
  // A send dated after now (the test clock went back) never blocks: the pause would last for days.
  if (i.slowSeconds > 0 && i.lastSentInRoomAt != null && i.lastSentInRoomAt <= i.now) {
    const wait = i.lastSentInRoomAt + i.slowSeconds * 1000 - i.now;
    if (wait > 0) return { code: 'rate_limited', reason: 'slow-mode', retryAfterMs: wait };
  }
  return null;
}
