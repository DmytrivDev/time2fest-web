import { describe, expect, it } from 'vitest';
import { LOCALE_TAGS, localeTag, upperInSite } from '@/lib/i18n/localeTag';

const INSTANT = Date.parse('2027-01-01T15:05:00Z');

describe('SPEC-25 locale tags (AC-25, AC-26)', () => {
  it('maps the four site locales to Intl tags', () => {
    expect(LOCALE_TAGS).toEqual({ uk: 'uk-UA', en: 'en-US', es: 'es-ES', fr: 'fr-FR' });
    expect(localeTag('xx')).toBe('xx');
  });

  it.each([
    ['uk', '1 січня'],
    ['en', 'January 1'],
    ['es', '1 de enero'],
    ['fr', '1 janvier'],
  ])('date in %s', (l, want) => {
    expect(new Intl.DateTimeFormat(localeTag(l), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(INSTANT)).toBe(want);
  });

  it.each([
    ['uk', '1 234 567'],
    ['en', '1,234,567'],
    ['es', '1.234.567'],
    ['fr', '1 234 567'],
  ])('number in %s', (l, want) => {
    expect(new Intl.NumberFormat(localeTag(l)).format(1234567).replace(/[\s\u00a0\u202f]/g, ' ')).toBe(want);
  });

  it('uk tag formats exactly like the bare uk language', () => {
    expect(new Intl.NumberFormat('uk-UA').format(1234.5)).toBe(new Intl.NumberFormat('uk').format(1234.5));
    expect(upperInSite('київ')).toBe('КИЇВ');
  });
});
