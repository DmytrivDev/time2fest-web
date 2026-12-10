# Spec: Окремі сторінки поясів і регіонів США — `/country/<urlSlug>/<слаг-поясу>/` 4 мовами для кожної країни з кількома поясами, 301 зі сторінки країни на основний пояс, вкладки-посилання, свої title/meta/canonical/hreflang/sitemap, 15 регіонів США, ключі наборів `ISO@zone@region`; чат, оплата й листи без змін
Spec ID: SPEC-24
Status: draft
Supersedes: none

## Джерела

- Рішення власника: `D:/Work/Pets/Time2Fest/docs/decision.md` — 2026-12-10 «SPEC-24: адреси сторінок поясів і основний пояс кожної країни» (адресу `/countries/` виправлено оркестратором на `/country/` 10.12), 2026-12-10 «Нові набори країн не публікуємо до SPEC-24», 2026-12-10 «Повні прогони тестів — на GitHub», 2026-11-25 «Окремі сторінки поясів… SPEC-24», 2026-11-25 «США: 15 регіонів у межах часових поясів», 2026-11-20 «Китай — один пояс» (набір `cn+6` знято, `dashboard/data/country-pipeline.json` `skipped`).
- Хвиля: `D:/Work/Pets/Time2Fest/specs/002-backend/waves.md` §10a (пункт «головна сторінка країни лишається» замінено рішенням 10.12).
- Аналіз: `D:/Work/Pets/Time2Fest/docs/site/us-regions-analysis.md` (ключ `US@utc-0500@new-england`, тека `US/utc-5/new-england/`, id черги `us-5-ne`).
- Сусіди: SPEC-25 (`docs/specs/SPEC-25-i18n.md`: адреси `/country/<urlSlug>/` 4 мовами, `fullSiteMeta`, `scripts/site/check.mjs`, job `i18n-e2e`), SPEC-22b (домен, robots, переадресації повного сайту на time2fest.com), SPEC-14 (штамп — за подією), SPEC-15/16 (кімнати `country:ISO`).
- Код (master `b563407b`):
  - маршрути: `app/(live)/country/[slug]/page.tsx:12-39`, `app/[locale]/country/[slug]/page.pl.tsx:14-55`;
  - SEO: `lib/prelaunch/seo.ts:74-130,209-243` (`countryMetadata`, `alternatesFor`), `lib/prelaunch/siteData.ts:80-110` (`countryIndexable`, `describedIsos`), `content/prelaunch/seo-meta.json` (лише за ISO);
  - вкладки: `components/country/CountryHeader.tsx:50-52,96-106,200-205,258-268` (кнопки `role=radio`), `components/prelaunch/CountryPage.tsx:52-106,143-145` (пояс у стані React), `components/country/FocusFromUrl.tsx:12-14`, `useCountryPlayer.ts:46-88,144`, `countryHelpers.ts:71`;
  - адреси: `lib/live/countryHref.ts:9-19` (`?e=`, `?zone=`, `&s=`), `lib/prelaunch/countryHref.ts:10-18` (заміна через `next.config.ts:113`), `lib/prelaunch/href.ts:33-34` (`countryPath`), `lib/map/model.ts:90,148,170`, `components/prelaunch/SiteProvider.tsx:27,80,90`, `components/stamp/Share.tsx:202`, `lib/notifications/demo.ts:9`;
  - сервер: `server/src/notifications/live.ts:85-88`, `server/src/notifications/reminderMail.ts:158`, `server/src/registries/subscribers.ts:155` (усі будують `/country/<каталожний slug>/…`);
  - переадресації й sitemap: `scripts/prelaunch/seo-files.mjs:27-36,43-70,104-140` (`_redirects` з `content/prelaunch/old-country-slugs.json`), `scripts/prelaunch/build.mjs:165-176`, `scripts/prelaunch/routes.mjs:26,45`, `scripts/prelaunch/check.mjs:247-255`, `workers/prelaunch/wrangler.json` (`html_handling: force-trailing-slash`), `vercel.json` (демо);
  - набори: `lib/prelaunch/kits.ts:9,61,76` (`unitKey`, `SCENES`, `sceneFile`), `data/prelaunch/content/{uk,en,es,fr}.json` (ключі `ISO` і `ISO@zone`, 27 поясних), `data/prelaunch/media.json` (`country:ISO@zone`), `content/prelaunch/scenes/index.json`;
  - каталог: `packages/contracts/src/catalog.ts:26-62`, `server/src/catalog/import.ts:24,95-113`, `server/src/domain/catalog/assemble.ts:68-97`;
  - конвеєр (поза git `web/`): `D:/Work/Pets/Time2Fest/dashboard/data/country-kits/_build/{queue,publish-plan,publish-apply,publish-payload}.mjs`;
  - CI: `.github/workflows/verify.yml` (jobs `verify`, `i18n-e2e`, `demo-unchanged`); e2e з поясами: `tests/e2e/i18n/country-zone.spec.ts:11-32`, `tests/e2e/us2-country.spec.ts:272,287-290`, `us10-schedule`, `us1-map`, `perf-sc001`, `i18n/{switcher,links}`.

