/**
 * Consent of a checkout start (SPEC-17 AC-6, AC-63, [А14]), ring 1 — pure. Both boxes must be exactly `true` and the
 * text version the current edition; the order stores both instants (server clock), the version and the site locale.
 * Current edition (S17-07): the newest version (the one the site shows, even before its effective date); the one
 * before it is still accepted until 24 h after the newest version's date (a tab opened before the change), never later.
 */
import { LEGAL_TEXT_VERSIONS } from '@time2fest/contracts';

export const ORDER_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type OrderLocale = (typeof ORDER_LOCALES)[number];

/** The site locale of the order: one of uk/en/es/fr, anything else (or absent) → `en`. */
export function orderLocale(value: unknown): OrderLocale {
  return typeof value === 'string' && (ORDER_LOCALES as readonly string[]).includes(value) ? (value as OrderLocale) : 'en';
}

export interface ConsentRecord {
  age18At: number;
  supplyAt: number;
  textVersion: string;
}

/** How long the previous edition is still accepted after the newest one's date. */
export const CONSENT_GRACE_MS = 24 * 3_600_000;

/** Whether `version` may be consented to at `now` (versions are `YYYY-MM-DD` effective dates). */
export function acceptedTextVersion(version: string, now: number, versions: readonly string[] = LEGAL_TEXT_VERSIONS): boolean {
  const sorted = [...versions].sort();
  const newest = sorted.at(-1);
  if (newest === undefined) return false;
  if (version === newest) return true;
  if (version !== sorted.at(-2)) return false;
  const effective = Date.parse(`${newest}T00:00:00Z`);
  return Number.isFinite(effective) && now < effective + CONSENT_GRACE_MS;
}

/** The stored consent, or `null` when either box is not exactly `true` or the version is not accepted now. */
export function consentRecord(consent: unknown, now: number, versions: readonly string[] = LEGAL_TEXT_VERSIONS): ConsentRecord | null {
  if (typeof consent !== 'object' || consent === null) return null;
  const c = consent as Record<string, unknown>;
  if (c.age18 !== true || c.immediateSupply !== true) return null;
  if (typeof c.textVersion !== 'string' || !acceptedTextVersion(c.textVersion, now, versions)) return null;
  return { age18At: now, supplyAt: now, textVersion: c.textVersion };
}
