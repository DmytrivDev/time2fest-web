/**
 * Лист покупцю подарунка (SPEC-26 AC-12, [Г10]): замість `passPurchaseConsent` для замовлення-подарунка. Мовою замовлення
 * (uk/en/es/fr, запасна en), клас `other`, id детермінований з id замовлення. Посилання для друга (кнопка й текстом),
 * посилання на сертифікат (сторінка паса `?gift=<id>`, де PDF будує браузер), ім'я й підпис, а нижче — той самий блок
 * згод, що в листі згоди (дослівні тексти галочок редакції `textVersion`, моменти, редакція). Другові ми не пишемо.
 */
import type { MailMessage } from '../ports';
import { esc, MAIL_COLORS, MAIL_FONT, mailButton, mailFrame, mailH1, mailKv, mailLink, mailMuted, mailP, mailQuote } from './layout';
import { CONSENT_TEXTS, consentMailLocale, moneyOf, orderMailId, sitePage, utcStamp, type ConsentMailLocale } from './passPurchaseConsent';

export const passGiftMailId = (orderId: string): string => orderMailId('passGift', orderId);

export interface PassGiftInput {
  readonly orderId: string;
  readonly giftId: string;
  readonly from: string;
  readonly to: string;
  readonly locale: string | null | undefined;
  readonly priceCents: number;
  readonly currency: string;
  readonly paidAt: number;
  readonly textVersion: string;
  readonly consentAge18At: number;
  readonly consentSupplyAt: number;
  /** The friend's link (`…/gift/#<token>`). */
  readonly link: string;
  readonly recipientName: string | null;
  readonly signature: string | null;
  /** Site root without the trailing slash (the gift's own origin). */
  readonly siteUrl?: string;
}

const DOMAIN = 'mail.time2fest.com';
const SUPPORT = 'support@time2fest.com';

interface Words {
  subject: string;
  h1: string;
  intro: string;
  forLabel: string;
  linkTitle: string;
  linkNote: string;
  copy: string;
  certificate: string;
  certificateNote: string;
  from: string;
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
  refundNote: string;
  support: string;
  receipt: string;
}

const WORDS: Readonly<Record<ConsentMailLocale, Words>> = {
  uk: {
    subject: 'Time2Fest: твій подарунок - Новорічний пас для друга',
    h1: 'Подарунок готовий',
    intro: 'Дякуємо! Новорічний пас у подарунок оплачено. Перешли другові посилання нижче - він увійде через Google або кодом з пошти, і пас стане його.',
    forLabel: 'Для',
    linkTitle: 'Посилання для друга',
    linkNote: 'Посилання спрацьовує один раз. Якщо в друга вже є пас, посилання не згорить - його можна переслати іншій людині.',
    copy: 'Відкрити посилання',
    certificate: 'Завантажити сертифікат (PDF)',
    certificateNote: 'Сертифікат із посиланням і QR-кодом можна роздрукувати або надіслати файлом. Щоб завантажити його, увійди на сайт із цією поштою.',
    from: 'Підпис',
    product: 'Товар',
    productName: 'Новорічний пас у подарунок',
    price: 'Ціна',
    order: 'Замовлення',
    date: 'Дата оплати',
    accepted: 'Твої галочки',
    acceptedAt: 'Згоду дано',
    edition: 'Редакція умов',
    terms: 'Умови',
    refunds: 'Оплата й повернення',
    refundNote: 'Повернення можливе, поки друг не активував пас: після повернення посилання перестане діяти.',
    support: 'Питання - пиши на',
    receipt: 'Квитанцію про оплату надсилає Creem, продавець паса.',
  },
  en: {
    subject: 'Time2Fest: your gift - a New Year Pass for a friend',
    h1: 'Your gift is ready',
    intro: 'Thank you! The New Year Pass gift is paid. Send your friend the link below - they sign in with Google or an email code, and the Pass is theirs.',
    forLabel: 'For',
    linkTitle: 'Link for your friend',
    linkNote: 'The link works once. If your friend already has a Pass, the link stays valid - you can pass it on to someone else.',
    copy: 'Open the link',
    certificate: 'Download the certificate (PDF)',
    certificateNote: 'The certificate with the link and a QR code can be printed or sent as a file. To download it, sign in on the site with this email.',
    from: 'Signed',
    product: 'Product',
    productName: 'New Year Pass gift',
    price: 'Price',
    order: 'Order',
    date: 'Payment date',
    accepted: 'You ticked',
    acceptedAt: 'Consent given',
    edition: 'Terms edition',
    terms: 'Terms',
    refunds: 'Payments and refunds',
    refundNote: 'A refund is possible until your friend activates the Pass: after a refund the link stops working.',
    support: 'Questions? Write to',
    receipt: 'Your payment receipt comes from Creem, the seller of the Pass.',
  },
  es: {
    subject: 'Time2Fest: tu regalo - un Pase de Año Nuevo para un amigo',
    h1: 'Tu regalo está listo',
    intro: '¡Gracias! El Pase de Año Nuevo de regalo está pagado. Envía a tu amigo el enlace de abajo: entrará con Google o con un código por correo y el Pase será suyo.',
    forLabel: 'Para',
    linkTitle: 'Enlace para tu amigo',
    linkNote: 'El enlace funciona una sola vez. Si tu amigo ya tiene un Pase, el enlace no se pierde: puedes enviarlo a otra persona.',
    copy: 'Abrir el enlace',
    certificate: 'Descargar el certificado (PDF)',
    certificateNote: 'El certificado con el enlace y un código QR se puede imprimir o enviar como archivo. Para descargarlo, entra en el sitio con este correo.',
    from: 'Firma',
    product: 'Producto',
    productName: 'Pase de Año Nuevo de regalo',
    price: 'Precio',
    order: 'Pedido',
    date: 'Fecha de pago',
    accepted: 'Marcaste',
    acceptedAt: 'Consentimiento dado',
    edition: 'Edición de las condiciones',
    terms: 'Condiciones',
    refunds: 'Pagos y reembolsos',
    refundNote: 'Puedes pedir el reembolso mientras tu amigo no active el Pase: después del reembolso el enlace deja de funcionar.',
    support: '¿Preguntas? Escribe a',
    receipt: 'El recibo del pago lo envía Creem, el vendedor del Pase.',
  },
  fr: {
    subject: 'Time2Fest : ton cadeau - un Pass Nouvel An pour un ami',
    h1: 'Ton cadeau est prêt',
    intro: 'Merci ! Le Pass Nouvel An en cadeau est payé. Envoie le lien ci-dessous à ton ami : il se connecte avec Google ou un code reçu par e-mail, et le Pass est à lui.',
    forLabel: 'Pour',
    linkTitle: 'Lien pour ton ami',
    linkNote: 'Le lien ne fonctionne qu’une fois. Si ton ami a déjà un Pass, le lien reste valable : tu peux l’offrir à quelqu’un d’autre.',
    copy: 'Ouvrir le lien',
    certificate: 'Télécharger le certificat (PDF)',
    certificateNote: 'Le certificat avec le lien et un QR code peut être imprimé ou envoyé en fichier. Pour le télécharger, connecte-toi au site avec cet e-mail.',
    from: 'Signé',
    product: 'Produit',
    productName: 'Pass Nouvel An en cadeau',
    price: 'Prix',
    order: 'Commande',
    date: 'Date du paiement',
    accepted: 'Tu as coché',
    acceptedAt: 'Consentement donné',
    edition: 'Édition des conditions',
    terms: 'Conditions',
    refunds: 'Paiements et remboursements',
    refundNote: 'Le remboursement est possible tant que ton ami n’a pas activé le Pass : après un remboursement, le lien ne fonctionne plus.',
    support: 'Des questions ? Écris à',
    receipt: 'Le reçu de paiement t’est envoyé par Creem, le vendeur du Pass.',
  },
};

