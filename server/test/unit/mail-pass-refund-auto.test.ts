/**
 * SPEC-17 W21 (AC-48, [П-7]): the `passRefundAuto` mail — uk/en/es/fr (default en), informal, frame C, class `other`, reason line per refund reason,
 * `support@time2fest.com`, deterministic id from the order id, only this order's data (snapshot).
 */
import { describe, expect, it } from 'vitest';
import { REFUND_REASONS } from '../../src/domain/payments/order';
import { passRefundAutoMail, passRefundAutoMailId } from '../../src/mail/templates/passRefundAuto';
import { passPurchaseConsentMailId } from '../../src/mail/templates/passPurchaseConsent';

const ORDER = '5d6e7f80-91a2-4b3c-8d4e-5f60718293a4';
const input = { orderId: ORDER, from: 'Time2Fest <code@mail.time2fest.com>', to: 'buyer@example.test', priceCents: 700, currency: 'USD', reason: 'mismatch' as const };

describe('passRefundAuto mail (AC-48)', () => {
  it.each(['uk', 'en', 'es', 'fr'] as const)('%s: renders in frame C, informal, support address', (locale) => {
    const m = passRefundAutoMail({ ...input, locale });
    expect(m.html).toContain(`lang="${locale}"`);
    expect(m.html).toContain('background:#121214');
    expect(m.html).toContain('celebrate the world');
    expect(m.html).toContain('mailto:support@time2fest.com');
    expect(m.text).not.toMatch(/Ваш|ви /i);
    expect(m.text).not.toMatch(/\bvotre\b|\bvous\b|\btu reçois\b/i);
    if (locale !== 'uk') expect(`${m.subject}${m.text}${m.html}`).not.toMatch(/[\u0400-\u04FF]/);
  });
  it('no locale: en', () => {
    expect(passRefundAutoMail(input).html).toContain('lang="en"');
    expect(passRefundAutoMail({ ...input, locale: 'de' }).subject).toContain('refunding');
  });

  it('snapshot: this order only, the reason, support', () => {
    const m = passRefundAutoMail({ ...input, locale: 'uk' });
    expect(m.class).toBe('other');
    expect(m.html).toContain('lang="uk"');
    expect(m.text).toContain('support@time2fest.com');
    expect(m.text).toContain(ORDER);
    expect(m.text).toContain('7.00 USD');
    // Nothing but this order's own amount.
    expect(m.text.match(/\d+\.\d{2} USD/g)).toEqual(['7.00 USD']);
    expect({ subject: m.subject, text: m.text }).toMatchSnapshot();
  });

  it('a reason line for every refund reason, distinct', () => {
    const lines = REFUND_REASONS.map((reason) => passRefundAutoMail({ ...input, reason, locale: 'uk' }).text.split('\n')[1]);
    expect(new Set(lines).size).toBe(REFUND_REASONS.length);
    for (const l of lines) expect(l).toMatch(/^Причина: /);
  });

  it('a deterministic id, different from the consent mail of the same order', () => {
    const m = passRefundAutoMail(input);
    expect(m.id).toBe(passRefundAutoMailId(ORDER));
    expect(passRefundAutoMail({ ...input, reason: 'pass-owned' }).id).toBe(m.id);
    expect(m.id).not.toBe(passPurchaseConsentMailId(ORDER));
    expect(m.headers['Message-ID']).toBe(`<${m.id}@mail.time2fest.com>`);
  });
});

it('SPEC-27: the letter of a Streamer Pass order names the Streamer Pass in every language', () => {
  const NAME = { uk: ['Пас для стрімера', 'Новорічний'], en: ['Streamer Pass', 'New Year Pass'], es: ['Pase de streamer', 'Año Nuevo'], fr: ['Pass Streamer', 'Nouvel An'] } as const;
  for (const [locale, [own, plain]] of Object.entries(NAME)) {
    const m = passRefundAutoMail({ ...input, locale, reason: 'pass-owned', tier: 'streamer' });
    expect(m.subject, locale).toContain(own);
    expect(m.text, locale).toContain(own);
    expect(m.text, locale).not.toContain(plain);
  }
});
