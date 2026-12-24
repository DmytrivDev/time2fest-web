/**
 * Ціль перемикача мови повного сайту (SPEC-25 AC-10, AC-12, EC-7, EC-16): та сама сторінка іншою мовою з тим самим рядком
 * запиту й якорем — `localeHref(мова, шлях, true)` (англійська — без префікса, решта — `/<мова>/…`). Результат — завжди
 * шлях того самого походження: одна `/` на початку, без схеми й хоста, без керівних символів; що не вдалося розібрати —
 * головна тією мовою. Рядок запиту лише переноситься (сайт за ним нікуди не переходить).
 */
import type { Locale } from '@/i18n/locales';
import { localeHref } from '@/lib/prelaunch/href';
import { zoneBaseMain } from '@/lib/pages/zoneBaseMain';

const ORIGIN = 'https://time2fest.com';
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const FILE = /\/[^/]*\.[a-z0-9]+$/i;

/** Шлях сторінки без схеми, хоста й зайвих `/`, `\` на початку; зі скісною рискою в кінці (як адреси сайту). */
export function normalizePath(raw: string): string {
  let p = (raw ?? '').replace(CONTROL, '').split(/[?#]/, 1)[0] ?? '';
  if (SCHEME.test(p)) {
    try {
      const url = new URL(p);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '/';
      p = url.pathname;
    } catch {
      return '/';
    }
  }
  p = p.replace(/^[/\\]+/, '/');
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.includes('\\')) return '/';
  if (!p.endsWith('/') && !FILE.test(p)) p = `${p}/`;
  return p;
}

function part(raw: string, mark: '?' | '#'): string {
  const v = (raw ?? '').replace(CONTROL, '');
  return v.startsWith(mark) && v.length > 1 ? v : '';
}

/** Рядок запиту й якір для дописування до готової адреси. */
export const switchSuffix = (search: string, hash: string): string => part(search, '?') + part(hash, '#');

/** Адреса тієї самої сторінки мовою `target` (`pathname` — без `basePath`, як дає `usePathname()`). */
export function switchTarget(target: Locale, pathname: string, search = '', hash = ''): string {
  // Запасна основа країни з поясами — на основну сторінку поясу (AC-18).
  const path = zoneBaseMain(normalizePath(pathname));
  const href = localeHref(target, path, true) + switchSuffix(search, hash);
  try {
    const url = new URL(href, ORIGIN);
    if (url.origin === ORIGIN && href.startsWith('/') && !href.startsWith('//')) return href;
  } catch {
    // нижче — головна
  }
  return localeHref(target, '/', true);
}
