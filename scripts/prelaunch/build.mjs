// Збірка передстартового сайту для домену: `pnpm build:prelaunch` → тека `out-prelaunch`.
//   1. перевіряє дані (`gen-data --check`) і звітує про відсутні переклади (збірку це не зупиняє);
//   2. збирає Next у `.next-prelaunch-<мова>` з `NEXT_PUBLIC_PRELAUNCH=1` — ті самі сторінки `app/`, що й на свято, у статусі
//      «до свята» (`lib/site/status.ts`), кожна мова окремо, як святкова збірка (`scripts/site/build.mjs`);
//   3. кладе в `out-prelaunch` лише дозволені сторінки (`routes.mjs`): головна мова — в корінь без префікса,
//      решта — під `/<мова>/`, разом зі своїм `_next/`;
//   4. кладе `robots.txt`, `sitemap.xml`, `_redirects` (`seo-files.mjs`);
//   5. запускає перевірку (`check.mjs`). Ключ `--strict` (для розгортання) — заглушки й відсутні переклади стають помилкою.
//   Ключ `--index` — збірка для домену: відкриті сторінки без `noindex`, `robots.txt` з адресою sitemap, без
//   `X-Robots-Tag: noindex` у `_headers`. Без нього (локальний перегляд, тимчасова адреса) — усе закрито.
// Нічого не розгортає.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { copyScenes } from '../scene-files.mjs';
import {
  allowedRoutes,
  DEFAULT_LOCALE,
  LOCALE_STATUS,
  prelaunchLocales,
  OPTIONAL_PUBLIC_ENTRIES,
  PUBLIC_ENTRIES,
  publicPath,
  root,
} from './routes.mjs';
import {
  headersForIndex,
  MEDIA_CACHE_HEADERS,
  SCENE_CACHE_HEADERS,
  redirectsFile,
  robotsTxt,
  SECURITY_HEADERS,
  sitemapXml,
} from './seo-files.mjs';

const buildDir = (locale) => `.next-prelaunch-${locale}`;
const OUT_DIR = 'out-prelaunch';
const strict = process.argv.includes('--strict');
const skipNext = process.argv.includes('--skip-next'); // лише перескласти out-prelaunch з готової збірки
const index = process.argv.includes('--index');

const node = (args, env = {}) => {
  // `next build` дописує свою теку збірки в `include` tsconfig.json; повертаємо файл як був (чисте дерево, SPEC-22b).
  const tsconfig = path.resolve(root, 'tsconfig.json');
  const tsconfigBefore = fs.readFileSync(tsconfig);
  const r = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  fs.writeFileSync(tsconfig, tsconfigBefore);
  return r.status ?? 1;
};
const fail = (message) => {
  console.error(`build:prelaunch: ${message}`);
  process.exit(1);
};

const locales = prelaunchLocales();
console.log(
  `build:prelaunch: мови — ${locales.map((l) => `${l} (${LOCALE_STATUS[l]})`).join(', ')}`,
);

if (node(['scripts/prelaunch/gen-data.mjs', '--check'])) fail('дані data/prelaunch застаріли');
if (
  node([
    'scripts/prelaunch/messages.mjs',
    '--json',
    'out-prelaunch.messages.json',
    ...(strict ? ['--strict', locales.filter((l) => l !== 'uk').join(',')] : []),
  ])
)
  fail('бракує перекладів (режим --strict)');

if (!skipNext) {
  for (const pre of ['scripts/sync_tokens.mjs']) if (node([pre, '--check'])) fail(`${pre} --check`);
  for (const locale of locales) {
    const t0 = Date.now();
    console.log(`\nbuild:prelaunch: ${locale} → ${buildDir(locale)}`);
    fs.rmSync(path.join(root, buildDir(locale)), { recursive: true, force: true });
    const status = node(['node_modules/next/dist/bin/next', 'build'], {
      NEXT_PUBLIC_PRELAUNCH: '1',
      NEXT_PUBLIC_PRELAUNCH_INDEX: index ? '1' : '',
      // Продаж паса після свята - як у scripts/site/build.mjs (lib/pass/sale.ts).
      NEXT_PUBLIC_PASS_SALES: index ? 'after' : '',
      NEXT_PUBLIC_PRELAUNCH_LOCALES: locales.join(','),
      NEXT_PUBLIC_SITE_LOCALE: locale,
      NEXT_DIST_DIR: buildDir(locale),
      // Робоча збірка: без тестового коду. Режим даних — `http`.
      NEXT_PUBLIC_ENV: 'production',
      NEXT_PUBLIC_DEMO: '',
      NEXT_PUBLIC_API_MODE: 'http',
    });
    if (status) fail(`next build (${locale}) завершився з помилкою`);
    console.log(`build:prelaunch: ${locale} — ${Math.round((Date.now() - t0) / 1000)} с`);
  }
}

