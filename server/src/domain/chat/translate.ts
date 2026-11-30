/**
 * Chat translation rules (SPEC-16 [П-9]; AC-38, AC-41, EC-8), ring 1: pure, `now` injected.
 * - `to` is one of the site languages (`uk|en|es|fr`); the body schema already refuses others, this is the domain check.
 * - `translateStep`: `to` equal to the stored `lang` → the stored text, no AI; otherwise an AI call with `from` = the
 *   stored `lang`, or without `from` when the server could not tell (`und`, EC-8: the provider detects it).
 * - `ceilingRetryAfterMs`: no per-pass product limit (OQ-2, 29.11); `translate-limit` only while the shared AI ceiling
 *   is exhausted, and its `retryAfterMs` runs to the end of the exhausted bucket (night or month, the later one).
 */
import { CHAT_TRANSLATE_LANGS, type ChatTranslateLang } from '@time2fest/contracts';

/** Chat messages are up to 500 characters; the SPEC-09 service default (200) stays for its other callers ([А16]). */
export const CHAT_TRANSLATE_MAX_INPUT = 500;
/** `retryAfterMs` when the ceiling counts as reached without a bucket at it (the spend store is down). */
export const CEILING_UNKNOWN_RETRY_MS = 60_000;
/** The `from` of the answer when the server could not tell the language (EC-8). */
export const UNKNOWN_LANG = 'und';

export const isTranslateLang = (to: unknown): to is ChatTranslateLang =>
  typeof to === 'string' && (CHAT_TRANSLATE_LANGS as readonly string[]).includes(to);

export type TranslateStep = { kind: 'same' } | { kind: 'ai'; from?: string };

export function translateStep(lang: string | null, to: string): TranslateStep {
  if (lang !== null && lang === to) return { kind: 'same' };
  return lang === null || lang === UNKNOWN_LANG ? { kind: 'ai' } : { kind: 'ai', from: lang };
}

/** The `from` of an answer: the stored language, `und` when unknown. */
export const answerFrom = (lang: string | null): string => (lang === null || lang === '' ? UNKNOWN_LANG : lang);

export interface CeilingBucket {
  period: string;
  usd: number;
  ceilingUsd: number;
}

export interface CeilingTotals {
  night: CeilingBucket | null;
  month: CeilingBucket;
}

/** End of a bucket: `night:YYYY` ends 01.01 of YYYY+1 at 14:00 UTC; `month:YYYY-MM` at the next month's start. */
export function bucketEnd(period: string): number | null {
  const night = /^night:(\d{4})$/.exec(period);
  if (night) return Date.UTC(Number(night[1]) + 1, 0, 1, 14);
  const month = /^month:(\d{4})-(\d{2})$/.exec(period);
  if (month) return Date.UTC(Number(month[1]), Number(month[2]), 1);
  return null;
}

/** Time until every exhausted bucket ends (≥ 1 ms); a fixed minute when none is exhausted (store down). */
export function ceilingRetryAfterMs(now: number, totals: CeilingTotals): number {
  let until: number | null = null;
  for (const b of [totals.night, totals.month]) {
    if (b === null || b.usd < b.ceilingUsd) continue;
    const end = bucketEnd(b.period);
    if (end !== null && (until === null || end > until)) until = end;
  }
  return until === null ? CEILING_UNKNOWN_RETRY_MS : Math.max(1, until - now);
}
