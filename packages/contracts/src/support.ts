/**
 * Support contact form wire vocabulary (`POST /api/support/contact`). Types only: zod-free, re-exported from `index.ts`.
 * The body schema is in `support.schemas.ts`. Success answers `{ ok: true }`; failures use the shared `ApiError`:
 * `validation/invalid-input` (400), `rate_limited` + `retryAfterMs` (429), `unavailable` (503: limits store down, mail
 * not sent). No captcha: a hidden honeypot field and a minimum fill time are the cheap anti-spam (a bot is answered `{ ok: true }`).
 */
export const SUPPORT_TOPICS = ['pass', 'refund', 'account', 'streams', 'tech', 'other'] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export const SUPPORT_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type SupportLocale = (typeof SUPPORT_LOCALES)[number];

export const SUPPORT_MESSAGE_MIN = 10;
export const SUPPORT_MESSAGE_MAX = 5000;
/** A form sent sooner than this (ms since it was opened) is treated as a bot. */
export const SUPPORT_MIN_FILL_MS = 3000;

export interface SupportContactBody {
  email: string;
  topic: SupportTopic;
  message: string;
  locale: SupportLocale;
  /** Honeypot: a hidden field humans leave empty. */
  website?: string;
  /** Milliseconds the form was open before sending. */
  elapsedMs: number;
}

/** `ApiError.reason` values of `POST /api/support/contact`. */
export const SUPPORT_CONTACT_REASONS = ['invalid-input'] as const;
export type SupportContactReason = (typeof SUPPORT_CONTACT_REASONS)[number];
