/**
 * Лист про автоповернення оплати паса (SPEC-17 W21; AC-48, [П-6], [П-7]): українською, клас `other`, id
 * детермінований з id замовлення (повтори автоповернення не дублюють лист). Лише дані цього замовлення: id, сума,
 * причина, `support@time2fest.com`.
 */
import type { RefundReason } from '../../domain/payments/order';
import type { MailMessage } from '../ports';
import { moneyOf, orderMailId } from './passPurchaseConsent';

export const passRefundAutoMailId = (orderId: string): string => orderMailId('passRefundAuto', orderId);

export interface PassRefundAutoInput {
  readonly orderId: string;
  readonly from: string;
  readonly to: string;
  readonly priceCents: number;
  readonly currency: string;
  readonly reason: RefundReason | null;
}

const DOMAIN = 'mail.time2fest.com';
const SUPPORT = 'support@time2fest.com';

const REASONS: Readonly<Record<RefundReason, string>> = {
  mismatch: 'оплата не збіглася із замовленням (інший товар чи сума), тому пас не видано.',
  'pass-owned': 'на цю пошту чи акаунт уже є Новорічний пас — другий не потрібен.',
  'account-deleted': 'акаунт, з якого почали оплату, видалено, тому пас не видано.',
  merchant: 'оплату повертаємо на ваш запит.',
  dispute: 'оплату оскаржено в банку.',
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function passRefundAutoMail(input: PassRefundAutoInput): MailMessage {
  const id = passRefundAutoMailId(input.orderId);
  const amount = moneyOf(input.priceCents, input.currency);
  const reason = REASONS[input.reason ?? 'merchant'];
  const lines = [
    `Ми повертаємо оплату за Новорічний пас: ${amount}, замовлення ${input.orderId}.`,
    `Причина: ${reason}`,
    'Повернення проводить Creem, продавець паса. Гроші прийдуть тим самим способом оплати; строк залежить від банку.',
  ];
  const text = [...lines, '', `Питання — пишіть на ${SUPPORT}`].join('\n');
  const html =
    '<!doctype html><html lang="uk"><body style="font-family:Arial,sans-serif">' +
    lines.map((l) => `<p>${esc(l)}</p>`).join('') +
    `<p>Питання — пишіть на <a href="mailto:${SUPPORT}">${SUPPORT}</a></p></body></html>`;
  return {
    id,
    to: input.to,
    subject: 'Time2Fest: повертаємо оплату за Новорічний пас',
    text,
    html,
    class: 'other',
    headers: {
      From: input.from,
      'Auto-Submitted': 'auto-generated',
      'Resend-Idempotency-Key': id,
      'X-Entity-Ref-ID': id,
      'Message-ID': `<${id}@${DOMAIN}>`,
    },
  };
}
