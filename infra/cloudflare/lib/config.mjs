// @ts-check
// Єдине місце конфігурації інфраструктури Cloudflare: середовища, захищені хости, винятки шляхів.

/** Хости робочого домену: скрипт не змінює нічого, що їх стосується, без `--allow-main-domain`. */
export const MAIN_HOSTS = ['time2fest.com', 'www.time2fest.com', 'admin.time2fest.com', 'o.time2fest.com', 'rt.time2fest.com'];

/** Хост робочого сайту, на який рядок з `mainDomain: true` теж поширюється (Worker `t2f-prelaunch`, SPEC-17 AC-57). */
export const MAIN_SITE_HOST = 'time2fest.com';

/**
 * Єдиний реєстр шляхів, для яких край пропускає захист (Skip + конфіг-правило): рівень безпеки, перевірка
 * браузера (bic), керовані правила WAF, rate limit. Bot Fight Mode пропуском не обходиться — він має бути вимкнений
 * на зоні (`zone.bot_fight_mode: false` у бажаному стані; вмикає/вимикає оркестратор після «так» власника).
 * `envs` — 'all' або перелік середовищ; `sources` — якщо задано, виняток діє лише для цих адрес джерела;
 * `mainDomain` — виняток діє й на `MAIN_SITE_HOST` (такий рядок охороняє `--allow-main-domain`).
 * `method` — виняток лише для цього методу (вебхук Creem — лише POST, S17-10).
 * @type {{ path: string, envs: 'all' | string[], sources?: string[], mainDomain?: boolean, method?: string }[]}
 */
export const EXEMPT_PATHS = [
  // Вебхук Creem: фіксованих адрес відправника Creem не публікує — без умови на адресу; справжність — лише
  // підпис `creem-signature` на сервері (SPEC-17 AC-57, DR-8).
  { path: '/api/webhooks/creem', envs: 'all', mainDomain: true, method: 'POST' },
  // Лише хост тестового середовища і без умови на адресу: так виняток перевіряється наживо.
  { path: '/api/_test/edge-echo', envs: ['test'] },
];

/**
 * `test` і `rehearsal`; `plan`/`apply` завжди будують обидва разом (повний список фази).
 * `adminHost` — ім'я адмінки через той самий тунель, усі шляхи; відкривається лише за Access.
 * `realtimeHost` — публічне ім'я Centrifugo через той самий тунель (лише `/connection/…`, клієнтський порт
 * `realtimeService`); без блок-правила тунелю й з `security_level: off` (SPEC-06, cloudflare-notes §85).
 * @type {Record<string, { siteHost: string, tunnelHost: string, tunnelName: string, originService: string, adminHost?: string, realtimeHost?: string, realtimeService?: string, underAttack: boolean, mainDomain?: boolean }>}
 */
export const ENVS = {
  test: {
    siteHost: 'test.time2fest.com',
    tunnelHost: 'o-test.time2fest.com',
    tunnelName: 't2f-test',
    // Порт 4100 — слот 10 цього worktree (server/scripts/lib/worktree.mjs).
    originService: 'http://host.docker.internal:4100',
    underAttack: false,
  },
  rehearsal: {
    siteHost: 'rehearsal.time2fest.com',
    tunnelHost: 'o-rehearsal.time2fest.com',
    tunnelName: 't2f-rehearsal',
    // Джерело — служба `server` у мережі Compose вузла.
    originService: 'http://server:3000',
    adminHost: 'admin-rehearsal.time2fest.com',
    // Centrifugo вузла: клієнтський порт 8000 (API — внутрішній 9000, тунелю недосяжний за ingress).
    realtimeHost: 'rt-rehearsal.time2fest.com',
    realtimeService: 'http://centrifugo:8000',
    underAttack: false,
  },
  // Робоче середовище (перенесення time2fest.com на бекенд, «так» власника 2026-12-01): Compose `t2f-production`
  // на тому ж вузлі. Сайт — Worker `t2f-prelaunch` на `time2fest.com` (ORIGIN_URL = `https://o.time2fest.com`).
  // `mainDomain: true` — середовище входить у бажаний стан лише з `--allow-main-domain` (`envNamesFor`); без прапорця
  // його тунель і DNS не чіпаються, а правила, що його називають, guard не дасть змінити (усі його хости — у MAIN_HOSTS).
  // `adminHost` з'являється в DNS/ingress лише разом із застосунком Access (`--with-access`, крок 6).
  production: {
    siteHost: 'time2fest.com',
    tunnelHost: 'o.time2fest.com',
    tunnelName: 't2f-production',
    originService: 'http://server:3000',
    adminHost: 'admin.time2fest.com',
    // Realtime робочого середовища (SPEC-22b, згода власника 21.12): Centrifugo вузла production, клієнтський порт.
    realtimeHost: 'rt.time2fest.com',
    realtimeService: 'http://centrifugo:8000',
    underAttack: false,
    mainDomain: true,
  },
};

/**
 * Середовища бажаного стану: усі, крім робочого (`mainDomain`), яке додається лише з `--allow-main-domain`.
 * @param {boolean} allowMainDomain
 * @returns {string[]}
 */
export function envNamesFor(allowMainDomain) {
  return Object.keys(ENVS).filter((n) => allowMainDomain || !ENVS[n]?.mainDomain);
}

export const PHASE_CUSTOM = 'http_request_firewall_custom';
export const PHASE_CONFIG = 'http_config_settings';

export const REQUIRED_ENV = ['CLOUDFLARE_API_TOKEN_INFRA', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ZONE_ID'];

/** Дозволи токена `CLOUDFLARE_API_TOKEN_INFRA`. */
export const PERMISSIONS = [
  'Account · Cloudflare Tunnel · Edit',
  'Zone · DNS · Edit',
  'Zone · Zone WAF · Edit',
  'Zone · Config Rules · Edit',
  'Zone · Zone Settings · Read (Edit лише з --allow-zone-settings)',
  'Zone · Bot Management · Read',
  'Account · Access: Apps and Policies · Edit (лише з --with-access; Read — для перевірки позначки access-<env>.ok)',
  'Account · Access: Organizations, Identity Providers, and Groups · Edit (лише з --with-access: постачальник входу Google)',
];

/** Змінні OAuth-клієнта Google для постачальника входу Access (лише з `--with-access`). */
export const GOOGLE_IDP_ENV = { clientId: 'CF_ACCESS_GOOGLE_CLIENT_ID', clientSecret: 'CF_ACCESS_GOOGLE_CLIENT_SECRET' };

/** Середовища, для яких скрипт може створити чи оновити постачальника входу (об’єкт рівня акаунта). */
export const ACCESS_IDP_ENVS = ['rehearsal'];

/** Імена змінних, значення яких ніколи не потрапляють у вивід. */
export const SECRET_ENV_NAMES = [
  'CLOUDFLARE_API_TOKEN_INFRA',
  'CLOUDFLARE_API_TOKEN',
  'T2F_EDGE_SECRET',
  'TUNNEL_TOKEN',
  'T2F_OWNER_EMAILS',
  'CF_ACCESS_GOOGLE_CLIENT_ID',
  'CF_ACCESS_GOOGLE_CLIENT_SECRET',
];

/**
 * @param {string} envName
 * @returns {{ path: string, envs: 'all' | string[], sources?: string[], mainDomain?: boolean, method?: string }[]}
 */
export function exemptPathsFor(envName) {
  return EXEMPT_PATHS.filter((e) => e.envs === 'all' || e.envs.includes(envName));
}
