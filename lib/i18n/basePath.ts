/**
 * `basePath` повного сайту (SPEC-25): англійська збірка — у корені, `uk`/`es`/`fr` — під `/<мова>` (`next.config.ts`). `next/link` і
 * роутер Next додають його самі; цей модуль — для того, що Next не бачить: звичайні `<a href>`, `window.location.assign/replace`,
 * посилання «поділитися» (абсолютні адреси). Не чіпає `/api/*` і файли `public/` (вони в корені збірки), зовнішні адреси й `#якір`.
 * Однаково для обох статусів сайту; демо `basePath` не має.
 */
import { IS_DEMO_BUILD } from '@/lib/env';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import type { Locale } from '@/i18n/locales';

/** Префікс адрес збірки: `''` або `/<мова>`. */
export function basePathFor(locale: Locale, demo: boolean): string {
  return demo || locale === 'en' ? '' : `/${locale}`;
}

export const SITE_BASE_PATH = basePathFor(SITE_LOCALE, IS_DEMO_BUILD);

/** Кореневі шляхи, що не належать мовному дереву. */
const ROOT_PREFIXES = ['/api/', '/_next/', '/brand/', '/emoji/', '/flags/', '/mail/', '/sounds/', '/yt/', '/media/'];

/** Файл `public/` поруч зі сторінкою (`/gift/card-bg.webp`): адреси сторінок закінчуються на `/` і розширення не мають. */
const PUBLIC_FILE = /^[^?#]*\.[a-z0-9]{2,5}(?:[?#]|$)/i;

/** Шлях сторінки цієї збірки (`/rating/` → `/uk/rating/`). Адреси не зі `/`, `//…`, `/api/…`, файли `public/` — як є. */
export function withBasePath(path: string, base: string = SITE_BASE_PATH): string {
  if (!base || !path.startsWith('/') || path.startsWith('//')) return path;
  if (ROOT_PREFIXES.some((p) => path.startsWith(p)) || PUBLIC_FILE.test(path)) return path;
  if (path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`) || path.startsWith(`${base}#`)) return path;
  return `${base}${path}`;
}

/** Повний сайт (кожна мова — окрема збірка з `basePath`); демо й передстартова збірка — ні. */
export const FULL_SITE_BUILD = !IS_DEMO_BUILD && !IS_PRELAUNCH_BUILD;

const LOCALE_PREFIX = /^\/(?:uk|es|fr)(?=[/?#]|$)/;

/**
 * Шлях документа (з `basePath`, як у `window.location`) → шлях для роутера Next і `next/link` цієї збірки (без префікса;
 * Next додасть свій). Шлях іншої мови стає тією самою сторінкою мовою цієї збірки (`/uk/rating/` у `es` → `/rating/`).
 * Демо — як є: там `/es/…`, `/uk/…` — звичайні сторінки збірки.
 */
export function routePath(path: string, full: boolean = !IS_DEMO_BUILD): string {
  if (!full || !path.startsWith('/') || path.startsWith('//')) return path;
  const rest = path.replace(LOCALE_PREFIX, '');
  const out = rest === path ? path : rest.startsWith('/') ? rest : `/${rest}`;
  // `/uk//evil.com/` після зняття префікса стало б адресою іншого сайту (`//evil.com/`); зворотна риска — так само.
  return out.startsWith('//') || out.includes('\\') ? '/' : out;
}
