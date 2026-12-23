import { describe, expect, it } from 'vitest';
import { legalHref, otherLangHref } from '@/lib/legal/siteLinks';

describe('legal links (SPEC-25 AC-6, AC-7)', () => {
  it('повний сайт: посилання всередині сторінки — шлях без мови; «Ціни» лишаються (SPEC-22b), /payments/ → /refunds/', () => {
    expect(legalHref('/privacy/', 'es', false)).toBe('/privacy/');
    expect(legalHref('/pricing/#x', 'fr', false)).toBe('/pricing/#x');
    expect(legalHref('/payments/', 'fr', false)).toBe('/refunds/');
    expect(legalHref('https://a.b/', 'fr', false)).toBe('https://a.b/');
  });

  it('повний сайт: «іншими мовами» — адреса збірки цієї мови (en без префікса)', () => {
    expect(otherLangHref('/privacy/', 'en', false)).toBe('/privacy/');
    expect(otherLangHref('/privacy/', 'uk', false)).toBe('/uk/privacy/');
    expect(otherLangHref('/terms/', 'es', false)).toBe('/es/terms/');
    expect(otherLangHref('/refunds/', 'fr', false)).toBe('/fr/refunds/');
  });

  it('демо лишає /en/<doc>/ і українську без префікса', () => {
    expect(legalHref('/privacy/', 'en', true)).toBe('/en/privacy/');
    expect(legalHref('/privacy/', 'uk', true)).toBe('/privacy/');
    expect(legalHref('/payments/#a', 'fr', true)).toBe('/fr/refunds/#a');
    expect(legalHref('/pricing/#x', 'fr', true)).toBe('/pass/#x');
    expect(otherLangHref('/privacy/', 'es', true)).toBe('/es/privacy/');
  });
});
