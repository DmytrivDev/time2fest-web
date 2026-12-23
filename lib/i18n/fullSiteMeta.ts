/**
 * SEO-теги сторінок повного сайту (SPEC-25 AC-13…AC-16, [А4]): canonical на власну адресу мовою збірки (абсолютну,
 * без рядка запиту), hreflang uk/en/es/fr + `x-default` = en лише на відкритих сторінках (закриті — `PRIVATE_ROUTES`),
 * `noindex`, OG-мова сторінки. З SPEC-22b M2 сторінки з відповідником на передстарті беруть теги передстарту
 * (`lib/i18n/fullSiteSeo.tsx`, у збірці `prod` — з індексацією); тут лишаються закриті запасні сторінки (`/before/`, основа
 * країни з кількома поясами) і метадані демо. Адреси — тими самими помічниками, що й на передстартовому
 * сайті (`absoluteUrl`, `localeHref`), тож теги однакові для тієї самої адреси.
 * Демо — без змін: сторінка отримує рівно ті метадані, що й до SPEC-25.
 */
import type { Metadata } from 'next';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@/i18n/locales';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { PRIVATE_ROUTES } from '@/lib/prelaunch/pages.mjs';
import { absoluteUrl } from '@/lib/prelaunch/seo';

/** OG-мова (як у `lib/prelaunch/seo.ts`). */
export const OG_LOCALE: Record<Locale, string> = { en: 'en_US', uk: 'uk_UA', es: 'es_ES', fr: 'fr_FR' };

/** Адреси сторінки всіма чотирма мовами + `x-default` (англійська). */
export function fullSiteAlternates(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of LOCALES) out[l] = absoluteUrl(l, path);
  out['x-default'] = absoluteUrl(DEFAULT_LOCALE, path);
  return out;
}

export function isPrivatePath(path: string): boolean {
  return (PRIVATE_ROUTES as readonly string[]).includes(path);
}

/**
 * Метадані сторінки `path` (шлях без мови, зі скісною рискою в кінці): `base` — те, що сторінка мала досі (title, опис,
 * robots); у повному сайті до них додаються canonical, hreflang, `noindex` і OG-мова.
 */
export function fullSiteMetadata(
  path: string,
  base: Metadata = {},
  opts: { locale?: Locale; full?: boolean; alternates?: boolean } = {},
): Metadata {
  const full = opts.full ?? FULL_SITE_BUILD;
  if (!full) return base;
  const locale = opts.locale ?? SITE_LOCALE;
  // `alternates: false` — сторінка відкрита, але без hreflang (країна «лише факти» на передстарті: лише canonical).
  const open = !isPrivatePath(path) && opts.alternates !== false;
  return {
    ...base,
    alternates: { canonical: absoluteUrl(locale, path), ...(open ? { languages: fullSiteAlternates(path) } : {}) },
    robots: { index: false, follow: false },
    openGraph: { locale: OG_LOCALE[locale] },
  };
}