## Рішення власника

- **В1.** (2026-12-10) Окремі сторінки поясів — для **всіх** країн із кількома поясами (у даних — 21 країна). Країна з одним поясом — адреса як зараз (`/country/japan/`). → AC-1, AC-2
- **В2.** (2026-12-10) Адреса сторінки поясу — `/country/<urlSlug>/<місто>/`, `<місто>` — головне місто поясу (`/country/australia/sydney/`); у США — за регіоном (`/country/united-states/new-york/`). → AC-1, AC-3, AC-4
- **В3.** (2026-12-10) `/country/<urlSlug>/` країни з кількома поясами — 301 на основний пояс. Основні: KI Тарава (UTC+12), FM Палікір/Понпеї (UTC+11), AU Сідней, RU Москва, CD Кіншаса, BR Ріо-де-Жанейро, US Нью-Йорк, PF Папеете/Таїті, PT Лісабон, ES Мадрид, ID Джакарта, CA Торонто, EC Кіто/Гуаякіль (UTC-5), CL Сантьяго, MX Мехіко; доповнення оркестратора: CN Пекін, GL Нуук, MN Улан-Батор, NZ Веллінгтон/Окленд (UTC+13), PG Порт-Морсбі, UM Мідвей. Збігається з `mainCityId` у `data/prelaunch/countries.json`. → AC-6
- **В4.** (2026-12-10) Посилання, що вели на країну з обраною вкладкою (картки, мапа, графік, пошук, sitemap, листи, сповіщення), ведуть на сторінку поясу; вкладки — у тому ж порядку, вкладка = посилання, активна = поточний пояс. → AC-10…AC-12, AC-17…AC-22
- **В5.** (2026-12-10) Старі адреси й старі параметри вкладки — 301 на нові. → AC-6…AC-9
- **В6.** (2026-11-25) США — 15 регіонів у межах поясів (склад — `decision.md` 25.11); розділені штати — за поясом більшості, на сторінці регіону — примітка про частину штату в сусідньому поясі. Канаду, Бразилію, Австралію не ділимо. → AC-4, AC-14
- **В7.** (2026-11-25) Сцени й описи нових регіонів — пізніше, за чергою наборів. → AC-15, AC-24
- **В8.** (2026-11-25, §10a) Чат — по країні (`country:ISO`); регіони окремих кімнат не мають. Оплата й листи (тексти, мова, товар Creem) не змінюються (бриф хвилі). → AC-25, AC-26
- **В9.** (2026-12-10) Нові набори на time2fest.com не публікуємо, доки SPEC-24 не злито; після злиття — публікація відразу на сторінки поясів. → AC-24
- **В10.** (2026-12-10) Повний прогін — на GitHub Actions; чого немає в CI — додати у `verify.yml`. → AC-28

