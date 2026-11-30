/**
 * Лист-підтвердження згод після покупки паса (SPEC-17 W54; AC-63, В16, [П-7a]): мовою сайту із замовлення (uk/en/es/fr,
 * запасна en), клас `other`, id детермінований з id замовлення (повтори не дублюють лист). Лише дані цього замовлення:
 * товар, ціна, id, дата оплати, ДОСЛІВНІ тексти обох галочок тієї редакції (`textVersion`), яку прийняв покупець, і
 * моменти згоди, посилання на Умови й Повернення, `support@time2fest.com`.
 *
 * `CONSENT_TEXTS` — рядки галочок за редакцією й мовою (ті самі, що `pass.buy.consentAge` / `consentImmediate` у
 * `messages/*.json`; тест `mail-pass-purchase-consent` звіряє найновішу редакцію з ними). Нова редакція → новий рядок
 * тут, старі лишаються, щоб лист повторював саме те, що покупець відмітив.
 */
import { createHash } from 'node:crypto';
import type { MailMessage } from '../ports';

export const CONSENT_MAIL_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type ConsentMailLocale = (typeof CONSENT_MAIL_LOCALES)[number];

export interface ConsentTexts {
  readonly age18: string;
  readonly immediateSupply: string;
}

const TEXTS_2026_12_03: Readonly<Record<ConsentMailLocale, ConsentTexts>> = {
  uk: {
    age18: 'Мені 18 або більше років.',
    immediateSupply:
      'Я прошу почати надання паса негайно й визнаю, що з початком надання втрачаю право відмовитися від договору протягом 14 днів (для споживачів у ЄС/ЄЕЗ і Великій Британії).',
  },
  en: {
    age18: 'I am 18 or older.',
    immediateSupply:
      'I ask for the Pass to be delivered immediately and I acknowledge that once delivery starts I lose my 14-day right to withdraw from the contract (EU/EEA and UK consumers).',
  },
  es: {
    age18: 'Tengo 18 años o más.',
    immediateSupply:
      'Solicito que el Pase se entregue de inmediato y reconozco que, una vez iniciada la entrega, pierdo el derecho a desistir del contrato en 14 días (consumidores de la UE/EEE y del Reino Unido).',
  },
  fr: {
    age18: 'J’ai 18 ans ou plus.',
    immediateSupply:
      'Je demande que le Pass soit livré immédiatement et je reconnais que, dès le début de la livraison, je perds mon droit de rétractation de 14 jours (consommateurs de l’UE/EEE et du Royaume-Uni).',
  },
};

/**
 * Рядки галочок за редакцією. `2026-11-26` — редакція до появи галочок на сайті (P13): покупок під нею не було, тож вона
 * показує ті самі рядки, що й `2026-12-03`.
 */
export const CONSENT_TEXTS: Readonly<Record<string, Readonly<Record<ConsentMailLocale, ConsentTexts>>>> = {
  '2026-11-26': TEXTS_2026_12_03,
  '2026-12-03': TEXTS_2026_12_03,
};

/** Мова листа: мова замовлення, якщо вона з чотирьох, інакше `en`. */
export function consentMailLocale(locale: string | null | undefined): ConsentMailLocale {
  return (CONSENT_MAIL_LOCALES as readonly string[]).includes(locale ?? '') ? (locale as ConsentMailLocale) : 'en';
}

