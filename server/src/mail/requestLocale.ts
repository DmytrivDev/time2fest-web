/**
 * The site language of the person who made a request, for letters that are not tied to an order (sign-in code, change-email
 * code). No request body carries it, so it is read from the page that made the call: the `Referer` path (`/uk/…`, `/es/…`,
 * `/fr/…`; the English site has no prefix), else `Accept-Language`, else `en`.
 */
import type { MailLocale } from './templates/layout';

const LOCALES: readonly MailLocale[] = ['uk', 'en', 'es', 'fr'];
const isLocale = (s: string): s is MailLocale => (LOCALES as readonly string[]).includes(s);

export function mailLocaleOfRequest(req: Request): MailLocale {
  const ref = req.headers.get('referer');
  if (ref) {
    try {
      const first = new URL(ref).pathname.split('/')[1] ?? '';
      if (isLocale(first) && first !== 'en') return first;
      return 'en';
    } catch {
      // not a URL: fall through to Accept-Language
    }
  }
  const accept = req.headers.get('accept-language') ?? '';
  for (const part of accept.split(',')) {
    const tag = (part.split(';')[0] ?? '').trim().toLowerCase().split('-')[0] ?? '';
    if (isLocale(tag)) return tag;
  }
  return 'en';
}
