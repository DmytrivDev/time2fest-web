/**
 * AC-21: every uk value of base da02dc2d stays byte-identical (new keys are only added).
 * AC-22: pass.buy.consentAge / consentImmediate stay byte-identical in all four files (SPEC-17 [А14]).
 * uk-base.sha.json holds sha1 of each UTF-8 string value, taken at the base commit.
 */
import { describe, expect, it } from 'vitest';
import base from './uk-base.sha.json';
import { LOCALES, flat, list, sha1 } from './catalog-util';

const ukBase = base.uk as Record<string, string>;
const consent = base.consent as Record<string, Record<string, string>>;

describe('каталоги: заморожені значення', () => {
  it('uk: жодне базове значення не змінилось і не зникло (AC-21)', () => {
    const changed = Object.entries(ukBase)
      .filter(([k, h]) => typeof flat.uk[k] !== 'string' || sha1(flat.uk[k]) !== h)
      .map(([k]) => k);
    expect(changed.length, `${changed.length} uk values changed or removed\n${list(changed)}`).toBe(0);
  });

  it.each(LOCALES)('%s: тексти згод байт у байт (AC-22)', (loc) => {
    for (const [k, h] of Object.entries(consent[loc] ?? {})) {
      expect(typeof flat[loc][k], `${loc} ${k} missing`).toBe('string');
      expect(sha1(flat[loc][k] as string), `${loc} ${k}`).toBe(h);
    }
    expect(Object.keys(consent[loc] ?? {})).toHaveLength(2);
  });
});
