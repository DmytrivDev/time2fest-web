/** SPEC-26 AC-12: the buyer's gift letter — link, certificate link, consent block, deterministic id, 4 languages. */
import { describe, expect, it } from 'vitest';
import { passGiftMail, passGiftMailId } from '../../src/mail/templates/passGift';
import { CONSENT_TEXTS } from '../../src/mail/templates/passPurchaseConsent';

const base = {
  orderId: '11111111-1111-4111-8111-111111111111',
  giftId: '22222222-2222-4222-8222-222222222222',
  from: 'Time2Fest <hello@mail.time2fest.com>',
  to: 'buyer@example.com',
  priceCents: 700,
  currency: 'USD',
  paidAt: Date.UTC(2026, 11, 20, 10, 0),
  textVersion: '2026-12-08',
  consentAge18At: Date.UTC(2026, 11, 20, 9, 59),
  consentSupplyAt: Date.UTC(2026, 11, 20, 9, 59),
  link: 'https://time2fest.com/uk/gift/#' + 'A'.repeat(43),
  recipientName: 'Таня <b>',
  signature: 'Мама & тато',
  siteUrl: 'https://time2fest.com',
};

describe('passGift mail', () => {
  it.each(['uk', 'en', 'es', 'fr'] as const)('%s: link, certificate, consent texts, escaped names', (locale) => {
    const m = passGiftMail({ ...base, locale });
    expect(m.id).toBe(passGiftMailId(base.orderId));
    expect(m.class).toBe('other');
    expect(m.text).toContain(base.link);
    expect(m.html).toContain(base.link);
    expect(m.text).toContain(`/pass/?gift=${base.giftId}`);
    const texts = CONSENT_TEXTS['2026-12-08']![locale];
    expect(m.text).toContain(texts.age18);
    expect(m.text).toContain(texts.immediateSupply);
    expect(m.html).toContain('Таня &lt;b&gt;');
    expect(m.html).toContain('Мама &amp; тато');
    expect(m.html).not.toContain('<b>');
    expect(m.subject).not.toMatch(/[—–]/);
  });
  it('no name → no "for" row; unknown locale → en', () => {
    const m = passGiftMail({ ...base, locale: 'de', recipientName: null });
    expect(m.subject).toContain('your gift');
    expect(m.text).not.toContain('For:');
  });
});
