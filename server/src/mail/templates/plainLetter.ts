/**
 * Разовий лист простим текстом (рішення власника 2027-01-01): без оформлення й картинок, як лист від людини, щоб не потрапити в
 * «Промоакції». Абзац - рядок або підпис із посиланням. HTML - ті самі абзаци без стилів: посилання натискаються в кожній пошті.
 * Відписка - відповіддю «стоп» на support@ (`campaign_mails`, кампанія `stop`).
 */
import type { MailMessage } from '../ports';
import { esc } from './layout';
import type { ConsentMailLocale } from './passPurchaseConsent';

const DOMAIN = 'mail.time2fest.com';
export const LETTER_REPLY_TO = 'support@time2fest.com';

export type Paragraph = string | { readonly label: string; readonly url: string };

export const ukPlural = (n: number, one: string, few: string, many: string): string =>
  ({ one, few, many, other: many, zero: many, two: few })[new Intl.PluralRules('uk').select(n)];

export function plainLetter(to: { id: string; from: string; to: string }, locale: ConsentMailLocale, subject: string, parts: readonly Paragraph[]): MailMessage {
  const colon = locale === 'fr' ? '\u00a0:' : ':';
  return {
    id: to.id,
    to: to.to,
    subject,
    text: parts.map((p) => (typeof p === 'string' ? p : `${p.label}${colon} ${p.url}`)).join('\n\n'),
    html: `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8"></head><body>${parts
      .map((p) => `<p>${typeof p === 'string' ? esc(p).replaceAll('\n', '<br>') : `${esc(p.label)}${colon} <a href="${esc(p.url)}">${esc(p.url)}</a>`}</p>`)
      .join('')}</body></html>`,
    class: 'other',
    headers: {
      From: to.from,
      'Reply-To': LETTER_REPLY_TO,
      'List-Unsubscribe': `<mailto:${LETTER_REPLY_TO}?subject=stop>`,
      'Resend-Idempotency-Key': to.id,
      'X-Entity-Ref-ID': to.id,
      'Message-ID': `<${to.id}@${DOMAIN}>`,
    },
  };
}
