/**
 * Auto-refund letter for a pass payment (SPEC-17 W21; AC-48, [П-6], [П-7]): the order's locale (uk/en/es/fr, default en),
 * informal, class `other`, id derived from the order id (repeated auto-refunds do not duplicate the letter). Only this
 * order's data: id, amount, reason, `support@time2fest.com`. Frame C.
 */
import type { RefundReason } from '../../domain/payments/order';
import type { MailMessage } from '../ports';
import { esc, mailFrame, mailH1, mailKv, mailLink, mailLocaleOf, mailP, type MailLocale } from './layout';
import { moneyOf, orderMailId } from './passPurchaseConsent';

export const passRefundAutoMailId = (orderId: string): string => orderMailId('passRefundAuto', orderId);

export interface PassRefundAutoInput {
  readonly orderId: string;
  readonly from: string;
  readonly to: string;
  readonly priceCents: number;
  readonly currency: string;
  readonly reason: RefundReason | null;
  /** The order's site language (default en). */
  readonly locale?: string | null | undefined;
  /** SPEC-27: the letter names the Streamer Pass. */
  readonly tier?: 'streamer' | null;
}

/** The plain product name of each language and the Streamer Pass one that replaces it. */
const STREAMER_NAME: Readonly<Record<MailLocale, readonly [string, string]>> = {
  uk: ['Новорічний пас', 'Пас для стрімера'],
  en: ['New Year Pass', 'Streamer Pass'],
  es: ['Pase de Año Nuevo', 'Pase de streamer'],
  fr: ['Pass Nouvel An', 'Pass Streamer'],
};

const DOMAIN = 'mail.time2fest.com';
const SUPPORT = 'support@time2fest.com';

interface Words {
  subject: string;
  h1: string;
  lead: string;
  amount: string;
  order: string;
  reason: string;
  how: string;
  support: string;
  reasons: Readonly<Record<RefundReason, string>>;
}

const WORDS: Record<MailLocale, Words> = {
  uk: {
    subject: 'Time2Fest: повертаємо оплату за Новорічний пас',
    h1: 'Повертаємо оплату за пас',
    lead: 'Ми повертаємо тобі оплату за Новорічний пас.',
    amount: 'Сума',
    order: 'Замовлення',
    reason: 'Причина',
    how: 'Повернення проводить Creem, продавець паса. Гроші прийдуть тим самим способом оплати; строк залежить від банку.',
    support: 'Питання — пиши на',
    reasons: {
      mismatch: 'оплата не збіглася із замовленням (інший товар чи сума), тому пас не видано.',
      'pass-owned': 'на цю пошту чи акаунт уже є Новорічний пас — другий не потрібен.',
      'account-deleted': 'акаунт, з якого почали оплату, видалено, тому пас не видано.',
      merchant: 'оплату повертаємо на твій запит.',
      dispute: 'оплату оскаржено в банку.',
    },
  },
  en: {
    subject: 'Time2Fest: we are refunding your New Year Pass payment',
    h1: 'We are refunding your Pass payment',
    lead: 'We are refunding your payment for the New Year Pass.',
    amount: 'Amount',
    order: 'Order',
    reason: 'Reason',
    how: 'The refund is made by Creem, the seller of the Pass. The money returns by the same payment method; the time depends on your bank.',
    support: 'Questions? Write to',
    reasons: {
      mismatch: 'the payment did not match the order (another product or amount), so the Pass was not issued.',
      'pass-owned': 'this email or account already has a New Year Pass: a second one is not needed.',
      'account-deleted': 'the account the payment started from was deleted, so the Pass was not issued.',
      merchant: 'we are refunding the payment at your request.',
      dispute: 'the payment was disputed with the bank.',
    },
  },
  es: {
    subject: 'Time2Fest: te devolvemos el pago del Pase de Año Nuevo',
    h1: 'Te devolvemos el pago del Pase',
    lead: 'Te devolvemos el pago del Pase de Año Nuevo.',
    amount: 'Importe',
    order: 'Pedido',
    reason: 'Motivo',
    how: 'El reembolso lo realiza Creem, el vendedor del Pase. El dinero vuelve por el mismo medio de pago; el plazo depende de tu banco.',
    support: '¿Preguntas? Escribe a',
    reasons: {
      mismatch: 'el pago no coincidió con el pedido (otro producto o importe), por eso no se emitió el Pase.',
      'pass-owned': 'este correo o cuenta ya tiene un Pase de Año Nuevo: no necesitas un segundo.',
      'account-deleted': 'la cuenta desde la que empezó el pago fue eliminada, por eso no se emitió el Pase.',
      merchant: 'devolvemos el pago a petición tuya.',
      dispute: 'el pago fue impugnado en el banco.',
    },
  },
  fr: {
    subject: 'Time2Fest : nous te remboursons le Pass Nouvel An',
    h1: 'Nous te remboursons le Pass',
    lead: 'Nous te remboursons le paiement du Pass Nouvel An.',
    amount: 'Montant',
    order: 'Commande',
    reason: 'Motif',
    how: 'Le remboursement est effectué par Creem, le vendeur du Pass. L’argent revient par le même moyen de paiement ; le délai dépend de ta banque.',
    support: 'Des questions ? Écris à',
    reasons: {
      mismatch: 'le paiement ne correspondait pas à la commande (autre produit ou montant), le Pass n’a donc pas été délivré.',
      'pass-owned': 'cet e-mail ou ce compte a déjà un Pass Nouvel An : un second est inutile.',
      'account-deleted': 'le compte d’où le paiement est parti a été supprimé, le Pass n’a donc pas été délivré.',
      merchant: 'nous remboursons le paiement à ta demande.',
      dispute: 'le paiement a été contesté auprès de la banque.',
    },
  },
};

function wordsOf(locale: MailLocale, reason: RefundReason, tier: PassRefundAutoInput['tier']) {
  const w = WORDS[locale];
  const named = (text: string) => (tier === 'streamer' ? text.replaceAll(...STREAMER_NAME[locale]) : text);
  return { ...w, subject: named(w.subject), lead: named(w.lead), reasonText: named(w.reasons[reason]) };
}

export function passRefundAutoMail(input: PassRefundAutoInput): MailMessage {
  const id = passRefundAutoMailId(input.orderId);
  const locale = mailLocaleOf(input.locale);
  const w = wordsOf(locale, input.reason ?? 'merchant', input.tier);
  const amount = moneyOf(input.priceCents, input.currency);
  const reason = w.reasonText;
  const text = [`${w.lead} ${w.amount}: ${amount}, ${w.order.toLowerCase()} ${input.orderId}.`, `${w.reason}: ${reason}`, w.how, '', `${w.support} ${SUPPORT}`].join('\n');
  const html = mailFrame({
    locale,
    title: w.subject,
    preheader: `${amount} · ${input.orderId}`,
    bodyHtml:
      mailH1(w.h1) +
      mailP(esc(w.lead)) +
      mailKv([[w.amount, amount], [w.order, input.orderId], [w.reason, { html: `<span style="font-weight:normal">${esc(reason)}</span>` }]]) +
      mailP(esc(w.how)) +
      mailP(`${esc(w.support)} ${mailLink(`mailto:${SUPPORT}`, SUPPORT)}`),
  });
  return {
    id,
    to: input.to,
    subject: w.subject,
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
