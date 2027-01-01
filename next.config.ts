import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { CatalogResponseSchema } from '@time2fest/contracts/schemas';
import { describeIntegrationSplit, splitDomains } from './lib/api/domains';
import { HTTP_DOMAINS } from './lib/api/http/domains';
import { resolveApiMode } from './lib/api/mode';
import { fetchCatalogTo, resolveCatalogSource } from './lib/data/catalogSource.mjs';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

/**
 * Запобіжник шва (`docs/backend/frontend-seam.md`, §2.3): ефективний режим даних. Тестова й демо-збірка — `sim`, будь-яка
 * інша — `http`; `sim` у робочому збиранні без `NEXT_PUBLIC_ENV=test` — помилка збирання. У робочій `http` імітація
 * вирізається з пакета: входи `simEntry` / `simRuntimeEntry` підміняються порожніми модулями (інтеграційна — нижче).
 */
const TEST_BUILD = (process.env.NEXT_PUBLIC_ENV ?? 'production') === 'test';
const API_MODE = resolveApiMode({
  raw: process.env.NEXT_PUBLIC_API_MODE,
  testBuild: TEST_BUILD,
  productionBuild: process.env.NODE_ENV === 'production',
});

// FR-MIG-01: the integration build (test + http) is mixed. A domain with an http adapter uses it, any other keeps its
// sim adapter, so the sim entries stay in its bundle. Only a production http build cuts sim out.
const INTEGRATION_BUILD = TEST_BUILD && API_MODE === 'http';
const CUT_SIM = API_MODE === 'http' && !TEST_BUILD;
if (INTEGRATION_BUILD && !process.env.T2F_API_SPLIT_PRINTED) {
  // Once per build: the static-export workers inherit the env and skip the line.
  process.env.T2F_API_SPLIT_PRINTED = '1';
  const http: readonly string[] = HTTP_DOMAINS;
  console.log(describeIntegrationSplit(splitDomains({ mode: 'http', testBuild: true, hasHttp: (d) => http.includes(d), hasSim: () => true })));
}

// SPEC-02 (AC-44): only `next dev` of the test build in http mode proxies /api/* to this worktree's server.
// A static export ignores rewrites (output: 'export'); the integration build uses server/scripts/serve-int.mjs.
const DEV_API_PROXY = TEST_BUILD && API_MODE === 'http' && process.env.NODE_ENV !== 'production';

// SPEC-04 (AC-68..70): the catalog source of this build. Runs in Node at build; zod and the fetch never reach the bundle.
const CATALOG_SOURCE = resolveCatalogSource({ testBuild: TEST_BUILD, apiMode: API_MODE, env: process.env });
const CATALOG_DIR = `.t2f-catalog/${process.env.NEXT_DIST_DIR ?? 'default'}`;

const PRELAUNCH_BUILD = process.env.NEXT_PUBLIC_PRELAUNCH === '1';

// SPEC-25 (D1): the full site is built once per locale (scripts/site/build.mjs). `en` lives at the root, uk/es/fr under
// `/<locale>`; without the env the build is Ukrainian, as before. Both statuses are built the same way; the demo has no basePath.
const SITE_LOCALE_BUILD = ['en', 'uk', 'es', 'fr'].includes(process.env.NEXT_PUBLIC_SITE_LOCALE ?? '')
  ? (process.env.NEXT_PUBLIC_SITE_LOCALE as string)
  : 'uk';
// Same predicate as IS_DEMO_BUILD in lib/env.ts (test build AND NEXT_PUBLIC_DEMO=1).
const DEMO_BUILD = TEST_BUILD && process.env.NEXT_PUBLIC_DEMO === '1';
const BASE_PATH = !DEMO_BUILD && SITE_LOCALE_BUILD !== 'en' ? `/${SITE_LOCALE_BUILD}` : '';

