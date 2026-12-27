// Список дозволених сторінок передстартового сайту (план, розділи 3–5). Саме дозволених, а не заборонених:
// у `out-prelaunch` потрапляє лише те, що тут названо. Спільне для збирання (`build.mjs`) і перевірки (`check.mjs`).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENABLED_ROUTES, PRIVATE_ROUTES } from '../../lib/prelaunch/pages.mjs';
import { countryPageModels } from './zone-pages.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const LOCALES = ['en', 'uk', 'es', 'fr'];
export const DEFAULT_LOCALE = 'en';
/** Готовність мов — те саме, що `LOCALE_STATUS` у `i18n/locales.ts` (тест `tests/unit/prelaunch/locales.test.ts` звіряє). */
export const LOCALE_STATUS = { en: 'draft', uk: 'ready', es: 'draft', fr: 'draft' };

/** Сторінки без мови — список дозволених сторінок (`lib/prelaunch/pages.mjs`, спільний із навігацією сайту). */
export const STATIC_ROUTES = ENABLED_ROUTES;
/** Закриті сторінки (вхід, кабінет, графік): у збірці є, пошуковикам — ні (`noindex`, поза `sitemap`). */
export { PRIVATE_ROUTES };

/** Теки з `public/`, потрібні передстартовому сайту (звуки ефіру й копія завантажувача YouTube — ні); `mail` — прапори PNG
 *  для листів сервера (`https://time2fest.com/mail/flags/<iso>.png`, пакет 6.3). */
// Іконка сайту (favicon.ico, icon.svg, apple-touch-icon.png) — у `public/`, спільна з демо (знак-салют 2027, власник 2026-12-10).
// `gift` - тло PDF-сертифіката й картки друга (SPEC-26); без неї PDF тихо виходив без салюту (власник 2026-12-19).
export const PUBLIC_ENTRIES = ['_next', 'brand', 'flags', 'emoji', 'mail', 'gift', 'share', '_headers', 'favicon.ico', 'icon.svg', 'apple-touch-icon.png'];
/** Необов’язкові теки: є — копіюємо (фото й відео задачі C у `public/media/`). */
export const OPTIONAL_PUBLIC_ENTRIES = ['media'];

export function countrySlugs() {
  const file = JSON.parse(
    fs.readFileSync(path.join(root, 'data/prelaunch/countries.json'), 'utf8'),
  );
  return Object.values(file.countries).map((c) => c.urlSlug);
}

/** Мови збірки для домену: без `pending`, або явний перелік (`T2F_PRELAUNCH_LOCALES=en,uk,es,fr`). */
export function prelaunchLocales(only = process.env.T2F_PRELAUNCH_LOCALES) {
  if (only) {
    const picked = only.split(',').map((x) => x.trim());
    const found = LOCALES.filter((l) => picked.includes(l));
    if (found.length) return found;
  }
  return LOCALES.filter((l) => LOCALE_STATUS[l] !== 'pending');
}

/**
 * Сторінки країн однієї мови (шляхи без мови): країна з одним поясом — `/country/<urlSlug>/`; з кількома — сторінка кожного
 * поясу/регіону `/country/<urlSlug>/<слаг>/`, основи немає (її віддає `_redirects`, SPEC-24 AC-6).
 */
export function countryRoutes() {
  const models = countryPageModels();
  const known = new Set(models.map((m) => m.urlSlug));
  return [
    ...models.flatMap((m) => m.pages.map((p) => p.path)),
    ...countrySlugs().filter((s) => !known.has(s)).map((s) => `/country/${s}/`),
  ];
}

/** Усі дозволені сторінки однієї мови (шляхи без мови). */
export function allowedRoutes() {
  return [...STATIC_ROUTES, ...PRIVATE_ROUTES, ...countryRoutes()];
}

/** Де сторінка мови лежить у `out-prelaunch`: головна мова — в корені, решта — під `/<мова>/`. */
export function publicPath(locale, route) {
  return locale === DEFAULT_LOCALE ? route : `/${locale}${route}`;
}
