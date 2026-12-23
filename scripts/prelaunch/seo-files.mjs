// Службові файли пошуковиків і краю для `out-prelaunch` (SEO-звіт, розділи 6–7; план, розділ 6):
// `robots.txt`, `sitemap.xml` (лише відкриті сторінки, з hreflang-альтернативами), `_redirects` (Cloudflare Pages:
// 301 зі старих адрес), правка `_headers` (знято `X-Robots-Tag: noindex` у збірці для домену).
// Чого `_redirects` не вміє (410, 301 з адреси без кінцевої риски) — описано в `docs/site/prelaunch-edge.md`.
import fs from 'node:fs';
import path from 'node:path';
import { COUNTRY_PAGES_INDEXED } from '../../lib/prelaunch/pages.mjs';
import { DEFAULT_LOCALE, STATIC_ROUTES, root } from './routes.mjs';
import { countryPageModels } from './zone-pages.mjs';

export const SITE_ORIGIN = 'https://time2fest.com';

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

/** Шлях сторінки мовою (головна мова — без префікса). */
export const localePath = (locale, route) =>
  locale === DEFAULT_LOCALE ? route : `/${locale}${route}`;

/**
 * Відкриті сторінки (SEO-звіт, розділ 6; SPEC-24 AC-16, AC-19): головна, список країн, пас, тости, документи — і сторінки
 * країн з опублікованим набором: розповідь із позначкою `kit` кожною мовою збірки, сцена й фото (те саме правило, що
 * `unitIndexable` у `lib/prelaunch/siteData.ts`; рішення власника 2026-11-21, В14). Країна з одним поясом — її сторінка
 * `/country/<urlSlug>/`; з кількома — основна сторінка (успадковує індексацію країни, набір `ISO`) і сторінки поясів/регіонів
 * з власним набором (`ISO@<пояс>[@<регіон>]`); основи (`/country/<urlSlug>/`) у sitemap немає — це 301.
 */
