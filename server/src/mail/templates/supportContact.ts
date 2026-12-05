/**
 * The support contact form letter (`POST /api/support/contact`): to `support@time2fest.com`, from the site's sender,
 * `Reply-To` = the sender's address, so a reply in the mailbox goes straight to the person. Class `other`; the id is
 * random per request. Everything in the body is escaped; CR/LF and other control characters are stripped from every
 * value that goes into a header (no header injection, even if the schema were looser).
 */
import { randomUUID } from 'node:crypto';
import type { SupportLocale, SupportTopic } from '@time2fest/contracts';
import type { MailMessage } from '../ports';
import { esc, MAIL_COLORS, MAIL_FONT, mailButton, mailFrame, mailH1, mailKv, mailLink } from './layout';

export const SUPPORT_MAILBOX = 'support@time2fest.com';
const DOMAIN = 'mail.time2fest.com';

export const SUPPORT_TOPIC_NAMES: Readonly<Record<SupportTopic, string>> = {
  pass: 'New Year Pass and payment',
  refund: 'Refund',
  account: 'Sign-in and account',
  streams: 'Streams and chat',
  tech: 'Technical problem',
  other: 'Other',
};

export interface SupportContactInput {
  readonly from: string;
  readonly email: string;
  readonly topic: SupportTopic;
  readonly locale: SupportLocale;
  readonly message: string;
  /** Tests fix it; default a random UUID. */
  readonly id?: string;
}

/** A header value: no CR/LF or other control characters, trimmed. */
// eslint-disable-next-line no-control-regex
export const headerSafe = (s: string): string => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

export function supportContactMail(input: SupportContactInput): MailMessage {
  const id = input.id ?? randomUUID();
  const topic = SUPPORT_TOPIC_NAMES[input.topic] ?? 'Other';
  const email = headerSafe(input.email);
  const locale = headerSafe(input.locale);
  const subject = headerSafe(`Time2Fest support · ${topic} · ${locale}`);
  const text = [`Topic: ${topic}`, `Locale: ${locale}`, `From: ${email}`, '', input.message, '', '— Sent from the Help page contact form. Reply to answer the sender.'].join('\n');
  const html = mailFrame({
    locale: 'uk',
    title: subject,
    preheader: 'Нове звернення з форми «Допомога».',
    bodyHtml:
      mailH1('Звернення з «Допомоги»') +
      mailKv([['Тема', topic], ['Мова сайту', locale], ['Від', { html: mailLink(`mailto:${email}`, email) }]]) +
      `<div class="t" style="font:bold 15px/20px ${MAIL_FONT};color:${MAIL_COLORS.text};padding:0 0 10px">Повідомлення</div>` +
      `<div class="t" style="white-space:pre-wrap;border-left:3px solid ${MAIL_COLORS.red};background:${MAIL_COLORS.page};border-radius:0 8px 8px 0;padding:12px 14px;font:15px/22px ${MAIL_FONT};color:${MAIL_COLORS.text};margin:0 0 18px">${esc(input.message)}</div>` +
      mailButton(`mailto:${email}`, 'Відповісти'),
    footerHtml: 'Надіслано з форми на сторінці «Допомога». Відповідь на цей лист піде відправникові (Reply-To).',
  });
  return {
    id,
    to: SUPPORT_MAILBOX,
    subject,
    text,
    html,
    class: 'other',
    headers: {
      From: headerSafe(input.from),
      'Reply-To': email,
      'Auto-Submitted': 'auto-generated',
      'Resend-Idempotency-Key': id,
      'X-Entity-Ref-ID': id,
      'Message-ID': `<${id}@${DOMAIN}>`,
    },
  };
}