const nextConfig: NextConfig = {
  ...(BASE_PATH ? { basePath: BASE_PATH } : {}),
  // Workspace package ships TS source, so Next must transpile it.
  transpilePackages: ['@time2fest/contracts', '@time2fest/rules'],
  // Одна сторінка - один файл `page.tsx` на обидва статуси сайту (`lib/site/status.ts`; другу копію забороняє
  // `tests/unit/site/one-page-one-file.test.ts`). Винятки за розширенням:
  // `*.festive.tsx` - скелетони й запасні сторінки, яких до свята немає; `*.site.tsx` - сторінки, яких немає в демо.
  pageExtensions: PRELAUNCH_BUILD ? ['site.tsx', 'tsx'] : DEMO_BUILD ? ['festive.tsx', 'tsx'] : ['festive.tsx', 'site.tsx', 'tsx'],
  // Типи перевіряє окремий крок (tsc --noEmit); у збірці для домену не дублюємо.
  ...(PRELAUNCH_BUILD ? { typescript: { ignoreBuildErrors: true } } : {}),
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // Кнопка інструментів розробника в кутку перекриває кнопки аркушів на телефоні (e2e на dev-сервері).
  devIndicators: false,
  // Inline the build flavour so test-only code (time machine panel, window.__t2f) is pruned from production bundles.
  env: {
    NEXT_PUBLIC_ENV: process.env.NEXT_PUBLIC_ENV ?? 'production',
    // Демо для тесту на людях (рішення 2026-11-11): тестова збірка + старт ночі перед Парижем, записи торішніх свят.
    NEXT_PUBLIC_DEMO: process.env.NEXT_PUBLIC_DEMO ?? '',
    // Статус сайту (`lib/site/status.ts`) - літерал завжди: без нього збирач не відкидає гілку іншого статусу, і код
    // передсвяткової шапки йшов у святковий пакет (Next вбудовує лише задані NEXT_PUBLIC_*).
    NEXT_PUBLIC_PRELAUNCH: process.env.NEXT_PUBLIC_PRELAUNCH ?? '',
    // SPEC-07 (AC-58): клас сайту; `rehearsal` — збірка test + http без машини часу (lib/env.ts).
    NEXT_PUBLIC_SITE_CLASS: process.env.NEXT_PUBLIC_SITE_CLASS ?? '',
    // Шов: вбудований літерал режиму (див. вище).
    NEXT_PUBLIC_API_MODE: API_MODE,
    // SPEC-08 (AC-58): літерал завжди — без адреси realtime `import('./realtime')` у lib/api/http/site.ts мертвий і
    // centrifuge не потрапляє в пакет (Next вбудовує лише задані NEXT_PUBLIC_*).
    NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL ?? '',
    // Пакет для домену (2026-12-22): код realtime є чи нема — прапорець збірки; адреса — в рантаймі від Worker-а
    // (`lib/site/hostConfig.ts`), тож ті самі байти служать і дзеркалу, і time2fest.com. Задана адреса-літерал (інтеграційна
    // збірка) теж вмикає код. Передстартова збірка — ніколи (AC-58).
    NEXT_PUBLIC_REALTIME:
      !PRELAUNCH_BUILD && (process.env.NEXT_PUBLIC_REALTIME === '1' || !!process.env.NEXT_PUBLIC_REALTIME_URL) ? '1' : '',
    // SPEC-25: мова збірки повного сайту (lib/i18n/siteLocale.ts); демо й передстартова її не читають.
    NEXT_PUBLIC_SITE_LOCALE: SITE_LOCALE_BUILD,
    // SPEC-22b M2: повний сайт для домену (збірка `prod`) — відкриті сторінки без `noindex`, піксель Meta (lib/prelaunch/seo.ts).
    NEXT_PUBLIC_SITE_INDEX: process.env.NEXT_PUBLIC_SITE_INDEX ?? '',
    // Продаж паса закрито (`lib/pass/sale.ts`): `off` ставить лише збірка для домену.
    NEXT_PUBLIC_STREAMS: process.env.NEXT_PUBLIC_STREAMS ?? '', // живих ефірів немає (`lib/live/streamsClosed.ts`)
    NEXT_PUBLIC_PASS_SALES: process.env.NEXT_PUBLIC_PASS_SALES ?? '',
  },
  ...(API_MODE === 'http'
    ? {
        turbopack: {
          resolveAlias: {
            ...(CUT_SIM
              ? {
                  '@/lib/api/simEntry': './lib/api/http/simEntry.disabled.ts',
                  '@/lib/api/simRuntimeEntry': './lib/api/http/simRuntimeEntry.disabled.tsx',
                }
              : {}),
            // Передстартова збірка: годинник пристрою замість годинника сайту — без коду машини часу й window.__t2f.
            ...(PRELAUNCH_BUILD
              ? {
                  '@/lib/time/TimeProvider': './lib/prelaunch/DeviceTimeProvider.tsx',
                  // Вхід, кабінет і «Мій графік» — справжні (`/api/auth/*`, `/api/me/*`, з 2026-12-01); адреси — мовою сторінки.
                  '@/lib/auth/paths': './lib/prelaunch/paths.ts',
                  // Штампів паспорта ще немає: порожній паспорт, адаптер http/passport не йде в пакет.
                  '@/lib/api/hooks/passport': './lib/prelaunch/noApi/passport.ts',
                  '@/lib/api/http/passport': './lib/prelaunch/noApi/httpPassport.ts',
                  // Колонки чату на передстартовому сайті немає: «Мій графік» без чату сторінки.
                  '@/components/chat/PageChat': './lib/prelaunch/noApi/pageChat.ts',
                  // Тестової панелі немає: вхід бачить перемикачі в типовому стані, без демо-сповіщень і машини часу.
                  '@/stores/testControls': './lib/prelaunch/noApi/testControls.ts',
                  // Оплата гостем (SPEC-17): картка пасу без входу, вікон і тостів; без ефірного відтворювача й вікон входу в пакеті.
                  '@/lib/pass/buyLinks': './lib/prelaunch/noApi/passBuyLinks.ts',
                  '@/components/pass/PassWindow': './lib/prelaunch/noApi/passWindow.ts',
                  '@/components/auth/AuthWindow': './lib/prelaunch/noApi/authWindow.ts',
                  // Сторінка країни мовного дерева: `/<мова>/country/<urlSlug>/` (графік, картки вибору країни).
                  '@/lib/live/countryHref': './lib/prelaunch/countryHref.ts',
                  // Пакет 3: каталог мовою сторінки (назви країн і міст у наявних компонентах сайту свята).
                  '@/lib/data/load': './lib/prelaunch/noApi/dataLoad.ts',
                  // Рейтингу (SPEC-19b) і трансляцій до 31 грудня немає: порожня дошка й каталог без джерел, без мережі.
                  '@/lib/api/hooks/rating': './lib/prelaunch/noApi/rating.ts',
                  '@/lib/api/hooks/live': './lib/prelaunch/noApi/live.ts',
                }
              : {}),
            ...(CATALOG_SOURCE === 'data'
              ? {}
              : {
                  '@/data/schedule.json': `./${CATALOG_DIR}/schedule.json`,
                  '@/data/countries.json': `./${CATALOG_DIR}/countries.json`,
                }),
          },
        },
      }
    : {}),
  ...(DEV_API_PROXY
    ? {
        rewrites: async () => [
          {
            source: '/api/:path*',
            destination: `http://127.0.0.1:${process.env.T2F_SERVER_PORT ?? '4000'}/api/:path*`,
          },
        ],
      }
    : {}),
  // Окрема тека збірки (демо — `out-demo`): статичний експорт пише туди, а не в `out`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

// A plain object when the catalog comes from data/; an async config only when this build fetches it from the server.
if (CATALOG_SOURCE === 'data' && API_MODE === 'http') console.log('catalog: data/ (T2F_CATALOG_URL not set)');

async function configWithServerCatalog(url: string): Promise<NextConfig> {
  // Fail closed (AC-68): no fallback to data/ when the server cannot be reached.
  try {
    const { version } = await fetchCatalogTo(CATALOG_DIR, url, CatalogResponseSchema);
    console.log(`catalog: ${new URL(url).origin}/api/catalog (version ${version})`); // N-3: no userinfo, no query
    return withNextIntl({ ...nextConfig, env: { ...nextConfig.env, NEXT_PUBLIC_CATALOG_VERSION: version } });
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}

export default CATALOG_SOURCE === 'data' ? withNextIntl(nextConfig) : () => configWithServerCatalog(CATALOG_SOURCE.url);
