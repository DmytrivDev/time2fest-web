/**
 * The letter of an approved Streamer Pass application (owner decision 2026-12-26): the owner's own words from the dashboard, in
 * the language of the application (uk/en/es/fr), with the personal link. From `info@time2fest.com`, replies go there too, so it
 * is sent with `MailService.sendInfo` (the root domain). Class `other`. The name and the channel are what a stranger typed: escaped.
 */
import type { StoredApplication } from '@time2fest/contracts';
import type { MailMessage } from '../ports';
import { esc, mailButton, mailFrame, mailH1, mailLink, mailLocaleOf, mailMuted, mailP, type MailLocale } from './layout';

export const INFO_MAILBOX = 'info@time2fest.com';
const FROM = `Time2Fest <${INFO_MAILBOX}>`;
const DOMAIN = 'time2fest.com';
const SIGNED = 'Andrii, Time2Fest';

interface Words {
  subject: string;
  h1: string;
  hello: string;
  /** `{channel}` - the channel name. */
  thanks: string;
  linkLabel: string;
  button: string;
  next: string;
  wish: string;
  reason: string;
}

const WORDS: Readonly<Record<MailLocale, Words>> = {
  en: {
    subject: 'Your Time2Fest Streamer Pass',
    h1: 'The Streamer Pass is yours',
    hello: 'Hi {name},',
    thanks: 'Thank you for applying with {channel}. We checked your channel, and the Streamer Pass is yours - free.',
    linkLabel: 'Your personal link:',
    button: 'Get the pass',
    next: 'Sign in with your email or Google, and the pass goes to your account.',
    wish: 'Happy New Year,',
    reason: 'You get this email because you applied for a Streamer Pass on time2fest.com. The link is personal and works once. Questions? Just reply.',
  },
  uk: {
    subject: 'Твій пас для стрімера Time2Fest',
    h1: 'Пас для стрімера - твій',
    hello: 'Привіт, {name}!',
    thanks: 'Дякую за заявку з каналом {channel}. Ми перевірили канал, і пас для стрімера твій - безплатно.',
    linkLabel: 'Твоє особисте посилання:',
    button: 'Отримати пас',
    next: 'Увійди через пошту або Google - і пас буде на твоєму акаунті.',
    wish: 'З Новим роком,',
    reason: 'Цей лист прийшов, бо з цією поштою подано заявку на пас для стрімера на time2fest.com. Посилання особисте й спрацьовує один раз. Є питання - просто відповідай на лист.',
  },
  es: {
    subject: 'Tu pase de streamer de Time2Fest',
    h1: 'El pase de streamer es tuyo',
    hello: 'Hola, {name}:',
    thanks: 'Gracias por tu solicitud con el canal {channel}. Hemos revisado tu canal y el pase de streamer es tuyo, gratis.',
    linkLabel: 'Tu enlace personal:',
    button: 'Recibir el pase',
    next: 'Entra con tu correo o con Google y el pase quedará en tu cuenta.',
    wish: 'Feliz Año Nuevo,',
    reason: 'Recibes este correo porque solicitaste un pase de streamer en time2fest.com. El enlace es personal y funciona una sola vez. ¿Dudas? Responde a este correo.',
  },
  fr: {
    subject: 'Ton Pass Streamer Time2Fest',
    h1: 'Le Pass Streamer est à toi',
    hello: 'Bonjour {name},',
    thanks: 'Merci pour ta demande avec la chaîne {channel}. Nous avons vérifié ta chaîne : le Pass Streamer est à toi, gratuitement.',
    linkLabel: 'Ton lien personnel :',
    button: 'Recevoir le Pass',
    next: 'Connecte-toi avec ton e-mail ou Google, et le Pass sera sur ton compte.',
    wish: 'Bonne année,',
    reason: 'Tu reçois cet e-mail parce que tu as demandé un Pass Streamer sur time2fest.com. Le lien est personnel et ne fonctionne qu’une fois. Une question ? Réponds simplement à cet e-mail.',
  },
};

export interface StreamerApprovedInput {
  readonly app: Pick<StoredApplication, 'id' | 'name' | 'channelName' | 'email' | 'locale'>;
  /** The personal link `…/streamer/<code>`. */
  readonly link: string;
  readonly siteUrl?: string;
}

export function streamerApprovedMail({ app, link, siteUrl }: StreamerApprovedInput): MailMessage {
  const locale = mailLocaleOf(app.locale);
  const w = WORDS[locale];
  const id = `streamer-approved-${app.id}`;
  // A function replacement: `$&` in a name is just text.
  const hello = w.hello.replace('{name}', () => app.name);
  const [before = '', after = ''] = w.thanks.split('{channel}');
  const text = [hello, '', `${before}${app.channelName}${after}`, '', `${w.linkLabel} ${link}`, w.next, '', w.wish, SIGNED].join('\n');
  const html = mailFrame({
    locale,
    title: w.subject,
    preheader: w.next,
    ...(siteUrl !== undefined ? { siteUrl } : {}),
    bodyHtml:
      mailH1(w.h1) +
      mailP(esc(hello)) +
      mailP(`${esc(before)}<b>${esc(app.channelName)}</b>${esc(after)}`) +
      `<div style="padding:4px 0 14px">${mailButton(link, w.button)}</div>` +
      mailP(esc(w.next)) +
      mailMuted(`${esc(w.linkLabel)}<br>${mailLink(link, link)}`) +
      mailP(`${esc(w.wish)}<br>${esc(SIGNED)}`),
    footerHtml: esc(w.reason),
  });
  return {
    id,
    to: app.email,
    subject: w.subject,
    text,
    html,
    class: 'other',
    headers: { From: FROM, 'Reply-To': INFO_MAILBOX, 'Auto-Submitted': 'auto-generated', 'X-Entity-Ref-ID': id, 'Message-ID': `<${id}@${DOMAIN}>` },
  };
}
