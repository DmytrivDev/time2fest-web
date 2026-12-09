/**
 * AC-20: no forbidden glossary variants in es/fr values.
 * es: «huso», «vosotros», «usted»; fr: «vous», «votre». Exempt: document keys (`legal.*`) and `pass.buy.consent*`
 * (the policy documents and the consent texts use usted/vous by the glossary).
 */
import { describe, expect, it } from 'vitest';
import { flat, list } from './catalog-util';

const EXEMPT_PREFIXES = ['legal.', 'pass.buy.consent', 'prelaunch.overrides.'];
// Unicode word boundaries: letters (incl. accents) must not touch the match; husos / vosotras are caught as variants.
const RULES = {
  es: /(?<![\p{L}\p{N}_])(husos?|vosotros|vosotras|usted)(?![\p{L}\p{N}_])/iu,
  fr: /(?<![\p{L}\p{N}_])(vous|votre)(?![\p{L}\p{N}_])/iu,
} as const;

describe('каталоги: терміни глосарію (AC-20)', () => {
  it.each(['es', 'fr'] as const)('%s без заборонених варіантів', (loc) => {
    const hits: string[] = [];
    for (const [k, v] of Object.entries(flat[loc])) {
      if (EXEMPT_PREFIXES.some((p) => k.startsWith(p))) continue;
      const m = RULES[loc].exec(v);
      if (m) hits.push(`${k}: «${m[1]}»`);
    }
    expect(hits.length, `${loc}: ${hits.length} forbidden variants\n${list(hits)}`).toBe(0);
  });
});
