/**
 * Stream-start reminder letter (SPEC-19 W50, FR-NOTIF-08, AC-59, AC-62): uk/en/es/fr, a list of the countries whose
 * midnight is near with links to their pages, an unsubscribe link and the one-click headers. Minimal personal data: no
 * name, no nick, no account id; the unsubscribe token is opaque.
 */
import { createHmac } from 'node:crypto';
import type { MailMessage } from '../ports';
import { esc, footerLink, MAIL_COLORS, MAIL_FONT, mailButton, mailFrame, mailKicker } from './layout';
import { consentMailLocale, sitePage, type ConsentMailLocale } from './passPurchaseConsent';

export interface ReminderEvent {
  readonly name: string;
  /** Absolute link to the event on its country page. */
  readonly url: string;
  /** ISO 3166-1 alpha-2 code (any case): the flag is `<site>/mail/flags/<iso>.png`. */
  readonly iso: string;
  /** City of the event in the letter's language (the catalog has only Ukrainian names, so only uk letters get it): `Токіо · 00:00` under the name. */
  readonly city?: string | undefined;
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
  /** The midnight the letter is about (ms epoch); shown on the plate as `HH:MM UTC` (the account has no time zone). */
  readonly midnightMs?: number;
}

const DOMAIN = 'mail.time2fest.com';

interface Words {
  subject: string;
  pre: string;
  kicker: string;
  h1: string;
  lead: string;
  at: string;
  inMin: string;
  /** Табличка: «Північ через» · «15 хв» · час UTC дрібно (поясу акаунта сервер не знає). */
  plateTop: string;
  plateBig: string;
  open: string;
  why: string;
  off: string;
  manage: string;
}

const WORDS: Record<ConsentMailLocale, Words> = {
  uk: {
    subject: 'Time2Fest: Новий рік через 15 хвилин',
    pre: 'Через 15 хвилин північ. Дивись святкування наживо.',
    kicker: 'Нагадування',
    h1: 'Новий рік уже на порозі',
    lead: 'Через 15 хвилин північ у країнах із твого списку. Заходь на Time2Fest — дивись святкування наживо, пиши в чат і зустрічай Новий рік разом із ними.',
    at: 'Північ о',
    plateTop: 'Північ через',
    plateBig: '15 хв',
    inMin: 'за 15 хвилин',
    open: 'Відкрити кімнату країни',
    why: 'Цей лист прийшов, бо в кабінеті Time2Fest увімкнено нагадування на пошту.',
    off: 'Відписатися від нагадувань',
    manage: 'Налаштування листів',
  },
  en: {
    subject: 'Time2Fest: the New Year in 15 minutes',
    pre: 'Midnight in 15 minutes. Watch the celebration live.',
    kicker: 'Reminder',
    h1: 'The New Year is almost here',
    lead: 'In 15 minutes it is midnight in the countries on your list. Come to Time2Fest: watch the celebration live, chat with people around the world and see the New Year in together.',
    at: 'Midnight at',
    plateTop: 'Midnight in',
    plateBig: '15 min',
    inMin: 'in 15 minutes',
    open: 'Open the country room',
    why: 'You get this letter because you turned on email reminders in your Time2Fest account.',
    off: 'Unsubscribe from reminders',
    manage: 'Email settings',
  },
  es: {
    subject: 'Time2Fest: el Año Nuevo en 15 minutos',
    pre: 'Medianoche en 15 minutos. Mira la celebración en directo.',
    kicker: 'Recordatorio',
    h1: 'El Año Nuevo está a punto de llegar',
    lead: 'En 15 minutos es medianoche en los países de tu lista. Entra en Time2Fest: mira la celebración en directo, charla con gente de todo el mundo y recibe el Año Nuevo con ellos.',
    at: 'Medianoche a las',
    plateTop: 'Medianoche en',
    plateBig: '15 min',
    inMin: 'en 15 minutos',
    open: 'Abrir la sala del país',
    why: 'Recibes este correo porque activaste los recordatorios por email en tu cuenta de Time2Fest.',
    off: 'Cancelar los recordatorios',
    manage: 'Ajustes del correo',
  },
  fr: {
    subject: 'Time2Fest : le Nouvel An dans 15 minutes',
    pre: 'Minuit dans 15 minutes. Regarde la fête en direct.',
    kicker: 'Rappel',
    h1: 'Le Nouvel An arrive',
    lead: 'Dans 15 minutes, il est minuit dans les pays de ta liste. Viens sur Time2Fest : regarde la fête en direct, discute avec des gens du monde entier et accueille le Nouvel An avec eux.',
    at: 'Minuit à',
    plateTop: 'Minuit dans',
    plateBig: '15 min',
    inMin: 'dans 15 minutes',
    open: 'Ouvrir la salle du pays',
    why: 'Tu reçois ce message car tu as activé les rappels par e-mail dans ton compte Time2Fest.',
    off: 'Se désabonner des rappels',
    manage: 'Réglages des e-mails',
  },
};