const srcOf = (locale) => path.join(root, buildDir(locale));
for (const l of locales) if (!fs.existsSync(srcOf(l))) fail(`немає ${buildDir(l)} — запусти без --skip-next`);
// Спільні файли `public/` однакові в кожній збірці.
const src = srcOf(locales[0]);
const out = path.join(root, OUT_DIR);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const entry of PUBLIC_ENTRIES) {
  if (entry === '_next') continue;
  const from = path.join(src, entry);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(out, entry), { recursive: true });
  else console.warn(`build:prelaunch: у збірці немає ${entry}`);
}
for (const entry of OPTIONAL_PUBLIC_ENTRIES) {
  const from = path.join(src, entry);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(out, entry), { recursive: true });
}
// Сцени наборів країн: `content/prelaunch/scenes/` → `/scenes/` (webp растру; SVG — лише для ключів без растру).
const prelaunchScenes = path.join(root, 'content', 'prelaunch', 'scenes');
if (fs.existsSync(prelaunchScenes)) {
  copyScenes(prelaunchScenes, out);
  // Адреси сцен мають версію (`?v=`) — кеш назавжди (2026-12-22).
  fs.appendFileSync(path.join(out, '_headers'), SCENE_CACHE_HEADERS);
}
// Відео й фото лише для домену (банер тощо) лежать поза `public/`, щоб не потрапити в демо.
const prelaunchMedia = path.join(root, 'content', 'prelaunch', 'media');
if (fs.existsSync(prelaunchMedia)) {
  fs.cpSync(prelaunchMedia, path.join(out, 'media'), { recursive: true });
  // Ролик банера йде по колу: без кешу браузер на кожному колі качав би файл наново (ривок на стику).
  // Правило — лише в `_headers` збірки для домену; `public/_headers` демо не змінюється.
  fs.appendFileSync(path.join(out, '_headers'), MEDIA_CACHE_HEADERS);
}

function flattenSegments(fromDir, toPrefix) {
  for (const e of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const from = path.join(fromDir, e.name);
    if (e.isDirectory()) flattenSegments(from, `${toPrefix}.${e.name}`);
    else fs.copyFileSync(from, `${toPrefix}.${e.name}`);
  }
}

/** Файли однієї сторінки: усе, що лежить у її теці, без вкладених сторінок. */
function copyPage(fromDir, toDir) {
  fs.mkdirSync(toDir, { recursive: true });
  for (const e of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const from = path.join(fromDir, e.name);
    // Теки інших сторінок не беремо. Дані сегментів сторінки Next кладе вкладеними теками
    // (`__next.$d$locale/countries/__PAGE__.txt`), а браузер просить їх одним файлом із крапками
    // (`__next.$d$locale.countries.__PAGE__.txt`) — тож розгортаємо теку в такі файли.
    if (e.isDirectory()) {
      if (e.name.startsWith('__next')) flattenSegments(from, path.join(toDir, e.name));
    } else fs.copyFileSync(from, path.join(toDir, e.name));
  }
}

const routes = allowedRoutes();
let pages = 0;
const missing = [];
for (const locale of locales) {
  const own = srcOf(locale);
  fs.cpSync(path.join(own, '_next'), path.join(out, publicPath(locale, '/'), '_next'), { recursive: true });
  for (const route of routes) {
    const from = path.join(own, route);
    if (!fs.existsSync(path.join(from, 'index.html'))) {
      missing.push(`/${locale}${route}`);
      continue;
    }
    copyPage(from, path.join(out, publicPath(locale, route)));
    pages += 1;
  }
  const notFound = path.join(own, '404.html');
  if (fs.existsSync(notFound))
    fs.copyFileSync(notFound, path.join(out, publicPath(locale, '/'), '404.html'));
  else missing.push(`/${locale}/404/`);
}
if (missing.length)
  fail(
    `збірка не дала сторінок: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ` … (${missing.length})` : ''}`,
  );
if (!locales.includes(DEFAULT_LOCALE))
  console.warn(
    `build:prelaunch: головної мови (${DEFAULT_LOCALE}) у збірці немає — корінь сайту порожній`,
  );

// Пошуковики й край: robots.txt, sitemap.xml, _redirects; у збірці для домену — `_headers` без noindex.
const sitemap = sitemapXml(locales);
fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap.text);
fs.writeFileSync(path.join(out, 'robots.txt'), robotsTxt(index));
const redirects = redirectsFile();
fs.writeFileSync(path.join(out, '_redirects'), redirects.text);
if (index) {
  const headers = path.join(out, '_headers');
  fs.writeFileSync(headers, headersForIndex(fs.readFileSync(headers, 'utf8')));
  // Захисні заголовки для домену (рішення власника 2026-12-14; текст — `SECURITY_HEADERS`, спільний із повним сайтом).
  fs.appendFileSync(headers, SECURITY_HEADERS);
}
console.log(
  `build:prelaunch: ${pages} сторінок, ${locales.length} мов → ${OUT_DIR}; ${index ? 'для домену (відкриті сторінки індексуються)' : 'перегляд (noindex)'}; sitemap — ${sitemap.count} адрес; _redirects — ${redirects.count} правил (${redirects.dynamic} з *)`,
);
if (node(['scripts/prelaunch/check.mjs', OUT_DIR, ...(strict ? ['--strict'] : []), ...(index ? ['--index'] : [])]))
  fail('перевірка out-prelaunch не пройшла');
