/**
 * Gift texts (SPEC-26 [Г3]), ring 1 — pure. The recipient name (optional) and the buyer's signature are shown on the
 * certificate, the activation page and the buyer's letter: control and format characters are dropped, whitespace runs
 * become one space, the ends are trimmed and the text is cut to its limit (by code points, never splitting a pair).
 */
import { GIFT_NAME_MAX, GIFT_SIGNATURE_MAX } from '@time2fest/contracts';

// C0/C1 controls, bidi overrides/isolates, zero-width and other invisible format characters.
// eslint-disable-next-line no-control-regex -- stripping control characters is the point here
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/g;

/** The cleaned text, or `''` when nothing visible is left. */
export function cleanGiftText(raw: string, max: number): string {
  const flat = raw.replace(/[\r\n\t]+/g, ' ').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  return Array.from(flat).slice(0, max).join('').trim();
}

export type GiftTexts = { recipientName: string | null; signature: string };

/** Both texts of a start body; `null` when the signature is empty after cleaning (→ `validation/invalid-input`). */
export function giftTextsOf(input: { recipientName?: string | undefined; signature: string }): GiftTexts | null {
  const signature = cleanGiftText(input.signature, GIFT_SIGNATURE_MAX);
  if (signature === '') return null;
  const name = input.recipientName === undefined ? '' : cleanGiftText(input.recipientName, GIFT_NAME_MAX);
  return { recipientName: name === '' ? null : name, signature };
}