## Рішення сесії (пропозиції; `[?]` — чекає власника)

- **[А1] Слаг поясу = id головного міста поясу в даних** (`isCountryMain`-місто країни в цьому поясі, `data/schedule.json`): латиниця, ASCII, однаковий для всіх мов, уже використовується як ключ. Окремо записується в даних (`data/prelaunch/countries.json`, поле `zones: { <zoneId>: { slug } }`), щоб перейменування міста в каталозі не міняло адресу. Повна таблиця — «Таблиця адрес» нижче. Винятки — питання П1. → AC-3
- **[А2] США: регіон — сторінка й одиниця набору, не нова подія** `[?]` (П5). Регіон описано в даних сайту (`data/prelaunch/regions.json`: `id`, `slug`, `zoneId`, `main`, штати, назви й форма «у …» 4 мовами, примітка про розділені штати); відлік, подія, трансляції, штамп і кімната — події поясу. Каталог, контракти, паспорт і розклад не змінюються. Головний регіон поясу — та сама сторінка, що й пояс. → AC-4, AC-14, AC-25
- **[А3] Вкладки.** У країні з кількома поясами вкладки — пояси (як зараз, той самий порядок за північчю), кожна — посилання `<a>` на сторінку поясу з `aria-current="page"` на активній; вигляд, розміри й `data-zone-option` не змінюються. У США під рядком країни — рядок посилань на регіони поточного поясу (наявний вигляд чипів «Того ж часу Новий рік зустрічають») `[?]` (П3). → AC-10…AC-13
- **[А4] Сторінка поясу/регіону без власного набору** використовує наявний запасний стан неголовного поясу (`CountryPage.tsx:71-106`): вбудована листівка країни (`hasPostcardScene`), без фото, розповідь і традиції країни під назвою країни; H1 — «Новий рік у <місті/регіоні>». Індексується лише сторінка, одиниця якої має власний набір (той самий критерій, що `countryIndexable`: тексти й meta 4 мовами, сцена, фото); інші — `noindex`, без hreflang, не в sitemap `[?]` (П4). → AC-15, AC-16
- **[А5] Title і meta сторінки поясу:** meta одиниці (`stories[ISO@zone(@region)].meta`), для основного поясу — meta країни (як зараз); без них — шаблон `prelaunch.meta.zone.*` 4 мовами з назвою міста/регіону й країни (нові ключі, переклад — як у SPEC-25 за глосарієм). Canonical — на себе; hreflang uk/en/es/fr + `x-default` = en. JSON-LD BreadcrumbList: Країни → країна (основний пояс) → пояс. → AC-14, AC-16
- **[А6] Параметри повного сайту:** `?zone=` зникає з усіх адрес; `?e=` і `&s=` лишаються на сторінці поясу для вибору міста/трансляції в межах поясу (Лос-Анджелес / Лас-Вегас, Сідней / Мельбурн). `countryHref(country, {eventId|zoneId|sourceId})` повертає адресу сторінки поясу події/поясу; без них — основний пояс (ніколи — адресу, що переадресовує). → AC-17, AC-18
- **[А7] Переадресації.** Передстартовий сайт (time2fest.com): рядки `_redirects` генерує `seo-files.mjs` — `/country/<urlSlug>` і `/country/<urlSlug>/` → основний пояс для 21 країни × 4 префікси (~168 рядків, статичні; ліміт Cloudflare 2000 статичних / 100 динамічних); старі слаги CMS (`old-country-slugs.json`) ведуть одразу на кінцеву сторінку без ланцюжка (`bougainville` → `/country/papua-new-guinea/bougainville/`, `easter-island` → `/country/chile/easter-island/`). Передстарт ніколи не мав `?zone=` в адресі — параметрів переводити не треба. Повний сайт (статичний експорт): `/country/<urlSlug>/index.html` країни з кількома поясами — запасна сторінка `noindex` з canonical на основний пояс, яка на клієнті переводить `?zone=`/`?e=`/`&s=` на сторінку поясу (`location.replace`); демо на Vercel — додатково `vercel.json` 301 для шляху без параметрів. Справжні 301 з параметрами на time2fest.com для повного сайту — разом із його розгортанням (SPEC-22b), тим самим генератором. → AC-6…AC-9
- **[А8] Сервер** будує адресу сторінки поясу спільною функцією `zonePagePath(urlSlug, zoneSlug)` з `@time2fest/rules`; каталог отримує додаткові необов'язкові поля `urlSlug` (країна) і `pageSlug` (пояс країни) — зміна контракту лише додаванням, імпорт ідемпотентний. Листи-нагадування, «почалось наживо», відповіді в чаті ведуть на сторінку поясу події (`?e=` лишається), текст листів не змінюється. → AC-20, AC-21, AC-26
- **[А9] Ключі наборів.** Пояс — як зараз (`ISO` для основного, `ISO@<zoneId>`); регіон США, що не є головним у поясі, — `US@<zoneId>@<regionId>`, тека `US/utc-5/<regionId>/`, id черги `us-5-<коротко>`; головні регіони зберігають наявні ключі (нічого опублікованого не ламається). `queue.mjs` додає 9 одиниць-регіонів, `publish-*.mjs` переносять тексти, meta, сцену й фото під ключ одиниці. → AC-23, AC-24
- **[А10] Перевірки в CI:** `scripts/prelaunch/check.mjs` і `scripts/site/check.mjs` перевіряють: кожна сторінка поясу є 4 мовами; кожна адреса країни з кількома поясами має 301 (передстарт) / запасну сторінку (повний сайт); жодне внутрішнє посилання не веде на адресу, що переадресовує; sitemap = індексовані сторінки. Нові e2e — у проєкті `i18n` job `i18n-e2e`; `demo-unchanged` порівнює з дозволеним списком змінених шляхів: сторінки країн із кількома поясами, sitemap, `_redirects` (П6, оркестратор 10.12). → AC-27, AC-28

