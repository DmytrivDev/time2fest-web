/**
 * `basePath` повного сайту (SPEC-25): англійська збірка — у корені, `uk`/`es`/`fr` — під `/<мова>` (`next.config.ts`). `next/link` і
 * роутер Next додають його самі; цей модуль — для того, що Next не бачить: звичайні `<a href>`, `window.location.assign/replace`,
 * посилання «поділитися» (абсолютні адреси). Не чіпає `/api/*` і файли `public/` (вони в корені збірки), зовнішні адреси й `#якір`.
 * Демо й передстартова збірка `basePath` не мають.
 */
import { IS_DEMO_BUILD } from '@/lib/env';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import type { Locale } from '@/i18n/locales';

/** Префікс адрес збірки: `''` або `/<мова>`. */
export function basePathFor(locale: Locale, demo: boolean, prelaunch: boolean): string {
  return demo || prelaunch || locale === 'en' ? '' : `/${locale}`;
}

export const SITE_BASE_PATH = basePathFor(SITE_LOCALE, IS_DEMO_BUILD, IS_PRELAUNCH_BUILD);

/** Кореневі шляхи, що не належать мовному дереву. */
const ROOT_PREFIXES = ['/api/', '/_next/', '/brand/', '/emoji/', '/flags/', '/mail/', '/sounds/', '/yt/', '/media/'];

/** Шлях сторінки цієї збірки (`/rating/` → `/uk/rating/`). Адреси не зі `/`, `//…`, `/api/…`, файли `public/` — як є. */
export function withBasePath(path: string, base: string = SITE_BASE_PATH): string {
  if (!base || !path.startsWith('/') || path.startsWith('//')) return path;
  if (ROOT_PREFIXES.some((p) => path.startsWith(p))) return path;
  if (path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`) || path.startsWith(`${base}#`)) return path;
  return `${base}${path}`;
}
