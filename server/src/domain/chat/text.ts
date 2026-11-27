/**
 * Chat text (SPEC-15 AC-4, [А20]). Normalisation is chat-specific; the rules themselves are only
 * `textRulesFor` of `@time2fest/rules/text` (no copy).
 */
import { textRulesFor, type TextRuleReason } from '@time2fest/rules/text';

/** NFC, every whitespace run (newlines, tabs, line separators) to one space, trimmed. */
export function normaliseText(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Longest reply excerpt (AC-26); equal to `EXCERPT_MAX` of `lib/chat/send.ts`. */
export const EXCERPT_MAX = 60;

/** Reply excerpt (AC-26): the same as `excerptOf` of `lib/chat/send.ts` (the site cannot be imported here). */
export function excerptOf(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length <= EXCERPT_MAX ? t : `${t.slice(0, EXCERPT_MAX - 1).trimEnd()}…`;
}

/** `null` = the text is fine; otherwise the first shared rule it breaks. */
export function checkText(normalised: string): { reason: TextRuleReason } | null {
  return textRulesFor('message', normalised);
}