## Таблиця адрес (пропозиція [А1], П1/П2)

Основний пояс — **жирним**; на нього веде 301 з `/country/<urlSlug>/`. Порядок — як вкладки (за північчю).

| Країна (`urlSlug`) | Пояси → слаг |
|---|---|
| kiribati | UTC+14 kiritimati · UTC+13 kanton · **UTC+12 tarawa** |
| new-zealand | UTC+13:45 chatham · **UTC+13 auckland** |
| russia | UTC+12 kamchatka · +11 magadan · +10 vladivostok · +9 yakutsk · +8 irkutsk · +7 novosibirsk · +6 omsk · +5 yekaterinburg · +4 samara · **+3 moscow** · +2 kaliningrad |
| australia | **UTC+11 sydney** · +10:30 adelaide · +10 brisbane · +9:30 darwin · +8:45 eucla · +8 perth |
| micronesia | **UTC+11 pohnpei** · +10 chuuk |
| papua-new-guinea | UTC+11 bougainville · **+10 port-moresby** |
| indonesia | UTC+9 jayapura · +8 makassar · **+7 jakarta** |
| china | **UTC+8 beijing** · +6 urumqi |
| mongolia | **UTC+8 ulaanbaatar** · +7 hovd |
| dr-congo | UTC+2 lubumbashi · **+1 kinshasa** |
| spain | **UTC+1 madrid** · 0 canary-islands (id `canary`) |
| portugal | **UTC 0 lisbon** · −1 azores |
| greenland | UTC 0 danmarkshavn · **−2 nuuk** · −4 thule |
| brazil | UTC−2 fernando-de-noronha · **−3 rio-de-janeiro** · −4 manaus · −5 rio-branco |
| chile | **UTC−3 santiago** · −5 easter-island (id `easter`) |
| canada | UTC−3:30 st-johns · −4 halifax · **−5 toronto** · −6 edmonton · −7 vancouver |
| united-states | див. регіони нижче |
| mexico | UTC−5 cancun · **−6 mexico-city** · −7 mazatlan · −8 tijuana |
| ecuador | **UTC−5 guayaquil** · −6 galapagos |
| french-polynesia | UTC−9 gambier · −9:30 marquesas · **−10 tahiti** |
| us-outlying-islands | **UTC−11 midway** · −12 baker-island |

