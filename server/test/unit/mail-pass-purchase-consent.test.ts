/**
 * SPEC-17 W54 (AC-63, [П-7a]): the `passPurchaseConsent` mail — 4 locales (snapshot), fallback `en`, deterministic id,
 * class `other`, only this order's data; the checkbox strings of the newest edition are exactly the site's
 * `pass.buy.consentAge` / `consentImmediate` in `messages/*.json` (the strings the buyer ticked).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@time2fest/contracts';
import {
  CONSENT_MAIL_LOCALES,
  CONSENT_TEXTS,
  passPurchaseConsentMail,
  passPurchaseConsentMailId,
  type PassPurchaseConsentInput,
} from '../../src/mail/templates/passPurchaseConsent';

const ORDER = '0b9c1d2e-3f40-4a5b-8c6d-7e8f90a1b2c3';
const base: PassPurchaseConsentInput = {
  orderId: ORDER,
  from: 'Time2Fest <code@mail.time2fest.com>',
  to: 'buyer@example.test',
  locale: 'uk',
  priceCents: 700,
  currency: 'USD',
  paidAt: Date.UTC(2026, 11, 31, 21, 5),
  textVersion: '2026-12-03',
  consentAge18At: Date.UTC(2026, 11, 31, 21, 3),
  consentSupplyAt: Date.UTC(2026, 11, 31, 21, 3),
};
const messagesDir = path.resolve(__dirname, '../../../messages');

describe('passPurchaseConsent mail (AC-63)', () => {
  for (const locale of CONSENT_MAIL_LOCALES) {
    it(`${locale}: subject, text and html carry the order, the price, both consents and the edition`, () => {
      const m = passPurchaseConsentMail({ ...base, locale });
      const texts = CONSENT_TEXTS['2026-12-03']![locale];
      expect(m.class).toBe('other');
      expect(m.to).toBe('buyer@example.test');
      for (const part of [m.text, m.html]) {
        expect(part).toContain(ORDER);
        expect(part).toContain('7.00 USD');
        expect(part).toContain('2026-12-03');
        expect(part).toContain('2026-12-31 21:05 UTC');
        expect(part).toContain('support@time2fest.com');
      }
      expect(m.text).toContain(texts.age18);
      expect(m.text).toContain(texts.immediateSupply);
      expect(m.text).toContain(locale === 'en' ? 'https://time2fest.com/terms/' : `https://time2fest.com/${locale}/terms/`);
      expect(m.text).toContain(locale === 'en' ? 'https://time2fest.com/refunds/' : `https://time2fest.com/${locale}/refunds/`);
      expect(m.html).toContain(`lang="${locale}"`);
      expect(m.html).toContain('background:#121214');
      expect(m.html).toContain('celebrate the world');
      expect(m.html).not.toMatch(/<img|background-image/);
      expect(m.text).not.toMatch(/(Ваш|Ви відмітили|vous|votre|Vous)/);
      expect({ subject: m.subject, text: m.text }).toMatchSnapshot();
    });
  }

  it('an unknown or missing locale falls back to en', () => {
    expect(passPurchaseConsentMail({ ...base, locale: 'de' }).subject).toBe(passPurchaseConsentMail({ ...base, locale: 'en' }).subject);
    expect(passPurchaseConsentMail({ ...base, locale: null }).html).toContain('lang="en"');
  });

  it('the id is derived from the order id (same on every retry) and is in every idempotency header', () => {
    const a = passPurchaseConsentMail(base);
    const b = passPurchaseConsentMail({ ...base, locale: 'fr' });
    expect(a.id).toBe(passPurchaseConsentMailId(ORDER));
    expect(b.id).toBe(a.id);
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(a.headers['Message-ID']).toBe(`<${a.id}@mail.time2fest.com>`);
    expect(a.headers['Resend-Idempotency-Key']).toBe(a.id);
    expect(passPurchaseConsentMailId('another-order')).not.toBe(a.id);
  });

  it('every known text version has consent strings; the newest equals the site checkboxes in 4 languages', () => {
    for (const v of LEGAL_TEXT_VERSIONS) expect(CONSENT_TEXTS[v], v).toBeDefined();
    const newest = LEGAL_TEXT_VERSIONS.at(-1)!;
    for (const locale of CONSENT_MAIL_LOCALES) {
      const msgs = JSON.parse(fs.readFileSync(path.join(messagesDir, `${locale}.json`), 'utf8')) as { pass: { buy: { consentAge: string; consentImmediate: string } } };
      expect(CONSENT_TEXTS[newest]![locale]).toEqual({ age18: msgs.pass.buy.consentAge, immediateSupply: msgs.pass.buy.consentImmediate });
    }
  });
});

describe('SPEC-27: the letter of a Streamer Pass order', () => {
  const NAME = { uk: ['Пас для стрімера', 'Новорічн'], en: ['Streamer Pass', 'New Year Pass'], es: ['Pase de streamer', 'Pase de Año Nuevo'], fr: ['Pass Streamer', 'Pass Nouvel An'] } as const;
  it.each(CONSENT_MAIL_LOCALES)('%s names the Streamer Pass, not the plain one', (locale) => {
    const m = passPurchaseConsentMail({ ...base, locale, priceCents: 1900, tier: 'streamer' });
    expect(m.text).toContain(NAME[locale][0]);
    expect(m.html).toContain(NAME[locale][0]);
    expect(m.subject).not.toContain(NAME[locale][1]);
  });
});