/** `sha256(kind + ':' + orderId)` у формі uuid: той самий id на кожній спробі (Message-ID, Resend-Idempotency-Key). */
export function orderMailId(kind: string, orderId: string): string {
  const h = createHash('sha256').update(`${kind}:${orderId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export const passPurchaseConsentMailId = (orderId: string): string => orderMailId('passPurchaseConsent', orderId);

export interface PassPurchaseConsentInput {
  readonly orderId: string;
  readonly from: string;
  readonly to: string;
  readonly locale: string | null | undefined;
  readonly priceCents: number;
  readonly currency: string;
  /** Момент оплати, мс епохи. */
  readonly paidAt: number;
  readonly textVersion: string;
  readonly consentAge18At: number;
  readonly consentSupplyAt: number;
  /** Корінь сайту без скісної риски в кінці (типово `https://time2fest.com`). */
  readonly siteUrl?: string;
}

const DOMAIN = 'mail.time2fest.com';
const SUPPORT = 'support@time2fest.com';
const SITE = 'https://time2fest.com';

interface Words {
  subject: string;
  intro: string;
  product: string;
  productName: string;
  price: string;
  order: string;
  date: string;
  accepted: string;
  acceptedAt: string;
  edition: string;
  terms: string;
  refunds: string;
  support: string;
  receipt: string;
}

const WORDS: Readonly<Record<ConsentMailLocale, Words>> = {
  uk: {
    subject: 'Time2Fest: ваш Новорічний пас і прийняті умови',
    intro: 'Дякуємо за покупку! Пас уже діє. Нижче — копія згод, які ви прийняли на нашому сайті перед оплатою.',
    product: 'Товар',
    productName: 'Новорічний пас',
    price: 'Ціна',
    order: 'Замовлення',
    date: 'Дата оплати',
    accepted: 'Ви відмітили',
    acceptedAt: 'Згоду дано',
    edition: 'Редакція умов',
    terms: 'Умови',
    refunds: 'Оплата й повернення',
    support: 'Питання — пишіть на',
    receipt: 'Квитанцію про оплату надсилає Creem, продавець паса.',
  },
  en: {
    subject: 'Time2Fest: your New Year Pass and the terms you accepted',
    intro: 'Thank you for your purchase! Your Pass is active. Below is a copy of the consents you gave on our site before paying.',
    product: 'Product',
    productName: 'New Year Pass',
    price: 'Price',
    order: 'Order',
    date: 'Payment date',
    accepted: 'You ticked',
    acceptedAt: 'Consent given',
    edition: 'Terms edition',
    terms: 'Terms',
    refunds: 'Payments and refunds',
    support: 'Questions? Write to',
    receipt: 'Your payment receipt comes from Creem, the seller of the Pass.',
  },
  es: {
    subject: 'Time2Fest: tu Pase de Año Nuevo y las condiciones que aceptaste',
    intro: '¡Gracias por tu compra! Tu Pase ya está activo. Abajo tienes una copia de los consentimientos que diste en nuestro sitio antes de pagar.',
    product: 'Producto',
    productName: 'Pase de Año Nuevo',
    price: 'Precio',
    order: 'Pedido',
    date: 'Fecha de pago',
    accepted: 'Marcaste',
    acceptedAt: 'Consentimiento dado',
    edition: 'Edición de las condiciones',
    terms: 'Condiciones',
    refunds: 'Pagos y reembolsos',
    support: '¿Preguntas? Escribe a',
    receipt: 'El recibo del pago lo envía Creem, el vendedor del Pase.',
  },
  fr: {
    subject: 'Time2Fest : votre Pass Nouvel An et les conditions acceptées',
    intro: 'Merci pour votre achat ! Votre Pass est actif. Voici une copie des consentements que vous avez donnés sur notre site avant de payer.',
    product: 'Produit',
    productName: 'Pass Nouvel An',
    price: 'Prix',
    order: 'Commande',
    date: 'Date du paiement',
    accepted: 'Vous avez coché',
    acceptedAt: 'Consentement donné',
    edition: 'Édition des conditions',
    terms: 'Conditions',
    refunds: 'Paiements et remboursements',
    support: 'Des questions ? Écrivez à',
    receipt: 'Le reçu de paiement vous est envoyé par Creem, le vendeur du Pass.',
  },
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** `2026-12-31 22:00 UTC` — однаково для всіх мов, без залежності від локалі процесу. */
export function utcStamp(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** `7.00 USD`. */
export function moneyOf(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

/** Адреса сторінки сайту мовою листа: англійська без префікса (головна мова домену), решта — `/<мова>/…`. */
export function sitePage(siteUrl: string, locale: ConsentMailLocale, path: string): string {
  return `${siteUrl}${locale === 'en' ? '' : `/${locale}`}${path}`;
}

export function passPurchaseConsentMail(input: PassPurchaseConsentInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const texts = (CONSENT_TEXTS[input.textVersion] ?? CONSENT_TEXTS['2026-12-03']!)[locale];
  const site = input.siteUrl ?? SITE;
  const terms = sitePage(site, locale, '/terms/');
  const refunds = sitePage(site, locale, '/refunds/');
  const id = passPurchaseConsentMailId(input.orderId);
  const rows: [string, string][] = [
    [w.product, w.productName],
    [w.price, moneyOf(input.priceCents, input.currency)],
    [w.order, input.orderId],
    [w.date, utcStamp(input.paidAt)],
  ];
  const text = [
    w.intro,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    `${w.accepted}:`,
    `[x] ${texts.age18}`,
    `[x] ${texts.immediateSupply}`,
    `${w.acceptedAt}: ${utcStamp(Math.min(input.consentAge18At, input.consentSupplyAt))}`,
    `${w.edition}: ${input.textVersion}`,
    '',
    `${w.terms}: ${terms}`,
    `${w.refunds}: ${refunds}`,
    w.receipt,
    `${w.support} ${SUPPORT}`,
  ].join('\n');
  const html =
    `<!doctype html><html lang="${locale}"><body style="font-family:Arial,sans-serif">` +
    `<p>${esc(w.intro)}</p>` +
    `<table cellpadding="4">${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table>` +
    `<p>${esc(w.accepted)}:</p>` +
    `<ul><li>&#9745; ${esc(texts.age18)}</li><li>&#9745; ${esc(texts.immediateSupply)}</li></ul>` +
    `<p>${esc(w.acceptedAt)}: ${esc(utcStamp(Math.min(input.consentAge18At, input.consentSupplyAt)))}<br>${esc(w.edition)}: ${esc(input.textVersion)}</p>` +
    `<p><a href="${esc(terms)}">${esc(w.terms)}</a> · <a href="${esc(refunds)}">${esc(w.refunds)}</a></p>` +
    `<p>${esc(w.receipt)}</p>` +
    `<p>${esc(w.support)} <a href="mailto:${SUPPORT}">${SUPPORT}</a></p></body></html>`;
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