США (`united-states`), варіант А П2 — слаг за назвою регіону; головний регіон поясу — перший у рядку:

| Пояс | Регіони → слаг |
|---|---|
| UTC−5 | **new-york** (NY, NJ; основний для країни) · new-england · capital-region · southeast · great-lakes |
| UTC−6 | chicago (IL, WI, MN) · texas · deep-south · great-plains |
| UTC−7 | rocky-mountains · desert-southwest |
| UTC−8 | california-nevada · pacific-northwest |
| UTC−9 | alaska |
| UTC−10 | hawaii |

Разом сторінок поясів/регіонів: 64 пояси 20 країн + 15 регіонів США = 79 сторінок × 4 мови = 316; переадресацій країн — 21 × 4 префікси × 2 форми = 168 рядків.

## Problem and user

Людина шукає «New Year's Eve Perth» чи «Нова рік Техас» і має потрапити на сторінку саме цього міста чи регіону зі своїм часом півночі, сценою й текстами. Зараз країна з кількома поясами — одна сторінка з вкладками на клієнті (`CountryPage.tsx:52`, `useState`), пояс не видно в адресі, у пошуку індексується лише основний пояс, а 27 готових поясних наборів (`data/prelaunch/content/*.json`, ключі `ISO@zone`) пошуку не видно. Затверджені набори Росії тощо чекають на ці сторінки (В9).

## Goals / Non-goals

**Goals**
- Сторінка на кожен пояс країни з кількома поясами й на кожен регіон США — 4 мовами, у передстартовій збірці й у збірках повного сайту (робоча, тестова, інтеграційна, демо).
- 301 зі сторінки країни на основний пояс і зі старих адрес; жодного внутрішнього посилання на адресу, що переадресовує.
- Свої title, meta, canonical, hreflang, sitemap для сторінок з набором.
- Ключі й конвеєр наборів для регіонів США.

**Non-goals**
- Нові сцени, фото й тексти регіонів (В7); нові події, штампи, трансляції чи міста в каталозі (П5, якщо власник не скаже інакше).
- Окремі кімнати чату; зміни оплати, Creem, текстів і мови листів (В8).
- Розгортання повного сайту на time2fest.com і 301 з параметрами там (SPEC-22b); публікація наборів (після злиття, В9).
- Зміна сторінок країн з одним поясом, `/countries/` (включно з фільтром `?zone=` списку), адрес інших сторінок.

## User stories

- **US-1.** Як відвідувач із пошуку, я відкриваю `/country/australia/perth/` і бачу Перт: його північ, сцену й тексти поясу, вкладку «Перт» активною.
- **US-2.** Як відвідувач, я клікаю іншу вкладку — і переходжу на адресу того поясу, яку можна скопіювати й поділитись.
- **US-3.** Як відвідувач зі старим посиланням `/country/australia/` чи `/uk/country/bougainville/`, я отримую 301 на правильну сторінку поясу.
- **US-4.** Як відвідувач зі США, я відкриваю сторінку свого регіону (`/country/united-states/texas/`) і бачу примітку, якщо частина штату в сусідньому поясі.
- **US-5.** Як користувач повного сайту, я переходжу з мапи, графіка, паспорта, рейтингу, сповіщення чи листа на сторінку поясу потрібної події.
- **US-6.** Як пошуковик, я бачу на кожній сторінці поясу з набором власні title/description, canonical, hreflang і знаходжу її в sitemap.
- **US-7.** Як конвеєр наборів, я можу зробити й опублікувати набір регіону США під власним ключем.

