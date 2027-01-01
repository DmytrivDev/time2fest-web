import { DEFAULT_LOCALE, LOCALES, type Locale } from '@/i18n/locales';
import { IS_PRELAUNCH_BUILD } from './env';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { isRouteEnabled } from './pages.mjs';

/** Сторінки мовного дерева (шлях без мови, зі скісними рисками). */
export const PAGES = {
  home: '/',
  countries: '/countries/',
  pass: '/pass/',
  pricing: '/pricing/',
  privacy: '/privacy/',
  cookies: '/cookies/',
  terms: '/terms/',
  refunds: '/refunds/',
  rules: '/rules/',
  credits: '/credits/',
  // «Як працює кімната» (передстарт 2.6): макет кімнати перегляду; 31 грудня — сама кімната.
  room: '/room/',
  // Пакет 3: рейтинг святкувань, сторінка «Про режим» вечірки, «Допомога».
  rating: '/rating/',
  tvInfo: '/tv-info/',
  help: '/help/',
  about: '/about/',
  // Закриті сторінки (`PRIVATE_ROUTES`): вхід, кабінет, «Мій графік».
  login: '/login/',
  signup: '/signup/',
  account: '/account/',
  schedule: '/schedule/',
  passport: '/passport/',
  tv: '/tv/',
  // Пас у подарунок (SPEC-26): сторінка друга, закрита.
  gift: '/gift/',
  // Запрошення стрімера (SPEC-27): закрита.
  streamer: '/streamer/',
  // Заявка стримера (2026-12-26): закрита, посилань на неї немає.
  apply: '/apply/',
  // «Мої подарунки» власника паса після свята (2027-01-01): закрита.
  myGifts: '/my-gifts/',
  // Опитування за посиланням з листа (2027-01-01): закрита, посилань на неї немає.
  survey: '/survey/',
} as const;
export type PageKey = keyof typeof PAGES;

export function countryPath(urlSlug: string): string {
  return `/country/${urlSlug}/`;
}

/**
 * Адреса сторінки мовою `locale` для `next/link` і роутера: сторінка мовою збірки - шлях без мови, `basePath` (`/uk`) додає сам
 * Next. Повна адреса документа (перемикач мов, `canonical`) - з третім аргументом `true`. На домені головна мова живе без префікса (`/countries/`), решта — з ним
 * (`/uk/countries/`). У демо й тестовій збірці префікс має кожна мова: адреси без нього зайняті сторінками ефіру.
 */
export function localeHref(
  locale: Locale,
  path: string,
  prelaunch?: boolean,
): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  if (prelaunch === undefined && IS_PRELAUNCH_BUILD && locale === SITE_LOCALE) return p;
  return (prelaunch ?? IS_PRELAUNCH_BUILD) && locale === DEFAULT_LOCALE ? p : `/${locale}${p}`;
}

/** Зворотне до `localeHref`: мова й шлях без мови з адреси сторінки. */
export function splitLocalePath(
  pathname: string,
  prelaunch: boolean = IS_PRELAUNCH_BUILD,
): { locale: Locale; path: string } {
  const m = /^\/([a-z]{2})(\/.*)?$/.exec(pathname);
  const found = m && (LOCALES as readonly string[]).includes(m[1]!) ? (m[1] as Locale) : null;
  if (found) return { locale: found, path: m![2] ?? '/' };
  // Без префікса - шлях роутера (мова збірки) або англійська сторінка в корені домену, що те саме для її збірки.
  return { locale: prelaunch ? (IS_PRELAUNCH_BUILD ? SITE_LOCALE : DEFAULT_LOCALE) : 'uk', path: pathname || '/' };
}

/** Сторінка увімкнена в передстартовому сайті (список дозволених — `lib/prelaunch/pages.mjs`). */
export function isPageEnabled(key: PageKey): boolean {
  return isRouteEnabled(PAGES[key]);
}
