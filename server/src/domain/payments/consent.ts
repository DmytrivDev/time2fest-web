/**
 * Consent of a checkout start (SPEC-17 AC-6, AC-63, [А14]), ring 1 — pure. Both boxes must be exactly `true` and the
 * text version one the server knows; the order stores both instants (server clock), the version and the site locale.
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

/** The stored consent, or `null` when either box is not exactly `true` or the version is unknown. */
export function consentRecord(consent: unknown, now: number, versions: readonly string[] = LEGAL_TEXT_VERSIONS): ConsentRecord | null {
  if (typeof consent !== 'object' || consent === null) return null;
  const c = consent as Record<string, unknown>;
  if (c.age18 !== true || c.immediateSupply !== true) return null;
  if (typeof c.textVersion !== 'string' || !versions.includes(c.textVersion)) return null;
  return { age18At: now, supplyAt: now, textVersion: c.textVersion };
}