## Acceptance criteria (EARS)

### Адреси й сторінки (В1, В2, [А1], [А2])

- **AC-1.** The site shall generate a zone page `/<prefix>country/<urlSlug>/<zoneSlug>/` for every zone of every country with more than one zone in `data/schedule.json`, in uk, en, es and fr (en without prefix), in the prelaunch build and in every full-site build.
- **AC-2.** The site shall keep the page `/country/<urlSlug>/` of every single-zone country unchanged (path, content, meta).
- **AC-3.** The zone slug shall come from the per-zone `slug` in `data/prelaunch/countries.json`, be `[a-z0-9-]+`, equal for all locales, and unique within its country; a unit test shall fail the build when a multi-zone country lacks a slug for one of its zones.
- **AC-4.** The site shall generate a page `/<prefix>country/united-states/<regionSlug>/` for each of the 15 US regions; the main region of each zone shall be served at the zone page itself (one URL per zone-main region).
- **AC-5.** When a path names an unknown zone or region slug, the site shall return the 404 page (static params only, `dynamicParams = false`).

### Переадресації (В3, В5, [А7])

- **AC-6.** When `/<prefix>country/<urlSlug>` or `/<prefix>country/<urlSlug>/` of a multi-zone country is requested on the prelaunch site, the edge shall answer 301 to the main-zone page of the same locale (`_redirects`).
- **AC-7.** When an old CMS slug that maps to a non-main zone is requested (`bougainville`, `easter-island`, and every entry of `old-country-slugs.json` for a multi-zone country), the edge shall answer one 301 to the final zone page (no chain).
- **AC-8.** When a full-site build serves `/country/<urlSlug>/` of a multi-zone country with `?zone=<id>`, `?e=<eventId>` (optionally `&s=`) or nothing, the page shall replace the location with the matching zone page (keeping `e` and `s`), carry `noindex` and canonical to the main zone page; the demo (`vercel.json`) shall answer 301 for the bare path.
- **AC-9.** When a zone page receives `?e=` of an event in another zone, the page shall replace the location with that event's zone page.

### Вкладки ([А3])

- **AC-10.** The zone tabs (desktop chips and phone sheet) shall be links to the zone pages, in the current order, with `aria-current="page"` on the current zone and unchanged look and `data-zone-option` hooks.
- **AC-11.** When the visitor selects another tab, the browser shall navigate to that zone page (client navigation, URL changes).
- **AC-12.** The language switcher on a zone page shall lead to the same zone page in the other locale.
- **AC-13.** Where the country is the United States, the zone page shall show links to the regions of the current zone (existing chip/link style), with the current region marked `aria-current="page"` (subject to П3).

### Вміст і SEO ([А4], [А5], В6)

- **AC-14.** A zone page shall show heading, scene, stories, FAQ midnight time and neighbours of its own zone (region: region name in the heading and, for a split state, the note «частина штату <X> — у поясі UTC±N» in 4 locales built from region data).
- **AC-15.** Where a zone or region unit has no own kit, the page shall render the existing fallback of a non-main zone (country postcard, no photo, country story under the country name).
- **AC-16.** Where a unit has its own kit in every locale (texts, meta, scene, photo), its page shall be indexable with own title/description, self canonical, hreflang uk/en/es/fr + x-default and an entry in `sitemap.xml`; otherwise the page shall be `noindex`, without hreflang and outside the sitemap. The main-zone page shall inherit the country's current indexability and meta.

### Посилання (В4, [А6], [А8])

