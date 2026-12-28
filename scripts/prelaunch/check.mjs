// Перевірка збірки передстартового сайту: node scripts/prelaunch/check.mjs [out-prelaunch] [--strict]
// Помилки (код 1):
//   - перелік сторінок не дорівнює списку дозволених (зайва чи відсутня сторінка);
//   - у шляхах є оплата, ефір, паспорт, тестові дверцята чи машина часу; у файлах — їхні підписи (вхід, кабінет і графік
//     з 2026-12-01 дозволені — закриті сторінки `PRIVATE_ROUTES`);
//   - внутрішнє посилання чи файл (`href`, `src`) веде в нікуди;
//   - на сторінці не рівно один `<h1>`, немає `<title>` чи опису, `<html lang>` не збігається з мовою сторінки;
//   - на сторінці іншої мови лишився український текст.
// Попередження (з `--strict` — помилки): заглушки фото (`data-media-placeholder`), незаповнені місця `[[…]]`,
// слова-заглушки («сток», «заглушк»), мова-чернетка.
// Пошуковики (SEO-звіт, розділ 8): canonical на себе; у відкритих сторінок — взаємний hreflang (усі мови + x-default),
// без noindex (ключ `--index`) і title до 65 знаків; у закритих — noindex і без hreflang; sitemap = рівно відкриті
// сторінки; JSON-LD читається; og:image є; robots.txt є; кожне правило `_redirects` веде на наявну сторінку.
// Сторінки поясів (SPEC-24): кожна сторінка поясу/регіону є всіма мовами; кожна основа країни з кількома поясами має 301 на
// основну сторінку (усі префікси, з рискою й без); `_redirects` у межах лімітів Cloudflare (≤2000 статичних, ≤100 динамічних);
// жодне `<a href>` не веде на адресу, що переадресовується, чи на `?zone=`; сторінки sitemap — відкриті (без noindex, з hreflang).
import fs from 'node:fs';
import path from 'node:path';
import {
  allowedRoutes,
  DEFAULT_LOCALE,
  LOCALE_STATUS,
  LOCALES,
  prelaunchLocales,
  publicPath,
  root,
} from './routes.mjs';
import { gamesLeaks } from '../games/isolation.mjs';
import { localePath, openRoutes, SITE_ORIGIN } from './seo-files.mjs';
import { countryPageModels } from './zone-pages.mjs';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const index = args.includes('--index');
const out = path.resolve(root, args.find((a) => !a.startsWith('--')) ?? 'out-prelaunch');
if (!fs.existsSync(out)) {
  console.error(`check:prelaunch: немає теки ${out} — спершу pnpm build:prelaunch`);
  process.exit(2);
}

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else yield full;
  }
}
const rel = (file) => `/${path.relative(out, file).split(path.sep).join('/')}`;
const files = [...walk(out)];
const fileSet = new Set(files.map(rel));

// ── 1. Сторінки = список дозволених ────────────────────────────────────────────────────────────────────────────
const locales = prelaunchLocales();
const expected = new Map(); // шлях файла → { locale, route }
for (const locale of locales) {
  for (const route of allowedRoutes())
    expected.set(`${publicPath(locale, route)}index.html`, { locale, route });
  expected.set(`${publicPath(locale, '/')}404.html`, { locale, route: '/404/' });
}
const html = files.filter((f) => f.endsWith('.html')).map(rel);
for (const p of html) if (!expected.has(p)) err(`зайва сторінка: ${p}`);
for (const p of expected.keys()) if (!fileSet.has(p)) err(`немає сторінки: ${p}`);

