/** Sign-in code letter (SPEC-10 AC-36): uk/en/es/fr (default en), informal, no links except the wordmark; frame C. */
import type { MailMessage } from '../ports';
import { esc, mailCodeBox, mailFrame, mailH1, mailLocaleOf, mailMuted, mailP, type MailLocale } from './layout';

export interface SignInCodeInput {
  readonly code: string;
  readonly id: string;
  readonly from: string;
  /** Recipient; the service may fill it in itself. */
  readonly to?: string;
  /** Site language of the request (default en). */
  readonly locale?: string | null | undefined;
}

const DOMAIN = 'mail.time2fest.com';

const WORDS: Record<MailLocale, { subject: (c: string) => string; h1: string; lead: string; ttl: string; ignore: string }> = {
  uk: { subject: (c) => `Твій код входу в Time2Fest: ${c}`, h1: 'Код входу', lead: 'Введи цей код на сайті Time2Fest, щоб увійти:', ttl: 'Код дійсний 10 хвилин.', ignore: 'Якщо це не ти — просто проігноруй цей лист.' },
  en: { subject: (c) => `Your Time2Fest sign-in code: ${c}`, h1: 'Sign-in code', lead: 'Enter this code on the Time2Fest site to sign in:', ttl: 'The code is valid for 10 minutes.', ignore: 'If this was not you, just ignore this letter.' },
  es: { subject: (c) => `Tu código de acceso a Time2Fest: ${c}`, h1: 'Código de acceso', lead: 'Introduce este código en Time2Fest para entrar:', ttl: 'El código es válido durante 10 minutos.', ignore: 'Si no has sido tú, simplemente ignora este correo.' },
  fr: { subject: (c) => `Ton code de connexion Time2Fest : ${c}`, h1: 'Code de connexion', lead: 'Saisis ce code sur Time2Fest pour te connecter :', ttl: 'Le code est valable 10 minutes.', ignore: 'Si ce n’est pas toi, ignore simplement ce message.' },
};

export function signInCodeMail(input: SignInCodeInput): MailMessage {
  const { code, id } = input;
  const locale = mailLocaleOf(input.locale);
  const w = WORDS[locale];
  const text = [`${w.lead} ${code}`, '', w.ttl, w.ignore].join('\n');
  const html = mailFrame({
    locale,
    noLinks: true,
    title: w.subject(code),
    preheader: w.ttl,
    bodyHtml: mailH1(w.h1) + mailP(esc(w.lead)) + mailCodeBox(code) + mailP(esc(w.ttl)) + mailMuted(esc(w.ignore)),
  });
  return {
    id,
    to: input.to ?? '',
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