- **AC-17.** `countryHref` (both modules) shall return the zone page for `{eventId}`, `{zoneId}` and `{eventId, sourceId}` (keeping `?e=`/`&s=` in the full site) and the main-zone page with no argument, and shall never return `?zone=`.
- **AC-18.** Every internal link in the built output (cards, map, home, search, schedule / «Мій графік», passport, rating, TV, room, share links, neighbours, breadcrumbs, demo notifications) shall point to a non-redirecting URL; the build check shall fail otherwise.
- **AC-19.** The sitemap shall list indexable zone pages and no multi-zone country base URL.
- **AC-20.** Live-start and reminder emails and in-site notifications shall link to the zone page of the event (`?e=` kept); chat-reply notifications shall link to the main-zone page; email copy and language shall be unchanged.
- **AC-21.** The catalog contract shall gain optional `urlSlug` (country) and `pageSlug` (country zone) fields only by addition; `import` shall stay idempotent and the contract-surface check green.
- **AC-22.** `components/stamp/Share.tsx` shall share the zone page of the stamp's event.

### Набори ([А9], В7, В9)

- **AC-23.** `unitKey` shall support `ISO@zoneId@regionId`; scenes, media (`country:<unitKey>`) and stories shall resolve by unit key, falling back as in AC-15; existing keys shall keep resolving to the same content.
- **AC-24.** `queue.mjs` shall list 9 new US region units (`US/utc-N/<regionId>/`); `publish-plan/apply/payload.mjs` shall write content, meta, scenes and media under the region unit key; a dry-run publish of an existing kit shall produce byte-identical output to master.

### Без змін (В8)

- **AC-25.** Chat rooms, presence, stamps and events shall stay per country/event (`country:ISO`); a region page shall open the same room as its country.
- **AC-26.** Checkout, Creem product, pass page and email templates shall be unchanged (diff limited to link paths).

### CI (В10, [А10])

- **AC-27.** `scripts/prelaunch/check.mjs` and `scripts/site/check.mjs` shall verify AC-1, AC-6, AC-8 (fallback page), AC-16, AC-18 and AC-19 on the built output.
- **AC-28.** The workflow shall run the new e2e (`tests/e2e/i18n/zone-pages.spec.ts`: tabs as links, `aria-current`, language switch, fallback redirect, US regions) in job `i18n-e2e`; existing e2e using `?zone=` shall be moved to zone URLs.

## Edge cases

- **EC-1.** Два міста в одному поясі (Сідней + Мельбурн, Лос-Анджелес + Лас-Вегас): одна сторінка поясу, вибір міста — `?e=` як зараз.
- **EC-2.** Пояс без набору й без запланованого святкування (Евкла, Денмарксхавн, Бейкер): сторінка є, `noindex`.
- **EC-3.** Китай: набір `cn+6` знято (20.11), але пояс є в даних і вкладкою — сторінка `urumqi` є, `noindex`.
- **EC-4.** Адреса без кінцевої риски — `force-trailing-slash` краю / 301 `_redirects` в обох формах.
- **EC-5.** Регістр і закодовані символи у старих слагах — як у наявному генераторі (`seo-files.mjs`).
- **EC-6.** Префікс `/en/…` — наявне правило `/en/* /:splat` дає один додатковий перехід; для країн з кількома поясами генеруються прямі рядки `/en/country/<slug>/` → кінцева сторінка.
- **EC-7.** Посилання з адресою країни, збережене в чужих листах/закладках з `?zone=` на time2fest.com, — передстарт ігнорує рядок запиту: 301 на основний пояс (параметр губиться; передстарт `?zone=` ніколи не видавав).
- **EC-8.** Регіон США, межа якого ріже штат: примітка — лише на сторінці регіону, до якого віднесено штат.

## Non-functional requirements

- **NFR-1.** Розмір `_redirects` ≤ 2000 статичних і ≤ 100 динамічних правил (перевіряє `check.mjs`).
- **NFR-2.** Збірка передстарту: +≈ 316 сторінок; час збірки в CI не більше ніж +50 % до master.
- **NFR-3.** Українські й наявні сторінки країн з одним поясом — без змін розкладки (layout-fidelity ≤ 0,1 %).

## Module interactions