// ── 2. Заборонені шляхи й підписи ──────────────────────────────────────────────────────────────────────────────
// Сегменти адрес повного сайту, яких на передстартовому бути не може (усюди, крім `_next`).
// 'login', 'signup', 'account', 'schedule' — з 2026-12-01 закриті сторінки входу, кабінету й «Мого графіка» (`PRIVATE_ROUTES`).
const FORBIDDEN_SEGMENTS = [
  'register',
  'auth',
  'profile',
  'payments',
  'pay',
  'checkout',
  'order',
  'orders',
  // 'room' — з 2026-12-03 відкрита сторінка «Як працює кімната» з макетом кімнати (рішення власника 2026-12-02, 2.6).
  'live',
  // 'passport', 'rating', 'tv', 'tv-info', 'help' — з 2026-12-03 сторінки пакета 3 (паспорт з нулями, рейтинг до першої
  // півночі, режим вечірки й «Про режим», «Допомога»; рішення власника 2026-12-02).
  'support',
  'notifications',
  // 'rules' — з 2026-11-26 відкрита сторінка «Правила чату» (вимога платіжного провайдера).
  'before',
  'api',
  'test',
  'dev',
  'doors',
  'time-machine',
  'yt',
  'sounds',
];
// Сторінка країни має власний слаг (є країни на кшталт «georgia»), тож сегмент перевіряємо поза `/country/<слаг>/`.
for (const p of fileSet) {
  if (p.startsWith('/_next/')) continue;
  const segs = p
    .split('/')
    .filter(Boolean)
    .map((s) => s.replace(/\.(html|txt)$/, ''));
  const iCountry = segs.indexOf('country');
  segs.forEach((seg, i) => {
    if (iCountry >= 0 && i === iCountry + 1) return;
    if (LOCALES.includes(seg) && i === 0) return;
    if (FORBIDDEN_SEGMENTS.includes(seg)) err(`заборонений шлях: ${p}`);
  });
}
// Підписи коду, якого в збірці бути не може: машина часу й тестові дверцята сайту, імітація, вхід, оплата, чат.
const SIGNATURES = [
  ['машина часу', /Машина часу|timeMachine|__t2f\b/],
  ['тестові дверцята', /\/api\/test\/|testDoors|X-T2F-Test/i],
  // Вхід (`/api/auth/*`, Better Auth) і профіль із графіком (`/api/me/*`) — з 2026-12-01 дозволені (вхід, кабінет,
  // «Мій графік»); заборонене лишається сховище входу імітації.
  ['вхід імітації', /t2f:auth:v\d/],
  // Сповіщення (SPEC-19): `/api/me/notifications*` і `/api/me/notification-settings` — адаптер `http`, дозволені (підписів немає);
  // без realtime (`centrifug` нижче), оновлення при відкритті, фокусі й раз на 60 с. Сторінка `notifications` заборонена, як і була.
  // Оплата гостем (`/api/checkout`, `/api/orders`, `checkoutUrl`) дозволена; PayPro заборонений.
  ['оплата (PayPro)', /paypro/i],
  ['ефір і чат', /centrifug|youtube\.com\/iframe_api|\/api\/realtime\//i],
];
for (const file of files) {
  if (!/\.(js|html|txt|json)$/.test(file)) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const [name, re] of SIGNATURES) if (re.test(text)) err(`підпис «${name}» у ${rel(file)}`);
}

// ── 3. Сторінки: посилання, заголовки, мова, заглушки ──────────────────────────────────────────────────────────
const resolves = (url) => {
  const raw = url.split('#')[0].split('?')[0];
  // Адреса у файлі може бути закодованою (`%2B` замість `+` у назвах сцен): файл на диску — з розкодованим іменем.
  let clean = raw;
  try {
    clean = decodeURIComponent(raw);
  } catch {
    /* лишаємо як є */
  }
  if (clean === '') return true;
  if (fileSet.has(clean)) return true;
  return clean.endsWith('/')
    ? fileSet.has(`${clean}index.html`)
    : fileSet.has(`${clean}/index.html`);
};
const text = (s) =>
  s
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
const PLACEHOLDER_WORDS =
  /(?<![а-яіїєґ])сток(?:ов|\s|$|[.,·])|заглушк|placeholder|lorem ipsum|stock (?:photo|video|footage)/i;
