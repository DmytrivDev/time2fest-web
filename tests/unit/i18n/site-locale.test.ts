import { describe, expect, it } from 'vitest';
import { inSiteLocale, resolveSiteLocale, SITE_LOCALE } from '@/lib/i18n/siteLocale';

describe('SPEC-25 site locale (AC-1, AC-8)', () => {
  it.each([
    [undefined, 'uk'],
    ['', 'uk'],
    ['xx', 'uk'],
    ['uk', 'uk'],
    ['en', 'en'],
    ['es', 'es'],
    ['fr', 'fr'],
  ])('env %j -> %s', (raw, expected) => {
    expect(resolveSiteLocale(raw, false)).toBe(expected);
  });

  it('the demo build is always English', () => {
    for (const raw of [undefined, 'uk', 'es', 'fr']) expect(resolveSiteLocale(raw, true)).toBe('en');
  });

  it('the prelaunch build is always Ukrainian', () => {
    for (const raw of [undefined, 'en', 'es', 'fr']) expect(resolveSiteLocale(raw, false, true)).toBe('uk');
  });

  it('the unit-test build (no env) is Ukrainian and inSiteLocale picks the uk value', () => {
    expect(SITE_LOCALE).toBe('uk');
    expect(inSiteLocale({ uk: 'так', en: 'yes', es: 'sí', fr: 'oui' })).toBe('так');
  });
});