`data/prelaunch/countries.json` (слаги поясів) і `regions.json` → `lib/prelaunch` (маршрути, SEO, `countryHref`), `lib/live/countryHref` → усі збудовані посилання; `@time2fest/rules` `zonePagePath` → сервер (листи, сповіщення) і сайт; `seo-files.mjs` → `_redirects`, sitemap; каталог (`urlSlug`, `pageSlug`) → сервер. Конвеєр (`dashboard/…/_build`) → `data/prelaunch/content`, `media.json`, `scenes` за ключем одиниці.

## Inputs and provenance

Слаги — з id міст у `data/schedule.json` (власні дані проєкту); склад регіонів — рішення власника 25.11; назви регіонів en/es/fr — агентний переклад за глосарієм із незалежною перевіркою (як SPEC-25 В7). Фото й тексти не створюються.

## Untrusted inputs

Параметри `e`, `s`, `zone` з адреси: лише значення з даних (id події/поясу) приймаються, інше ігнорується; на сторінку не виводяться.

## Docs patch

- `docs/site/country.md` і `docs/site/prelaunch-countries.md` — сторінки поясів, вкладки-посилання, регіони США.
- `docs/site/prelaunch-edge.md` — нові 301.
- `docs/site/us-regions-analysis.md` — статус «зроблено», адреси.
- `docs/site/country-kit.md` §6д і `country-kit-handoff.md` — ключ `ISO@zone@region`, теки регіонів.
- `specs/002-backend/waves.md` §10a — статус; `web/docs/specs/README.md` — рядок SPEC-24; запис для `docs/process.md`.

## Open questions (до власника)

- **П1. Слаги, де місто в даних і назване власником різні.** Мікронезія: `pohnpei` (у даних; Палікір — столиця на острові Понпеї); Нова Зеландія: `auckland` (у даних), а не `wellington`; Еквадор: `guayaquil`, а не `quito`; Французька Полінезія: `tahiti`, а не `papeete`. Пропоную брати місто, яке вже показує сторінка (сцена, тексти, вкладка). Також прошу підтвердити два читабельні слаги замість id: `canary-islands` (а не `canary`), `easter-island` (а не `easter`). Решта таблиці — id міст як є.
- **П2. Слаги регіонів США:** (А, раджу) за назвою регіону: `new-york`, `new-england`, `capital-region`, `southeast`, `great-lakes`, `chicago`, `texas`, `deep-south`, `great-plains`, `rocky-mountains`, `desert-southwest`, `california-nevada`, `pacific-northwest`, `alaska`, `hawaii`; (Б) за головним містом: `new-york`, `boston`, `washington`, `atlanta`, `detroit`, `chicago`, `houston`, `nashville`, `kansas-city`, `denver`, `phoenix`, `los-angeles`, `seattle`, `anchorage`, `honolulu`.
- **П3. Вкладки США:** (А, раджу) 6 вкладок-поясів, як зараз, і під ними рядок посилань на регіони поточного поясу; (Б) 15 вкладок-регіонів одним рядком.
- **П4. Сторінки без власного набору** (9 регіонів США, 10 поясів Росії, Урумчі, Евкла тощо): (А, раджу) сторінка є, із запасним вмістом країни, але `noindex` і поза sitemap, доки не опубліковано її набір; (Б) індексувати одразу (ризик: однаковий текст на багатьох сторінках).
- **П5. Регіони США — лише сторінки чи також нові події** (свої штампи в паспорті, точки на мапі, місця для трансляцій): (А, раджу) у цій хвилі лише сторінки й одиниці наборів; події — окремо, коли будуть набори; (Б) одразу 9 нових міст-подій у каталозі.
- **П6 — вирішено оркестратором 2026-12-10:** `demo-unchanged` на гілці порівнює демо з дозволеним списком змінених шляхів (сторінки країн із кількома поясами, `sitemap`, `_redirects`); усе інше має збігатися.
