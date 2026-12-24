import { IS_DEMO_BUILD } from '@/lib/env';
import { localeHref } from '@/lib/prelaunch/href';

/**
 * Адреси документів на сайті свята. Демо: українська — без префікса (`/privacy/`), інші мови — `/en/privacy/` тощо (маршрути
 * `app/{en,es,fr}/[doc]`). Повний сайт (SPEC-25): кожна мова — окрема збірка з `basePath`, тож посилання всередині сторінки —
 * шлях без мови (`next/link` додає `basePath` сам), а посилання «іншими мовами» — адреса іншої збірки (`otherLangHref`).
 * Посилання з текстів time2fest.com (`content/prelaunch/legal`) на сторінки, яких сайт свята не має, ведуть на найближчу:
 * `/payments/` → `/refunds/`; у демо ще «Ціни» (`/pricing/`) → сторінка паса (`/pass/`). Повний сайт «Ціни» має
 * (`app/pricing/page.site.tsx`, SPEC-22b) — посилання лишається, як на time2fest.com.
 */
export const LEGAL_LOCALES = ['uk', 'en', 'es', 'fr'] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];

export const SITE_LEGAL_IDS = ['terms', 'privacy', 'refunds', 'rules', 'cookies', 'credits', 'help'] as const;
export type SiteLegalId = (typeof SITE_LEGAL_IDS)[number];

const RENAMED: Record<string, string> = { '/payments/': '/refunds/' };
const RENAMED_DEMO: Record<string, string> = { ...RENAMED, '/pricing/': '/pass/' };

function splitHref(href: string, demo: boolean): { mapped: string; hash: string | undefined; doc: boolean } {
  const [path = '', hash] = href.split('#');
  const mapped = (demo ? RENAMED_DEMO : RENAMED)[path] ?? path;
  return { mapped, hash, doc: SITE_LEGAL_IDS.some((id) => mapped === `/${id}/`) };
}

const withHash = (out: string, hash: string | undefined) => (hash === undefined ? out : `${out}#${hash}`);

/** Посилання в тексті документа мовою сторінки. Повний сайт — шлях без мови (мова — з `basePath` збірки). */
export function legalHref(href: string, locale: LegalLocale, demo: boolean = IS_DEMO_BUILD): string {
  if (!href.startsWith('/')) return href;
  const { mapped, hash, doc } = splitHref(href, demo);
  const out = demo && doc && locale !== 'uk' ? `/${locale}${mapped}` : mapped;
  return withHash(out, hash);
}

/**
 * Той самий документ мовою `locale` («Цей документ іншими мовами», AC-6). Повний сайт: адреса іншої збірки
 * (`/privacy/`, `/uk/privacy/`…), звичайне посилання, а не `next/link` (той додав би `basePath` поточної мови). Демо — як було.
 */
export function otherLangHref(href: string, locale: LegalLocale, demo: boolean = IS_DEMO_BUILD): string {
  if (demo) return legalHref(href, locale, true);
  const { mapped, hash } = splitHref(href, false);
  return withHash(localeHref(locale, mapped, true), hash);
}