/** Заглушки, дозволені в збірці для домену (рішення власника 2026-11-18): лише кадр замість ролика. */
const ALLOWED_PLACEHOLDERS = new Set(['video:what']);
let placeholders = 0;
let allowedPlaceholders = 0;
let unfilled = 0;
const broken = new Map();
for (const [p, { locale }] of expected) {
  if (!fileSet.has(p)) continue;
  const page = fs.readFileSync(path.join(out, p), 'utf8');
  const h1 = (page.match(/<h1[\s>]/g) ?? []).length;
  if (h1 !== 1) err(`${p}: <h1> — ${h1}, має бути 1`);
  if (!/<title>[^<]+<\/title>/.test(page)) err(`${p}: немає <title>`);
  if (!/<meta name="description" content="[^"]+"/.test(page))
    err(`${p}: немає опису (meta description)`);
  const lang = /<html[^>]*\slang="([^"]+)"/.exec(page)?.[1];
  if (lang !== locale) err(`${p}: <html lang="${lang}">, має бути "${locale}"`);
  for (const m of page.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)) {
    const url = m[1].replace(/&amp;/g, '&');
    if (url.startsWith('//')) continue;
    if (!resolves(url)) broken.set(url, (broken.get(url) ?? 0) + 1);
  }
  for (const m of page.matchAll(/\shref="\/((?:en|uk|es|fr)\/)?[^"]*"/g)) {
    // Посилання на мову, якої немає в збірці, зловить перевірка вище; тут — на `/en/…` (головна мова живе без префікса).
    if (m[1] === `${DEFAULT_LOCALE}/`)
      err(`${p}: посилання з префіксом головної мови: ${m[0].trim()}`);
  }
  for (const m of page.matchAll(/data-media-placeholder="([^"]*)"/g)) {
    if (ALLOWED_PLACEHOLDERS.has(m[1])) allowedPlaceholders += 1;
    else placeholders += 1;
  }
  const body = text(page);
  unfilled += (body.match(/\[\[/g) ?? []).length;
  if (PLACEHOLDER_WORDS.test(body))
    warn(`${p}: слово-заглушка у тексті («${PLACEHOLDER_WORDS.exec(body)[0].trim()}»)`);
  // Чужа мова на сторінці: кирилиця поза українською версією (крім назв мов у перемикачі й підказки мови).
  if (locale !== 'uk') {
    const foreign = body
      .replace(/Українська|Читати українською\?|Перейти|Закрити/g, '')
      .match(/[А-Яа-яІіЇїЄєҐґ]{3,}/g);
    if (foreign)
      err(
        `${p}: український текст на сторінці мови ${locale}: «${[...new Set(foreign)].slice(0, 5).join('», «')}»`,
      );
  }
}
for (const [url, n] of broken) err(`посилання в нікуди: ${url} (${n} стор.)`);
if (allowedPlaceholders)
  console.log(
    `check:prelaunch: дозволена заглушка — кадр замість ролика «Що таке Time2Fest» (video:what): ${allowedPlaceholders} стор.`,
  );
if (placeholders)
  warn(
    `заглушок фото й відео (data-media-placeholder): ${placeholders} — справжні кадри додає задача C (data/prelaunch/media.json)`,
  );
if (unfilled)
  warn(`незаповнених місць [[…]] у текстах: ${unfilled} — документи чекають даних власника`);
for (const l of locales)
  if (LOCALE_STATUS[l] !== 'ready') warn(`мова ${l} — ${LOCALE_STATUS[l]} (не вичитано)`);

// ── 4. Пошуковики ──────────────────────────────────────────────────────────────────────────────────────────────
const open = new Set(openRoutes(locales));
const metaContent = (page, attr, name) =>
  new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(page)?.[1];
const absolute = (locale, route) => `${SITE_ORIGIN}${localePath(locale, route)}`;
let longTitles = 0;
for (const [p, { locale, route }] of expected) {
  if (!fileSet.has(p)) continue;
  const page = fs.readFileSync(path.join(out, p), 'utf8');
  const robots = metaContent(page, 'name', 'robots') ?? '';
  const isOpen = route !== '/404/' && open.has(route);
  if (route !== '/404/') {
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(page)?.[1];
    if (canonical !== absolute(locale, route)) err(`${p}: canonical «${canonical}», має бути ${absolute(locale, route)}`);
  }
  const alts = [...page.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
  if (isOpen) {
    const want = [...locales.map((l) => `${l} ${absolute(l, route)}`), ...(locales.includes(DEFAULT_LOCALE) ? [`x-default ${absolute(DEFAULT_LOCALE, route)}`] : [])];
    if (alts.sort().join('|') !== want.sort().join('|')) err(`${p}: hreflang неповний чи не взаємний (${alts.length} з ${want.length})`);
    if (index && /noindex/.test(robots)) err(`${p}: відкрита сторінка з noindex у збірці для домену`);
    if (!index && !/noindex/.test(robots)) err(`${p}: збірка перегляду без noindex`);
    const title = /<title>([^<]+)<\/title>/.exec(page)?.[1]?.replace(/&amp;/g, '&') ?? '';
    if ([...title].length > 65) {
      longTitles += 1;
      warn(`${p}: title ${[...title].length} знаків (понад 65)`);
    }
  } else {
    if (!/noindex/.test(robots)) err(`${p}: закрита сторінка без noindex`);
    if (alts.length) err(`${p}: закрита сторінка з hreflang`);
  }
  if (route !== '/404/' && !metaContent(page, 'property', 'og:image')) err(`${p}: немає og:image`);
  for (const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      JSON.parse(m[1]);
    } catch {
      err(`${p}: JSON-LD не читається`);
    }
  }
}
const sitemapFile = path.join(out, 'sitemap.xml');
if (!fs.existsSync(sitemapFile)) err('немає sitemap.xml');
else {
  const locs = [...fs.readFileSync(sitemapFile, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
  const want = locales.flatMap((l) => [...open].map((r) => absolute(l, r))).sort();
  if (locs.join('|') !== want.join('|')) err(`sitemap.xml: ${locs.length} адрес, відкритих сторінок ${want.length}`);
}
if (!fs.existsSync(path.join(out, 'robots.txt'))) err('немає robots.txt');
const redirectsFile = path.join(out, '_redirects');
if (fs.existsSync(redirectsFile)) {
  for (const line of fs.readFileSync(redirectsFile, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [from, to, code, extra] = line.split(' ');
    if (!from?.startsWith('/') || !to || code !== '301' || extra) err(`_redirects: неправильний рядок «${line}»`);
    else if (!to.includes(':') && to !== '/sitemap.xml' && !resolves(to)) err(`_redirects: «${from}» веде в нікуди (${to})`);
  }
} else err('немає _redirects');
// ── 5. Сторінки поясів і переадресації основ (SPEC-24 AC-1, AC-6, AC-18, AC-19, NFR-1) ───────────────────────────
const redirectLines = fs.existsSync(redirectsFile)
  ? fs
      .readFileSync(redirectsFile, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.startsWith('#'))
      .map((l) => l.split(' '))
  : [];
const redirectMap = new Map(redirectLines.map(([from, to]) => [from, to]));
const staticRules = redirectLines.filter(([from]) => !from.includes('*')).length;
const dynamicRules = redirectLines.length - staticRules;
if (staticRules > 2000) err(`_redirects: ${staticRules} статичних правил (межа Cloudflare 2000)`);
if (dynamicRules > 100) err(`_redirects: ${dynamicRules} динамічних правил (межа Cloudflare 100)`);
const zoneModels = countryPageModels().filter((m) => m.multi);
for (const m of zoneModels) {
  const main = m.pages.find((p) => p.main).path;
  for (const [prefix, target] of [['', main], ['/uk', `/uk${main}`], ['/es', `/es${main}`], ['/fr', `/fr${main}`], ['/en', main]])
    for (const form of [`${prefix}/country/${m.urlSlug}`, `${prefix}/country/${m.urlSlug}/`])
      if (redirectMap.get(form) !== target) err(`_redirects: немає 301 «${form}» → ${target} (основа країни з кількома поясами)`);
  for (const l of locales) {
    // Сторінка поясу є кожною мовою, а основи країни як сторінки немає (її віддає 301).
    if (fileSet.has(`${publicPath(l, m.pages[0].path)}index.html`) === false) err(`немає сторінки поясу ${m.pages[0].path} (${l})`);
    if (fileSet.has(`${publicPath(l, `/country/${m.urlSlug}/`)}index.html`)) err(`є сторінка основи країни з кількома поясами: ${publicPath(l, `/country/${m.urlSlug}/`)}`);
  }
}
// Внутрішні посилання: жодного на адресу, що переадресовується (джерело правила `_redirects`), і жодного з `?zone=`.
const redirecting = new Map();
const zoneParam = new Map();
for (const [p] of expected) {
  if (!fileSet.has(p)) continue;
  const page = fs.readFileSync(path.join(out, p), 'utf8');
  for (const m of page.matchAll(/<a\s[^>]*?href="(\/[^"]*)"/g)) {
    const url = m[1].replace(/&amp;/g, '&');
    if (url.startsWith('//')) continue;
    if (/[?&]zone=/.test(url)) zoneParam.set(url, (zoneParam.get(url) ?? 0) + 1);
    const bare = url.split('#')[0].split('?')[0];
    if (redirectMap.has(bare)) redirecting.set(bare, (redirecting.get(bare) ?? 0) + 1);
  }
}
for (const [url, n] of redirecting) err(`посилання на адресу, що переадресовується: ${url} (${n} стор.)`);
for (const [url, n] of zoneParam) err(`посилання з ?zone=: ${url} (${n} стор.)`);
// Sitemap: кожна адреса — сторінка збірки, відкрита (без noindex у збірці для домену) і з hreflang; основ країн немає.
if (fs.existsSync(sitemapFile)) {
  const bases = new Set(zoneModels.flatMap((m) => locales.map((l) => absolute(l, `/country/${m.urlSlug}/`))));
  for (const m of fs.readFileSync(sitemapFile, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    if (bases.has(m[1])) err(`sitemap.xml: основа країни з кількома поясами ${m[1]}`);
    const route = m[1].slice(SITE_ORIGIN.length);
    const lp = locales.find((l) => l !== DEFAULT_LOCALE && route.startsWith(`/${l}/`));
    const file = `${route}index.html`;
    if (!fileSet.has(file)) {
      err(`sitemap.xml: немає сторінки ${m[1]}`);
      continue;
    }
    const page = fs.readFileSync(path.join(out, file), 'utf8');
    if (index && /noindex/.test(metaContent(page, 'name', 'robots') ?? '')) err(`sitemap.xml: сторінка з noindex ${m[1]}`);
    if (!/<link rel="alternate" hrefLang=/.test(page)) err(`sitemap.xml: сторінка без hreflang ${m[1]}${lp ? '' : ''}`);
  }
}

// ── Вага даних сторінки ──────────────────────────────────────────────────────────────────────────────────────────
// Дані сторінки (`…__PAGE__.txt`) браузер тягне на кожному переході сайтом. 2026-12-08 повні тексти всіх країн на
// кожній сторінці дали ~740 КБ, і переходи на телефоні гальмували секундами — тепер межа.
// Правові сторінки несуть усі вісім документів (вкладки), «Автори» — список усіх фото: у них межа більша.
const PAGE_DATA_MAX = 400 * 1024;
const PAGE_DATA_MAX_DOCS = 700 * 1024;
const DOC_PAGES = /\/(terms|privacy|rules|cookies|refunds|credits)\//;
let heaviest = { size: 0, file: '' };
for (const f of files) {
  if (!f.endsWith('__PAGE__.txt')) continue;
  const size = fs.statSync(f).size;
  const max = DOC_PAGES.test(rel(f)) ? PAGE_DATA_MAX_DOCS : PAGE_DATA_MAX;
  if (size > heaviest.size) heaviest = { size, file: rel(f) };
  if (size > max) err(`дані сторінки ${rel(f)} — ${Math.round(size / 1024)} КБ (межа ${max / 1024} КБ)`);
}
if (heaviest.file) console.log(`check:prelaunch: найважчі дані сторінки — ${heaviest.file}, ${Math.round(heaviest.size / 1024)} КБ`);
if (longTitles) console.log(`check:prelaunch: title понад 65 знаків — ${longTitles}`);

// ── Ігри - лише на своїх сторінках ─────────────────────────────────────────────────────────────────────────────
for (const e of gamesLeaks(files.map((f) => path.relative(out, f).replaceAll('\\', '/')), (f) => fs.readFileSync(path.join(out, f), 'utf8'))) err(e);

// ── Підсумок ───────────────────────────────────────────────────────────────────────────────────────────────────
const failures = strict ? [...errors, ...warnings] : errors;
for (const w of strict ? [] : warnings) console.warn(`check:prelaunch: увага — ${w}`);
for (const e of failures.slice(0, 60)) console.error(`check:prelaunch: помилка — ${e}`);
if (failures.length > 60) console.error(`check:prelaunch: … і ще ${failures.length - 60}`);
console.log(
  `check:prelaunch: сторінок ${html.length} (очікувано ${expected.size}), файлів ${files.length}, мови ${locales.join(', ')}; помилок ${failures.length}, попереджень ${strict ? 0 : warnings.length}`,
);
process.exit(failures.length ? 1 : 0);