/** `21:00` of a ms instant in UTC. */
const hhmmUtc = (ms: number): string => new Date(ms).toISOString().slice(11, 16);

/** Absolute flag URL on the site: PNG 96×96 (`public/mail/flags/<iso>.png`, made from `public/flags/round/<iso>.svg`) — Gmail and Outlook do not render SVG. */
export const flagUrl = (siteUrl: string, iso: string): string => `${siteUrl.replace(/\/+$/, '')}/mail/flags/${encodeURIComponent(iso.toLowerCase())}.png`;

/** Same id on every try for one (account, season, midnight): Message-ID and the idempotency key; a keyed hash (HMAC with the key derived from the auth secret): the id cannot be guessed or matched to a subject. */
export function reminderMailId(key: Buffer, subject: string, season: string, midnight: number): string {
  const h = createHmac('sha256', key).update(`t2f:reminder-mail:v1:${subject}:${season}:${midnight}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function reminderMail(input: ReminderMailInput): MailMessage {
  const locale = consentMailLocale(input.locale);
  const w = WORDS[locale];
  const settings = sitePage(input.siteUrl, locale, '/account/');
  const time = input.midnightMs === undefined ? undefined : `${hhmmUtc(input.midnightMs)} UTC`;
  const text = [
    w.lead,
    ...(time ? [`${w.at} ${time} (${w.inMin})`] : []),
    '',
    ...input.events.map((e) => `- ${e.name}${e.city ? ` (${e.city} · 00:00)` : ''}: ${e.url}`),
    '',
    w.why,
    `${w.off}: ${input.unsubscribeUrl}`,
    `${w.manage}: ${settings}`,
  ].join('\n');
  const plate = time
    ? `<table role="presentation" class="box" width="100%" cellpadding="0" cellspacing="0" style="background:${MAIL_COLORS.plate};border:1px solid ${MAIL_COLORS.plateLine};border-radius:12px;margin:0 0 22px"><tr><td align="center" style="padding:18px 12px">` +
      `<div class="m" style="font:15px/20px ${MAIL_FONT};color:${MAIL_COLORS.muted}">${esc(w.plateTop)}</div>` +
      `<div class="big big-l" style="font:bold 60px/64px ${MAIL_FONT};color:${MAIL_COLORS.red};letter-spacing:1px">${esc(w.plateBig)}</div>` +
      `<div class="m" style="font:15px/20px ${MAIL_FONT};color:${MAIL_COLORS.muted}">${esc(time)}</div></td></tr></table>`
    : '';
  const cards = input.events
    .map(
      (e) =>
        `<table role="presentation" class="box" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${MAIL_COLORS.line};border-radius:12px;margin:0 0 12px"><tr><td style="padding:16px 18px">` +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
        `<td width="48" valign="middle" style="width:48px"><img src="${esc(flagUrl(input.siteUrl, e.iso))}" width="48" height="48" alt="${esc(e.name)}" style="display:block;width:48px;height:48px;border:0;outline:none;border-radius:50%;font:bold 11px/14px ${MAIL_FONT};color:${MAIL_COLORS.muted}"></td>` +
        `<td valign="middle" style="padding-left:14px"><div class="t" style="font:bold 19px/24px ${MAIL_FONT};color:${MAIL_COLORS.text}">${esc(e.name)}</div>` +
        (e.city ? `<div class="m" style="font:14px/20px ${MAIL_FONT};color:${MAIL_COLORS.muted}">${esc(e.city)} · 00:00</div>` : '') +
        `</td></tr></table>` +
        '<div style="height:14px;line-height:14px;font-size:0">&nbsp;</div>' +
        `${mailButton(e.url, w.open)}</td></tr></table>`,
    )
    .join('');
  const html = mailFrame({
    locale,
    title: w.subject,
    preheader: w.pre,
    siteUrl: input.siteUrl,
    bodyHtml:
      mailKicker(w.kicker) +
      `<div class="h1 t" style="font:bold 28px/34px ${MAIL_FONT};color:${MAIL_COLORS.text};padding:8px 0 12px">${esc(w.h1)}</div>` +
      `<p class="t" style="margin:0 0 22px;color:${MAIL_COLORS.text}">${esc(w.lead)}</p>` +
      plate +
      cards,
    footerHtml: `${esc(w.why)}<br><span style="display:block;padding-top:6px">${footerLink(input.siteUrl + '/', 'time2fest.com')} &nbsp;·&nbsp; ${footerLink(settings, w.manage)} &nbsp;·&nbsp; ${footerLink(input.unsubscribeUrl, w.off)}</span>`,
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
