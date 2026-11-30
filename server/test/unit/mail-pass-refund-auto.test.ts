/**
 * SPEC-17 W21 (AC-48, [П-7]): the `passRefundAuto` mail — Ukrainian, class `other`, reason line per refund reason,
 * `support@time2fest.com`, deterministic id from the order id, only this order's data (snapshot).
 */
import { describe, expect, it } from 'vitest';
import { REFUND_REASONS } from '../../src/domain/payments/order';
import { passRefundAutoMail, passRefundAutoMailId } from '../../src/mail/templates/passRefundAuto';
import { passPurchaseConsentMailId } from '../../src/mail/templates/passPurchaseConsent';

const ORDER = '5d6e7f80-91a2-4b3c-8d4e-5f60718293a4';
const input = { orderId: ORDER, from: 'Time2Fest <code@mail.time2fest.com>', to: 'buyer@example.test', priceCents: 700, currency: 'USD', reason: 'mismatch' as const };

describe('passRefundAuto mail (AC-48)', () => {
  it('snapshot: this order only, the reason, support', () => {
    const m = passRefundAutoMail(input);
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
    const lines = REFUND_REASONS.map((reason) => passRefundAutoMail({ ...input, reason }).text.split('\n')[1]);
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