export function passGiftMail(input: PassGiftInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const texts = (CONSENT_TEXTS[input.textVersion] ?? CONSENT_TEXTS['2026-12-03']!)[locale];
  const site = (input.siteUrl ?? 'https://time2fest.com').replace(/\/+$/, '');
  const terms = sitePage(site, locale, '/terms/');
  const refunds = sitePage(site, locale, '/refunds/');
  const certificate = `${sitePage(site, locale, '/pass/')}?gift=${encodeURIComponent(input.giftId)}`;
  const id = passGiftMailId(input.orderId);
  const stamp = utcStamp(Math.min(input.consentAge18At, input.consentSupplyAt));
  const who: [string, string][] = [
    ...(input.recipientName !== null ? ([[w.forLabel, input.recipientName]] as [string, string][]) : []),
    ...(input.signature !== null ? ([[w.from, input.signature]] as [string, string][]) : []),
  ];
  const rows: [string, string][] = [
    [w.product, w.productName],
    [w.price, moneyOf(input.priceCents, input.currency)],
    [w.order, input.orderId],
    [w.date, utcStamp(input.paidAt)],
  ];
  const text = [
    w.intro,
    '',
    `${w.linkTitle}: ${input.link}`,
    w.linkNote,
    '',
    `${w.certificate}: ${certificate}`,
    ...who.map(([k, v]) => `${k}: ${v}`),
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    `${w.accepted}:`,
    `[x] ${texts.age18}`,
    `[x] ${texts.immediateSupply}`,
    `${w.acceptedAt}: ${stamp}`,
    `${w.edition}: ${input.textVersion}`,
    '',
    w.refundNote,
    `${w.terms}: ${terms}`,
    `${w.refunds}: ${refunds}`,
    w.receipt,
    `${w.support} ${SUPPORT}`,
  ].join('\n');
  const html = mailFrame({
    locale,
    title: w.subject,
    preheader: w.intro,
    siteUrl: site,
    bodyHtml:
      mailH1(w.h1) +
      mailP(esc(w.intro)) +
      `<div class="t" style="font:bold 15px/20px ${MAIL_FONT};color:${MAIL_COLORS.text};padding:4px 0 10px">${esc(w.linkTitle)}</div>` +
      mailButton(input.link, w.copy, { full: true }) +
      `<p class="m" style="margin:10px 0 6px;font:13px/18px ${MAIL_FONT};color:${MAIL_COLORS.muted};word-break:break-all">${mailLink(input.link, input.link)}</p>` +
      mailMuted(esc(w.linkNote)) +
      (who.length > 0 ? mailKv(who) : '') +
      mailP(mailLink(certificate, w.certificate)) +
      mailMuted(esc(w.certificateNote)) +
      '<div style="height:8px;font-size:0;line-height:8px">&nbsp;</div>' +
      mailKv(rows) +
      `<div class="t" style="font:bold 15px/20px ${MAIL_FONT};color:${MAIL_COLORS.text};padding:0 0 10px">${esc(w.accepted)}</div>` +
      mailQuote(texts.age18) +
      mailQuote(texts.immediateSupply) +
      mailMuted(`${esc(w.acceptedAt)}: ${esc(stamp)} · ${esc(w.edition)}: ${esc(input.textVersion)}`) +
      mailMuted(esc(w.refundNote)) +
      mailP(`${mailLink(terms, w.terms)} &nbsp;·&nbsp; ${mailLink(refunds, w.refunds)}`) +
      mailP(`${esc(w.support)} ${mailLink(`mailto:${SUPPORT}`, SUPPORT)}`) +
      mailMuted(esc(w.receipt)),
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
