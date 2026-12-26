/**
 * The letter of an approved Streamer Pass application (owner decision 2026-12-26): the owner's own words from the dashboard, in
 * the language of the application (uk/en/es/fr), with the personal link. From `info@time2fest.com`, replies go there too, so it
 * is sent with `MailService.sendInfo` (the root domain). Plain like a letter a person writes, without the frame of our other
 * letters, a button or «free»: the designed one landed in Gmail's Promotions (2026-12-26). Class `other`. The name and the channel are what a stranger typed: escaped.
 */
import type { StoredApplication } from '@time2fest/contracts';
import type { MailMessage } from '../ports';
import { esc, mailLocaleOf, type MailLocale } from './layout';

export const INFO_MAILBOX = 'info@time2fest.com';
const FROM = `Time2Fest <${INFO_MAILBOX}>`;
const DOMAIN = 'time2fest.com';
const SIGNED = 'Andrii, Time2Fest';

interface Words {
  subject: string;
  hello: string;
  /** `{channel}` - the channel name. */
  thanks: string;
  linkLabel: string;
  next: string;
  questions: string;
  wish: string;
}

const WORDS: Readonly<Record<MailLocale, Words>> = {
  en: {
    subject: 'Your application to Time2Fest',
    hello: 'Hi {name},',
    thanks: 'Thank you for applying with {channel}. I checked your channel, and the Streamer Pass is yours.',
    linkLabel: 'Here is your personal link, it works once:',
    next: 'Sign in with your email or Google there, and the pass goes to your account.',
    questions: 'If you have questions, just reply to this email.',
    wish: 'Happy New Year,',
  },
  uk: {
    subject: 'Твоя заявка на Time2Fest',
    hello: 'Привіт, {name}!',
    thanks: 'Дякую за заявку з каналом {channel}. Канал я перевірив, пас для стрімера твій.',
    linkLabel: 'Ось твоє особисте посилання, воно спрацьовує один раз:',
    next: 'Увійди там через пошту або Google - і пас буде на твоєму акаунті.',
    questions: 'Якщо є питання, просто відповідай на цей лист.',
    wish: 'З Новим роком,',
  },
  es: {
    subject: 'Tu solicitud en Time2Fest',
    hello: 'Hola, {name}:',
    thanks: 'Gracias por tu solicitud con el canal {channel}. He revisado tu canal y el pase de streamer es tuyo.',
    linkLabel: 'Este es tu enlace personal, funciona una sola vez:',
    next: 'Entra allí con tu correo o con Google y el pase quedará en tu cuenta.',
    questions: 'Si tienes dudas, responde a este correo.',
    wish: 'Feliz Año Nuevo,',
  },
  fr: {
    subject: 'Ta demande sur Time2Fest',
    hello: 'Bonjour {name},',
    thanks: 'Merci pour ta demande avec la chaîne {channel}. J’ai vérifié ta chaîne : le Pass Streamer est à toi.',
    linkLabel: 'Voici ton lien personnel, il ne fonctionne qu’une fois :',
    next: 'Connecte-toi là-bas avec ton e-mail ou Google, et le Pass sera sur ton compte.',
    questions: 'Si tu as une question, réponds simplement à cet e-mail.',
    wish: 'Bonne année,',
  },
};

export interface StreamerApprovedInput {
  readonly app: Pick<StoredApplication, 'id' | 'name' | 'channelName' | 'email' | 'locale'>;
  /** The personal link `…/streamer/<code>`. */
  readonly link: string;
}

export function streamerApprovedMail({ app, link }: StreamerApprovedInput): MailMessage {
  const locale = mailLocaleOf(app.locale);
  const w = WORDS[locale];
  const id = `streamer-approved-${app.id}`;
  // A function replacement: `$&` in a name is just text.
  const paragraphs = [w.hello.replace('{name}', () => app.name), w.thanks.replace('{channel}', () => app.channelName), `${w.linkLabel}\n${link}`, w.next, w.questions, `${w.wish}\n${SIGNED}`];
  const text = paragraphs.join('\n\n');
  const rows = paragraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>').replace(esc(link), () => `<a href="${esc(link)}">${esc(link)}</a>`)}</p>`);
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${esc(w.subject)}</title></head><body>${rows.join('')}</body></html>`;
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
