/**
 * Адреси документів на сайті свята (демо): українська — без префікса (`/privacy/`), інші мови — `/en/privacy/` тощо.
 * Посилання з текстів time2fest.com (`content/prelaunch/legal`) на сторінки, яких сайт свята не має, ведуть на найближчу:
 * «Ціни» (`/pricing/`) → сторінка паса (`/pass/`) — єдиний платний продукт.
 */
export const LEGAL_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];

export const SITE_LEGAL_IDS = ['terms', 'privacy', 'refunds', 'rules', 'cookies', 'credits', 'help'] as const;
export type SiteLegalId = (typeof SITE_LEGAL_IDS)[number];

const RENAMED: Record<string, string> = { '/pricing/': '/pass/', '/payments/': '/refunds/' };

export function legalHref(href: string, locale: LegalLocale): string {
  if (!href.startsWith('/')) return href;
  const [path = '', hash] = href.split('#');
  const mapped = RENAMED[path] ?? path;
  const doc = SITE_LEGAL_IDS.some((id) => mapped === `/${id}/`);
  const out = doc && locale !== 'uk' ? `/${locale}${mapped}` : mapped;
  return hash === undefined ? out : `${out}#${hash}`;
}
