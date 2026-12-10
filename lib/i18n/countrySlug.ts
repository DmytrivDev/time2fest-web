/**
 * Адреса сторінки країни повного сайту (SPEC-25, AC-3/AC-4/AC-5, EC-1, EC-11): `/country/<urlSlug>/` — англійський slug,
 * однаковий для всіх мов, той самий, що в передстартовому дереві (`data/prelaunch/countries.json`). Країна без urlSlug —
 * каталожний slug (EC-1). Демо (`IS_DEMO_BUILD`) лишає каталожні slug: список адрес демо не змінюється (AC-49).
 * Чистий модуль без `getData()`: каталог (`countries.json`) і так у збірці через `lib/data/load.ts`; тут беремо лише `iso` і `slug`.
 */
import countriesJson from '@/data/countries.json';
import extrasJson from '@/data/prelaunch/countries.json';
import { IS_DEMO_BUILD } from '@/lib/env';

const EXTRAS = (extrasJson as { countries: Record<string, { urlSlug?: string }> }).countries;
const CATALOG = (countriesJson as { countries: { iso: string; slug: string }[] }).countries;

/** Каталожний slug → urlSlug (лише ті, у яких він є); і навпаки. */
const URL_BY_CATALOG = new Map<string, string>();
const CATALOG_BY_URL = new Map<string, string>();
for (const c of CATALOG) {
  const u = EXTRAS[c.iso]?.urlSlug;
  if (!u) continue;
  URL_BY_CATALOG.set(c.slug, u);
  CATALOG_BY_URL.set(u, c.slug);
}

/** Частина адреси `/country/<…>/` для країни. `iso`, якщо є, надійніший за каталожний slug. */
export function urlSlugOf(country: { slug: string; iso?: string }, demo: boolean = IS_DEMO_BUILD): string {
  if (demo) return country.slug;
  return (country.iso && EXTRAS[country.iso]?.urlSlug) || URL_BY_CATALOG.get(country.slug) || country.slug;
}

/** Каталожний slug країни за частиною адреси; `undefined` — такої сторінки немає (404). */
export function countryBySlugParam(param: string, demo: boolean = IS_DEMO_BUILD): string | undefined {
  if (demo) return CATALOG.some((c) => c.slug === param) ? param : undefined;
  const fromUrl = CATALOG_BY_URL.get(param);
  if (fromUrl) return fromUrl;
  // EC-1: країна без urlSlug живе за каталожним slug.
  const c = CATALOG.find((x) => x.slug === param);
  return c && !EXTRAS[c.iso]?.urlSlug ? param : undefined;
}
