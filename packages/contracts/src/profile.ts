/**
 * Profile wire vocabulary (SPEC-11). Types and constants only: zod-free, re-exported from `index.ts`.
 * The service interface stays in `lib/api/contracts/profile.ts`; the schemas are in `profile.schemas.ts`.
 */

/** `ApiError.reason` values of the profile routes that are not nick verdicts (additive). */
export const PROFILE_REASONS = ['google-taken', 'last-method', 'same-email', 'schedule-full', 'taken'] as const;
export type ProfileReason = (typeof PROFILE_REASONS)[number];

/** Keys of `ProfileSettings` accepted on the wire (unknown key → `invalid-input`). */
export const PROFILE_SETTINGS_KEYS = [
  'hour12',
  'homeCountry',
  'homeZoneId',
  'showPassport',
  'showPath',
  'passportHints',
  'quietDefault',
  'reminderEmails',
] as const;
export type ProfileSettingsKey = (typeof PROFILE_SETTINGS_KEYS)[number];

/** Special flag codes besides ISO 3166-1 alpha-2 country codes [Q5] (as on the site, `Flag.tsx`). */
export const SPECIAL_FLAG_CODES = ['earth', 'EU', 'un', 'GB-ENG', 'GB-SCT', 'GB-WLS', 'pride', 'trans', 'bisexual'] as const;
export type SpecialFlagCode = (typeof SPECIAL_FLAG_CODES)[number];

/** Event `profile` on channel `user:#<id>`: the client re-reads the profile. */
export interface ProfileEvent {
  type: 'profile';
  id: string;
  data: Record<string, never>;
}

/**
 * Account self-deletion and data export (SPEC-20 part, pulled forward 2026-12-04, owner decision 4.12):
 * - `POST /api/me/delete` `{}` → `AccountDeleted`; an account session only; same-origin; the session cookies are cleared
 *   and every session of the account ends. An active pass is not refunded (owner 2026-12-03). Orders are anonymised,
 *   not deleted (accounting, 3 years).
 * - `GET /api/me/export` → the bare `AccountExport` JSON as an attachment (no `{ok, value}` envelope); errors keep the envelope.
 */
export const ACCOUNT_DATA_PATHS = { delete: '/api/me/delete', export: '/api/me/export' } as const;

/** `format` of the export file; a new shape gets a new tag. */
export const ACCOUNT_EXPORT_FORMAT = 'time2fest-export-1';

/** `unavailable` reasons: a handler failed; nothing was lost, the call can be repeated. */
export const ACCOUNT_DATA_REASONS = ['erase-failed', 'export-failed'] as const;
export type AccountDataReason = (typeof ACCOUNT_DATA_REASONS)[number];

export interface AccountDeleted {
  deleted: true;
}

/** Data the service keeps without a handler (short-lived keys), or keeps anonymised: named with its retention. */
export interface AccountExportKept {
  capability: string;
  retention: string;
  description: string;
}

export interface AccountExport {
  format: typeof ACCOUNT_EXPORT_FORMAT;
  /** ISO time of the export. */
  exportedAt: string;
  /** One entry per capability that stores data about the account (`null` = nothing stored there). */
  data: Record<string, unknown>;
  kept: AccountExportKept[];
}