export function openRoutes(locales, countriesIndexed = COUNTRY_PAGES_INDEXED, staticRoutes = STATIC_ROUTES) {
  const countries = readJson('data/prelaunch/countries.json').countries;
  const stories = locales.map((l) => {
    const file = path.join(root, 'data', 'prelaunch', 'content', `${l}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  });
  const scenes = readJson('content/prelaunch/scenes/index.json').scenes;
  const media = readJson('data/prelaunch/media.json').items;
  if (!countriesIndexed) return [...staticRoutes];
  const unitOpen = (key) => stories.every((s) => s[key]?.kit) && scenes[key] && media[`country:${key}`];
  const models = new Map(countryPageModels().map((m) => [m.iso, m]));
  const routes = [];
  for (const iso of Object.keys(countries).sort()) {
    const model = models.get(iso);
    if (!model?.multi) {
      if (unitOpen(iso)) routes.push(`/country/${countries[iso].urlSlug}/`);
      continue;
    }
    for (const p of model.pages) if (p.main ? unitOpen(iso) : unitOpen(p.unitKey)) routes.push(p.path);
  }
  return [...staticRoutes, ...routes];
}

/**
 * Повний сайт (SPEC-22b M2, `scripts/site/build.mjs --flavor prod`): відкриті сторінки ті самі, що на передстарті, крім
 * тих, яких у повному сайті немає (`FULL_SITE_DROPPED` — на них веде 301 з `_redirects`). Зараз таких немає: «Ціни»
 * (`/pricing/`) у повному сайті — та сама сторінка, що на time2fest.com (`app/pricing/page.full.tsx`, 2026-12-22).
 */
/** @type {Record<string, string>} */
export const FULL_SITE_DROPPED = {};
export const FULL_SITE_STATIC_ROUTES = STATIC_ROUTES.filter((r) => !(r in FULL_SITE_DROPPED));

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** `sitemap.xml`: кожна відкрита сторінка кожною мовою + взаємні `xhtml:link` (усі мови й `x-default`). */
export function sitemapXml(locales, countriesIndexed = COUNTRY_PAGES_INDEXED, staticRoutes = STATIC_ROUTES) {
  const routes = openRoutes(locales, countriesIndexed, staticRoutes);
  const urls = [];
  for (const route of routes) {
    const alts = locales.map((l) => [l, `${SITE_ORIGIN}${localePath(l, route)}`]);
    if (locales.includes(DEFAULT_LOCALE))
      alts.push(['x-default', `${SITE_ORIGIN}${localePath(DEFAULT_LOCALE, route)}`]);
    for (const l of locales) {
      urls.push(
        [
          '  <url>',
          `    <loc>${xml(`${SITE_ORIGIN}${localePath(l, route)}`)}</loc>`,
          ...alts.map(
            ([hl, href]) => `    <xhtml:link rel="alternate" hreflang="${hl}" href="${xml(href)}"/>`,
          ),
          '  </url>',
        ].join('\n'),
      );
    }
  }
  return {
    count: urls.length,
    text: [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      ...urls,
      '</urlset>',
      '',
    ].join('\n'),
  };
}

/** `robots.txt`: домен — дозволено все й адреса sitemap; перегляд — закрито (сторінки й так `noindex`). */
export function robotsTxt(index) {
  return index
    ? `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n';
}

/** Префікси торішнього сайту: англійська без префікса й `/en/…`, решта мов — свої. */
const OLD_PREFIXES = [
  ['', ''],
  ['/uk', '/uk'],
  ['/es', '/es'],
  ['/fr', '/fr'],
  ['/en', ''],
];

/**
 * Шляхи входу й кабінету торішнього сайту — на головну (сторінок немає; були `noindex`). `/login` — уже ні: з 2026-12-01
 * це знову сторінка входу.
 */
const ACCOUNT_PATHS = [
  '/register',
  '/forget-password',
  '/reset-password',
  '/login-success',
  '/pending-payment',
  '/profile',
];

/** Старі слаги островів/поясів, назва яких не збігається зі слагом сторінки (старий слаг → слаг сторінки). */
const OLD_SLUG_PAGE = { 'galápagos-islands': 'galapagos' };

/** Сторінка поясу, на яку веде старий слаг країни з кількома поясами (збіг зі слагом сторінки); немає збігу — основна сторінка. */
function oldSlugTarget(model, oldSlug) {
  const page = model.pages.find((x) => x.slug === (OLD_SLUG_PAGE[oldSlug] ?? oldSlug));
  return (page ?? model.pages.find((x) => x.main)).path;
}

/**
 * `_redirects` (Cloudflare Pages): 301 зі старих адрес одразу на кінцеву (SEO-звіт, розділ 7). Кожне правило — для
 * всіх чотирьох мов і для `/en/…`. Старий слаг країни з не-ASCII — і як є, і закодованим (так його просить браузер).
 */
export function redirectsFile({ fullSite = false } = {}) {
  const countries = readJson('data/prelaunch/countries.json').countries;
  const old = readJson('content/prelaunch/old-country-slugs.json').slugs;
  const multi = new Map(countryPageModels().filter((m) => m.multi).map((m) => [m.iso, m]));
  const rules = [];
  // Правила з `*` — окремо й у кінці: Cloudflare (Workers Static Assets) рахує динамічними (ліміт 100) усі правила,
  // що стоять після першого правила з `*`. Джерела точних і динамічних правил не перетинаються, тож порядок безпечний.
  const dynamicRules = [];
  // Кожне джерело — і без кінцевої риски, і з нею: на краї правило зони «без риски → з рискою» (301) спрацьовує раніше
  // за `_redirects`, тож стара адреса `/agreement` приходить сюди вже як `/agreement/`.
  const seen = new Set();
  const add = (from, to) => {
    const bare = from.replace(/\/+$/, '');
    for (const form of [bare, `${bare}/`])
      for (const f of new Set([form, encodeURI(form)])) {
        if (seen.has(f)) continue;
        seen.add(f);
        rules.push(`${f} ${to} 301`);
      }
  };
  for (const [p, t] of OLD_PREFIXES) {
    const home = `${t}/`;
    add(`${p}/country`, `${t}/countries/`);
    add(`${p}/country/`, `${t}/countries/`);
    for (const [slug, iso] of Object.entries(old)) {
      const now = countries[iso]?.urlSlug;
      if (now === slug) continue;
      // Країна з кількома поясами: старий слаг пояса/острова — одразу на сторінку поясу (без ланцюжка), решта — на основну.
      const target = multi.has(iso) ? oldSlugTarget(multi.get(iso), slug) : null;
      const to = target ? `${t}${target}` : now ? `${t}/country/${now}/` : `${t}/countries/`;
      add(`${p}/country/${slug}`, to);
      add(`${p}/country/${slug}/`, to);
    }
    // Основа країни з кількома поясами (SPEC-24 AC-6, D5): 301 на основну сторінку тієї ж мови.
    for (const m of multi.values()) {
      const to = `${t}${m.pages.find((x) => x.main).path}`;
      add(`${p}/country/${m.urlSlug}`, to);
      add(`${p}/country/${m.urlSlug}/`, to);
    }
    for (const doc of ['/agreement', '/disclaimer']) add(`${p}${doc}`, `${t}/terms/`);
    // Тостів цього сезону немає (рішення власника 2026-11-26): сторінку прибрано, адреса веде на «Ціни» (і в повному сайті).
    add(`${p}/toasts`, `${t}/pricing/`);
    if (fullSite) for (const [from, to] of Object.entries(FULL_SITE_DROPPED)) add(`${p}${from}`, `${t}${to}`);
    // «Про проєкт» до окремого дизайну немає (рішення 2026-11-18) — про сайт і контакти розповідає головна.
    for (const x of ['/about', '/contact']) add(`${p}${x}`, home);
    for (const x of ['/ambassadors', '/ambassadors/list', '/become-ambassador']) add(`${p}${x}`, home);
    for (const x of ACCOUNT_PATHS) add(`${p}${x}`, home);
    dynamicRules.push(`${p}/profile/* ${home} 301`);
  }
  rules.push('/api/sitemap.xml /sitemap.xml 301');
  // Решта `/en/…` — та сама адреса без префікса (після всіх точних правил: діє перше збігле).
  rules.push('/en / 301');
  rules.push(...dynamicRules);
  rules.push('/en/* /:splat 301');
  const header = [
    `# Старі адреси time2fest.com → нові (SEO-звіт, розділ 7). Згенеровано ${fullSite ? 'build --flavor prod (scripts/site/build.mjs)' : 'build:prelaunch'} (scripts/prelaunch/seo-files.mjs).`,
    '# 410 для особистих сторінок амбасадорів і 301 з адрес без кінцевої риски — на краї (docs/site/prelaunch-edge.md).',
  ];
  const staticCount = rules.filter((r) => !r.includes('*')).length;
  return { count: rules.length, dynamic: rules.length - staticCount, text: [...header, ...rules, ''].join('\n') };
}

/** `_headers` збірки для домену — без загального `X-Robots-Tag: noindex` (відкриті сторінки керуються `<meta robots>`). */
export function headersForIndex(text) {
  // `[ \t]*`, не `\s*`: у файлі з CRLF `^` збігається й після `\r`, і `\s*` з'їдав би перенос рядка шляху.
  return text.replace(/^[ \t]*X-Robots-Tag:[^\r\n]*\r?\n/m, '');
}

/** Кеш відео й фото (`/media/*`): ролик банера йде по колу, без кешу браузер качав би його на кожному колі. */
export const MEDIA_CACHE_HEADERS =
  '\n# Відео й фото передстартового сайту не змінюються між збірками.\n/media/*\n  Cache-Control: public, max-age=86400\n';

/**
 * Сцени наборів країн (`/scenes/*`, 2026-12-22): кожна адреса сцени на сторінках має версію `?v=<sha1 джерела>`
 * (`rasterScene`, `lib/prelaunch/kits.ts`), тож нова сцена — нова адреса, і стару можна кешувати назавжди. Без цього
 * правила хостинг віддавав `max-age=0, must-revalidate` — повторний запит на кожному відкритті.
 */
export const SCENE_CACHE_HEADERS =
  '\n# Сцени: адреса з версією (?v=sha джерела) — кеш назавжди.\n/scenes/*\n  Cache-Control: public, max-age=31536000, immutable\n';

/**
 * Захисні заголовки для домену (рішення власника 2026-12-14): лише https, без вгадування типу файлів, сайт не вбудовується
 * в чужі сторінки. Повного CSP немає навмисно (YouTube, аналітика).
 */
export const SECURITY_HEADERS =
  "\n# Захист: HSTS, nosniff, заборона вбудовування в чужі сторінки.\n/*\n  Strict-Transport-Security: max-age=31536000\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: SAMEORIGIN\n  Content-Security-Policy: frame-ancestors 'self'\n";

/**
 * `_headers` повного сайту для домену (SPEC-22b M2) з `public/_headers`: ті самі правила, що в `out-prelaunch` збірки
 * `--index` — без `X-Robots-Tag: noindex`, кеш `/media/*` (якщо медіа є), захисні заголовки.
 */
export function domainHeaders(text, { media = true } = {}) {
  return headersForIndex(text) + (media ? MEDIA_CACHE_HEADERS : '') + SCENE_CACHE_HEADERS + SECURITY_HEADERS;
}
