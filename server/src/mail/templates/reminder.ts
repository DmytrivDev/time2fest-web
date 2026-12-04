/**
 * Stream-start reminder letter (SPEC-19 W50, FR-NOTIF-08, AC-59, AC-62): uk/en/es/fr, a list of the countries whose
 * midnight is near with links to their pages, an unsubscribe link and the one-click headers. Minimal personal data: no
 * name, no nick, no account id; the unsubscribe token is opaque.
 */
import { createHmac } from 'node:crypto';
import type { MailMessage } from '../ports';
import { esc, mailButton, mailFrame } from './layout';
import { consentMailLocale, sitePage, type ConsentMailLocale } from './passPurchaseConsent';

export interface ReminderEvent {
  readonly name: string;
  /** Absolute link to the event on its country page. */
  readonly url: string;
}

export interface ReminderMailInput {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly locale?: string | null | undefined;
  readonly events: readonly ReminderEvent[];
  /** `https://<site>/api/unsubscribe/reminders?t=<token>`. */
  readonly unsubscribeUrl: string;
  readonly siteUrl: string;
}

const DOMAIN = 'mail.time2fest.com';

const WORDS: Record<ConsentMailLocale, { subject: string; lead: string; open: string; why: string; off: string; manage: string }> = {
  uk: {
    subject: 'Time2Fest: трансляція Нового року скоро почнеться',
    lead: 'За кілька хвилин північ настане тут:',
    open: 'Відкрити',
    why: 'Ви отримали цей лист, бо ввімкнули нагадування на пошту у своєму кабінеті Time2Fest.',
    off: 'Відписатися від нагадувань',
    manage: 'Налаштування',
  },
  en: {
    subject: 'Time2Fest: the New Year stream starts soon',
    lead: 'Midnight arrives in a few minutes in:',
    open: 'Open',
    why: 'You get this letter because you turned on email reminders in your Time2Fest account.',
    off: 'Unsubscribe from reminders',
    manage: 'Settings',
  },
  es: {
    subject: 'Time2Fest: la transmisión de Año Nuevo empieza pronto',
    lead: 'En unos minutos llega la medianoche en:',
    open: 'Abrir',
    why: 'Recibes este correo porque activaste los recordatorios por email en tu cuenta de Time2Fest.',
    off: 'Cancelar los recordatorios',
    manage: 'Ajustes',
  },
  fr: {
    subject: 'Time2Fest : la diffusion du Nouvel An commence bientôt',
    lead: 'Dans quelques minutes, minuit arrive à :',
    open: 'Ouvrir',
    why: 'Vous recevez ce message car vous avez activé les rappels par e-mail dans votre compte Time2Fest.',
    off: 'Se désabonner des rappels',
    manage: 'Réglages',
  },
};

/** Same id on every try for one (account, season, midnight): Message-ID and the idempotency key; a keyed hash (HMAC with the key derived from the auth secret): the id cannot be guessed or matched to a subject. */
export function reminderMailId(key: Buffer, subject: string, season: string, midnight: number): string {
  const h = createHmac('sha256', key).update(`t2f:reminder-mail:v1:${subject}:${season}:${midnight}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function reminderMail(input: ReminderMailInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const settings = sitePage(input.siteUrl, locale, '/account/');
  const text = [
    w.lead,
    ...input.events.map((e) => `- ${e.name}: ${e.url}`),
    '',
    w.why,
    `${w.off}: ${input.unsubscribeUrl}`,
    `${w.manage}: ${settings}`,
  ].join('\n');
  const rows = input.events
    .map(
      (e) =>
        `<tr><td style="padding:8px 0;font-size:17px;font-weight:bold">${esc(e.name)}</td>` +
        `<td align="right" style="padding:8px 0">${mailButton(e.url, w.open)}</td></tr>`,
    )
    .join('');
  const html = mailFrame({
    locale,
    bodyHtml: `<p style="margin:0 0 12px">${esc(w.lead)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`,
    footerHtml:
      `${esc(w.why)}<br><a href="${esc(input.unsubscribeUrl)}" style="color:#6b6b73">${esc(w.off)}</a> · ` +
      `<a href="${esc(settings)}" style="color:#6b6b73">${esc(w.manage)}</a>`,
  });
  return {
    id: input.id,
    to: input.to,
    subject: w.subject,
    text,
    html,
    class: 'reminder',
    headers: {
      From: input.from,
      'Auto-Submitted': 'auto-generated',
      'List-Unsubscribe': `<${input.unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      'Resend-Idempotency-Key': input.id,
      'X-Entity-Ref-ID': input.id,
      'Message-ID': `<${input.id}@${DOMAIN}>`,
    },
  };
}
