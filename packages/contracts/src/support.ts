/**
 * Support contact form wire vocabulary (`POST /api/support/contact`). Types only: zod-free, re-exported from `index.ts`.
 * The body schema is in `support.schemas.ts`. Success answers `{ ok: true }`; failures use the shared `ApiError`:
 * `validation/invalid-input` (400), `forbidden/captcha` (403, Turnstile refused), `rate_limited` + `retryAfterMs` (429),
 * `unavailable` (503: captcha not configured, limits store down, mail not sent).
 */
export const SUPPORT_TOPICS = ['pass', 'refund', 'account', 'streams', 'tech', 'other'] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export const SUPPORT_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type SupportLocale = (typeof SUPPORT_LOCALES)[number];

export const SUPPORT_MESSAGE_MIN = 10;
export const SUPPORT_MESSAGE_MAX = 5000;

export interface SupportContactBody {
  email: string;
  topic: SupportTopic;
  message: string;
  locale: SupportLocale;
  turnstileToken: string;
}

/** `ApiError.reason` values of `POST /api/support/contact`. */
export const SUPPORT_CONTACT_REASONS = ['captcha', 'captcha-off', 'invalid-input'] as const;
export type SupportContactReason = (typeof SUPPORT_CONTACT_REASONS)[number];
