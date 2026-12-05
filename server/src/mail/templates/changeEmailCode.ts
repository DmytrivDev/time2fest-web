/** Change-email code letter (SPEC-11 W31, AC-43): to the new address, uk/en/es/fr (default en), informal; frame C. */
import type { MailMessage } from '../ports';
import { esc, mailCodeBox, mailFrame, mailH1, mailLocaleOf, mailMuted, mailP, type MailLocale } from './layout';

export interface ChangeEmailCodeInput {
  readonly code: string;
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** Site language of the request (default en). */
  readonly locale?: string | null | undefined;
}

const DOMAIN = 'mail.time2fest.com';

const WORDS: Record<MailLocale, { subject: (c: string) => string; h1: string; lead: string; how: string; ttl: string; ignore: string }> = {
  uk: { subject: (c) => `Код зміни пошти в Time2Fest: ${c}`, h1: 'Підтвердь нову пошту', lead: 'Код підтвердження нової пошти в Time2Fest:', how: 'Введи його в кабінеті, щоб змінити пошту акаунта на цю адресу.', ttl: 'Код дійсний 10 хвилин.', ignore: 'Якщо це не ти — проігноруй цей лист, пошта акаунта не зміниться.' },
  en: { subject: (c) => `Time2Fest email change code: ${c}`, h1: 'Confirm your new email', lead: 'Your confirmation code for the new Time2Fest email:', how: 'Enter it in your account to change the account email to this address.', ttl: 'The code is valid for 10 minutes.', ignore: 'If this was not you, ignore this letter: the account email will not change.' },
  es: { subject: (c) => `Código para cambiar el correo en Time2Fest: ${c}`, h1: 'Confirma tu nuevo correo', lead: 'Tu código de confirmación del nuevo correo en Time2Fest:', how: 'Introdúcelo en tu cuenta para cambiar el correo de la cuenta a esta dirección.', ttl: 'El código es válido durante 10 minutos.', ignore: 'Si no has sido tú, ignora este correo: el correo de la cuenta no cambiará.' },
  fr: { subject: (c) => `Code de changement d’e-mail Time2Fest : ${c}`, h1: 'Confirme ta nouvelle adresse', lead: 'Ton code de confirmation de la nouvelle adresse e-mail sur Time2Fest :', how: 'Saisis-le dans ton compte pour remplacer l’e-mail du compte par cette adresse.', ttl: 'Le code est valable 10 minutes.', ignore: 'Si ce n’est pas toi, ignore ce message : l’e-mail du compte ne changera pas.' },
};

export function changeEmailCodeMail(input: ChangeEmailCodeInput): MailMessage {
  const { code, id } = input;
  const locale = mailLocaleOf(input.locale);
  const w = WORDS[locale];
  const text = [`${w.lead} ${code}`, '', w.how, w.ttl, w.ignore].join('\n');
  const html = mailFrame({
    locale,
    noLinks: true,
    title: w.subject(code),
    preheader: w.ttl,
    bodyHtml: mailH1(w.h1) + mailP(esc(w.lead)) + mailCodeBox(code) + mailP(esc(`${w.how} ${w.ttl}`)) + mailMuted(esc(w.ignore)),
  });
  return {
    id,
    to: input.to,
    subject: w.subject(code),
    text,
    html,
    class: 'code',
    headers: {
      From: input.from,
      'Auto-Submitted': 'auto-generated',
      'Resend-Idempotency-Key': id,
      'X-Entity-Ref-ID': id,
      'Message-ID': `<${id}@${DOMAIN}>`,
    },
  };
}
