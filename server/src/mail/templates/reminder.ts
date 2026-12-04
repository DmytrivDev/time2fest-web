/**
 * Stream-start reminder letter (SPEC-19 W50, FR-NOTIF-08, AC-59, AC-62): uk/en/es/fr, a list of the countries whose
 * midnight is near with links to their pages, an unsubscribe link and the one-click headers. Minimal personal data: no
 * name, no nick, no account id; the unsubscribe token is opaque.
 */
import { createHash } from 'node:crypto';
import type { MailMessage } from '../ports';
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

const WORDS: Record<ConsentMailLocale, { subject: string; lead: string; stream: string; why: string; off: string; manage: string }> = {
  uk: {
    subject: 'Time2Fest: трансляція Нового року скоро почнеться',
    lead: 'За кілька хвилин північ настане тут:',
    stream: 'Трансляція вже готується: відкрийте сторінку країни.',
    why: 'Ви отримали цей лист, бо ввімкнули нагадування на пошту у своєму кабінеті Time2Fest.',
    off: 'Відписатися від нагадувань',
    manage: 'Налаштування',
  },
  en: {
    subject: 'Time2Fest: the New Year stream starts soon',
    lead: 'Midnight arrives in a few minutes in:',
    stream: 'The stream is getting ready: open the country page.',
    why: 'You get this letter because you turned on email reminders in your Time2Fest account.',
    off: 'Unsubscribe from reminders',
    manage: 'Settings',
  },
  es: {
    subject: 'Time2Fest: la transmisión de Año Nuevo empieza pronto',
    lead: 'En unos minutos llega la medianoche en:',
    stream: 'La transmisión se está preparando: abre la página del país.',
    why: 'Recibes este correo porque activaste los recordatorios por email en tu cuenta de Time2Fest.',
    off: 'Cancelar los recordatorios',
    manage: 'Ajustes',
  },
  fr: {
    subject: 'Time2Fest : la diffusion du Nouvel An commence bientôt',
    lead: 'Dans quelques minutes, minuit arrive à :',
    stream: 'La diffusion se prépare : ouvrez la page du pays.',
    why: 'Vous recevez ce message car vous avez activé les rappels par e-mail dans votre compte Time2Fest.',
    off: 'Se désabonner des rappels',
    manage: 'Réglages',
  },
};

/** Same id on every try for one (account, season, midnight): Message-ID and the idempotency key; the hash hides the id. */
export function reminderMailId(subject: string, season: string, midnight: number): string {
  const h = createHash('sha256').update(`reminder:${subject}:${season}:${midnight}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function reminderMail(input: ReminderMailInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const settings = sitePage(input.siteUrl, locale, '/account/');
  const text = [
    w.lead,
    ...input.events.map((e) => `- ${e.name}: ${e.url}`),
    '',
    w.stream,
    '',
    w.why,
    `${w.off}: ${input.unsubscribeUrl}`,
    `${w.manage}: ${settings}`,
  ].join('\n');
  const html =
    `<!doctype html><html lang="${locale}"><body style="font-family:Arial,sans-serif">` +
    `<p>${esc(w.lead)}</p><ul>` +
    input.events.map((e) => `<li><a href="${esc(e.url)}">${esc(e.name)}</a></li>`).join('') +
    `</ul><p>${esc(w.stream)}</p>` +
    `<p style="color:#666;font-size:12px">${esc(w.why)}<br>` +
    `<a href="${esc(input.unsubscribeUrl)}">${esc(w.off)}</a> · <a href="${esc(settings)}">${esc(w.manage)}</a></p></body></html>`;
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
