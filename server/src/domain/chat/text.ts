/**
 * Chat text (SPEC-15 AC-4, [А20]). Normalisation is chat-specific; the rules themselves are only
 * `textRulesFor` of `@time2fest/rules/text` (no copy).
 */
import { textRulesFor, type TextRuleReason } from '@time2fest/rules/text';

/** NFC, every whitespace run (newlines, tabs, line separators) to one space, trimmed. */
export function normaliseText(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Reply excerpt (AC-26): the shared rule of `@time2fest/rules/text`, the same function the site uses (A15-02). */
export { EXCERPT_MAX, excerptOf } from '@time2fest/rules/text';

/** `null` = the text is fine; otherwise the first shared rule it breaks. */
export function checkText(normalised: string): { reason: TextRuleReason } | null {
  return textRulesFor('message', normalised);
}
