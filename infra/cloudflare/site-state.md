# Стан сайту: `prefest` ↔ `festive`

Рішення власника 2026-12-22. time2fest.com — один сайт з одним пакетом статики й станом:

- `prefest` — передстартовий сайт, як зараз (типово);
- `festive` — той самий сайт плюс живі функції.

Стан лежить у Workers KV (`SITE_STATE`, ключ `state`) і перемикається **однією командою** туди й назад. Часом він не
перемикається ніколи. Команда **не створює нової версії Worker-а**: ні `wrangler deploy`, ні `versions deploy`, ні
`secret put` — лише запис одного ключа KV. Сервер застосунку (DigitalOcean) для цього не потрібен.

Як це працює — `workers/edge/src/siteState.ts` (Worker), `scripts/site/package-states.mjs` (пакет),
`lib/site/stateWatcher.ts` (відкриті вкладки).

## Команди

Ключ — у змінній `CLOUDFLARE_API_TOKEN` (право Workers KV Storage: Edit), рахунок — `CLOUDFLARE_ACCOUNT_ID`
(`e39d1720eb4bf4e31999f4fa85b45fe9`, не секрет). Запуск з `workers/edge`; `--remote` обов'язковий (wrangler 4 без нього
пише в локальний KV).

Прочитати:

```
cd D:\Work\Pets\Time2Fest\web\workers\edge
npx wrangler kv key get state --binding SITE_STATE --env production --remote --text
```

Увімкнути свято:

```
cd D:\Work\Pets\Time2Fest\web\workers\edge
npx wrangler kv key put state festive --binding SITE_STATE --env production --remote
```

Повернути передстарт:

```
cd D:\Work\Pets\Time2Fest\web\workers\edge
npx wrangler kv key put state prefest --binding SITE_STATE --env production --remote
```

Для дзеркала — `--env rehearsal` замість `--env production`.

Те саме обгорткою (перевіряє id простору у `wrangler.json`, для production питає «так», друкує стан до й після; значень
ключа не друкує):

```
cd D:\Work\Pets\Time2Fest\web
powershell -ExecutionPolicy Bypass -File .\infra\cloudflare\site-state.ps1 -Env production -State get
powershell -ExecutionPolicy Bypass -File .\infra\cloudflare\site-state.ps1 -Env production -State festive
powershell -ExecutionPolicy Bypass -File .\infra\cloudflare\site-state.ps1 -Env production -State prefest
```

## Перевірка стану ззовні

Після перемикання (і після кожного викладення пакета) — чи кожна адреса з `sitemap.xml` (усі мови) та її батьківські адреси
(базові сторінки багатопоясних країн у sitemap не входять) віддають сторінку потрібного стану; не більше 4 запитів разом:

```
cd D:\Work\Pets\Time2Fest\web
node scripts/site/state-check.mjs https://rehearsal.time2fest.com festive --also /about/,/uk/about/,/es/about/,/fr/about/
```

Ознаки в розмітці без `<script>`: передстарт — `data-locale-status` на `<html>`; святковий стан — `data-header-dock` /
`data-footer-live` / `data-live-announcer`. Код виходу 1 і список — є розбіжності.

Чому `_redirects` не копіюються під `/__fest`: ASSETS застосовує `_redirects` раніше за файли, тож правило передстарту
`/country/australia/ → …/sydney/` під `/__fest` затуляло святкову базову сторінку країни (2026-12-22). А запит Worker-а
до ASSETS іде з `redirect: 'manual'`: з типовим `follow` прив'язка сама йде за переадресацією й віддає 200 з чужим тілом.
`package-states.mjs` не збирає пакет, якщо правило затуляє сторінку `/__fest/` чи сторінку передстарту, або сторінка
передстарту не має святкової пари (крім `PREFEST_ONLY_PAGES`).

## Скільки чекати

Числа з документації Cloudflare (перевірено 2026-12-22):

| Крок | Час |
|---|---|
| KV: запис видно в інших вузлах | до ~60 с («60 seconds or more»), бо вузол тримає прочитане `cacheTtl` секунд; читаємо з `cacheTtl: 60` (мінімум KV — 30) |
| Worker: пам'ять ізоляту | до 10 с (`MEMO_MS`), щоб не читати KV на кожну сторінку |
| **Нові сторінки** | **≈ до 70 с** |
| Відкрита вкладка: опитування `/api/state` | до 60 с (або одразу, коли вкладка знову стає видимою) |
| Відкрита вкладка: випадкова затримка | 0–120 с (щоб усі вкладки не прийшли разом) |
| **Відкриті вкладки** | **≈ до 4 хв**; довше, лише поки людина друкує, платить чи входить — тоді вкладка чекає |

Якщо потрібно швидше: `KV_CACHE_TTL` у `siteState.ts` можна зменшити до 30 (це зміна Worker-а, тобто нова версія — робити
заздалегідь, не в момент перемикання).

Обмеження KV (Workers Paid): 1 запис у секунду в той самий ключ (частіше — 429); читання — 10 млн/міс у плані, далі
$0,50 за мільйон; записи — 1 млн/міс у плані, далі $5 за мільйон.

## Що бачить відвідувач

- Нові запити отримують сторінки нового стану (HTML і дані RSC). HTML і RSC з краю мають `Cache-Control: no-cache` —
  браузер завжди перепитує.
- Відкрита вкладка сама перезавантажується один раз (не під час оплати, входу, відкритого вікна чи незбереженого
  тексту). Вхід, графік, пас і згода на cookies — у cookies сервера й localStorage (`t2f:guest:v1`, `t2f:auth:v1`) того
  самого домену, тож після перезавантаження лишаються.
- Якщо KV не читається: сторінки йдуть в останньому відомому стані ізоляту (без нього — `prefest`), а `/api/state` дає
  503 — відкриті вкладки лишаються, де є.

## Відкат

1. Звичайний: команда «Повернути передстарт» вище — та сама дія у зворотний бік, без нової версії.
2. Аварійний (зламано сам Worker чи пакет): попередня версія Worker-а —
   `npx wrangler rollback --env production` або `npx wrangler versions deploy <id попередньої версії>@100% --env production`
   з `workers/edge`. Це єдиний випадок, коли міняється версія.

## Викладання

Правило власника: дзеркало `rehearsal.time2fest.com` і time2fest.com отримують **той самий пакет** — один коміт, одна
збірка, однакові хеші файлів. Одна команда (з `web/`, ключ — у змінній `CLOUDFLARE_API_TOKEN`):

```
cd D:\Work\Pets\Time2Fest\web
pnpm deploy:site --dry-run
pnpm deploy:site
```

Що робить `scripts/site/deploy-site.mjs`:

1. Перевіряє, що коміт є на `origin/master`, а відстежувані файли без незакомічених змін.
2. Збирає пакет **один раз** (`build-package.mjs` → `out-package/`, разом із `/package-id.json`) або бере готовий:
   `--package <тека>` (наприклад, артефакти CI `site-shared`, `site-en`, `site-uk`, `site-es-fr`, завантажені в одну теку).
   Посвідчення перераховується; пакет іншого коміту чи змінений після пакування — відмова.
3. `wrangler deploy --env rehearsal … --tag full-site` — двома кроками (нижче, «Два кроки на кожен хост»).
4. Перевіряє дзеркало: `/`, `/uk/`, сторінку країни, `/pass/` (200 і вставка хоста `rehearsal`), `/api/state`,
   `/package-id.json` = локальний хеш. До 12 спроб через 5 с.
5. Лише якщо 4 пройшов: запобіжник (той самий хеш на дзеркалі й у теці, пакет не з «брудного» дерева, немає
   `workers/prelaunch/MORATORIUM`, тримач time2fest.com — сам `t2f-prelaunch`; потрібна `CLOUDFLARE_ZONE_ID`), далі
   `wrangler deploy --env production --assets <пакет> --tag full-site` і перевірка `https://time2fest.com/package-id.json`.
   Мітка `full-site` тримає запобіжник старого викладання передстарту (`workers/prelaunch/scripts/fullSiteGuard.mjs`).
6. Друкує коміт і хеш на обох адресах.

Прапорці: `--rehearsal-only` (пробний запуск, лише дзеркало), `--allow-branch` (коміт не з master — лише разом із
`--rehearsal-only`), `--dry-run` (план, теки обох кроків і `wrangler deploy --dry-run` на кожну; нічого не викладає),
`--take-domain-from <тримач>` (як у `workers/edge/scripts/deploy.mjs`).
Режиму «лише production» немає. Стан сайту (KV) команда **не чіпає**. Аварійний відкат — `wrangler rollback`
(розділ «Відкат»).

**З GitHub Actions** (рішення власника 2026-12-23; «лише з ноутбука» скасовано): `.github/workflows/deploy-site.yml`.

```
gh workflow run deploy-site.yml --ref <гілка> -f new_run_id=<прогін verify.yml> -f target=rehearsal -f dry_run=true
gh workflow run deploy-site.yml --ref master -f new_run_id=<прогін> -f target=production -f dry_run=true -f confirm="deploy time2fest.com <прогін>"
```

- Нова збірка — артефакти `new_run_id` (дзеркало: зелений prod-seo; production: зелені всі jobs і підтвердження
  `deploy time2fest.com <new_run_id>`; дзеркало вже має віддавати цей пакет — `--production-only`).
- Жива збірка — її **запис** (`record.json` з `files`, `carried` і `assets`: хеш ассета wrangler і розмір кожного файлу),
  не байти: з артефакту `deploy-watch` останнього успішного викладання того хоста; для time2fest.com, поки там передстартова
  збірка, — `infra/cloudflare/live/production-prelaunch.json` (зроблено з `funnel-counter/out-prelaunch` командою
  `node scripts/site/live-record.mjs --make <тека> --env production --worker-commit c80e3959…`; код Worker-а кроку 1 —
  t2f-prelaunch @ c80e3959). Запис звіряється: хеш пакета з `files`, `/package-id.json` хоста, кожен `/_next/static` зі
  сторінок `/` і `/uk/` — sha256 і хеш ассета. Файли живої збірки на раннері — заглушки справжнього розміру без байтів
  (без прав читання); wrangler отримує їхні хеші з запису й завантажує лише те, чого Cloudflare не має. Якщо Cloudflare
  попросить заглушку, `wrangler-hash-hook.cjs` зупиняє крок до першого завантаження. Заглушки — лише в кроці 1: перенесені
  в крок 2 файли `/_next/static` живої збірки завантажуються з хоста паралельно й звіряються з записом (розмір, sha256, хеш
  ассета); розбіжність чи не 200 — відмова до будь-якого викладання, а перед wrangler кроку 2 код перевіряє, що в теці
  немає жодної заглушки.
- **Файли, які wrangler читає сам** (run 51443869889, 2026-12-23: заглушка `_redirects` з правами 000 у кроці 1 — EACCES,
  нічого не викладено): `_redirects`, `_headers` (wrangler 4.149 `resolveAssetOptions`, вміст іде в метадані версії Worker-а,
  і в `--dry-run` теж) і `.assetsignore` (`createAssetsIgnoreFunction`). Запис несе їхні справжні байти (`wranglerReads`,
  base64); тека з запису кладе їх справжніми, звіривши розмір, sha256 і хеш ассета з записом (розбіжність — відмова).
  Запис без байтів (старші за 2026-12-23) рятує лише такий самий файл нової збірки (перев'язування); інакше перед будь-яким
  wrangler — відмова (`wranglerReadsProblems`). Байти для передстартового запису дописано з тієї самої теки:
  `node scripts/site/live-record.mjs --add-wrangler-reads <запис> --from <тека збірки> --env production`.
- `dry_run=true` робить усе, крім викладання: код Worker-а кожного кроку (git archive), теки обох кроків, перенесені байти
  (GET), перевірку файлів, які wrangler читає сам, і `wrangler deploy --dry-run` на кожну теку з тим самим кодом, конфігом
  і хуком хешів, без ключа Cloudflare. Теки — у `out-dry-run-*` поруч із пакетом (жорсткі посилання), прибираються.
- Немає придатного запису — для дзеркала
  повна жива збірка з `previous_run_id`, для production — відмова.
- Ставиться лише wrangler (скрипти викладання — на вбудованих модулях Node; Worker-и не мають npm-залежностей у бандлі),
  і без нового розв'язання версій: `scripts/site/deploy-tools/pnpm-lock.yaml` (вирізаний із `pnpm-lock.yaml` репозиторію),
  `pnpm install --frozen-lockfile --ignore-scripts`. Скрипти встановлення не потрібні: esbuild і workerd приходять
  пакетами своєї платформи. Нова версія wrangler у корені — оновити й цей lockfile (`tests/unit/site/deploy-tools.test.ts`).
- Сторож `deploy-watch` позначає сторінку package-id збірки, де є всі її шматки (`--builds <запис живої>,out-new`).
- Ключ — `CLOUDFLARE_API_TOKEN` (середовище `site-deploy`); ще потрібні `CLOUDFLARE_ACCOUNT_ID` і, для production,
  `CLOUDFLARE_ZONE_ID` (не секрет: типове значення зони time2fest.com стоїть у workflow, змінна середовища його перекриває). KV не читається й не пишеться: стан prefest не змінюється.

Ноутбук і далі може викладати: перед кроками він звіряє `/package-id.json` хоста із записом `out-deploy/<env>/`; якщо хост
отримав іншу збірку (з GitHub), відмова з підказкою `--previous-<env> <тека збірки, яку віддає хост>`.

Пакет з артефактів CI, коли місця мало (`scripts/site/fetch-package.mjs`): чотири артефакти verify.yml (`site-shared`,
`site-en`, `site-uk`, `site-es-fr`) по одному — zip → розпакування в нову теку → файли, однакові (sha256) з тим самим
шляхом старої збірки, стають жорсткими посиланнями НА стару збірку → zip видаляється. Перед стартом і перед кожною
частиною — вільне ≥ розпакована частина (за старою збіркою) + zip + 2 ГБ, інакше зупинка й прибирання створеного.

```
cd D:\Work\Pets\Time2Fest\web
node scripts/site/fetch-package.mjs --run <id запуску verify> --out out-package-<коміт> --dedupe-against <стара збірка> --dry-run
node scripts/site/fetch-package.mjs --run <id запуску verify> --out out-package-<коміт> --dedupe-against <стара збірка>
```

### Два кроки на кожен хост (2026-12-23)

Поки нова версія Worker-а розходиться по вузлах краю, HTML і `/_next/static` приходять з різних збірок в обидва боки
(14:04, дзеркало: 404 на старих і нових шматках, сторінка без стилів). Тому кроки 3 і 5 — двома версіями
(`scripts/site/deploy-steps.mjs`):

1. **Крок 1** — жива збірка хоста + нові файли `/_next/static` нової збірки (лише імена, яких ще немає). HTML старий.
   Далі вибірку нових шматків (усі `.css`, шматки `/` і `/uk/`, до 40 файлів) запитуємо, доки всі 200 тричі поспіль
   (кожні 5 с, не довше 180 с) і ще 60 с на інші вузли. Тайм-аут — помилка, кроку 2 немає.
2. **Крок 2** — нова збірка + власні `/_next/static` попередньої збірки (не ті, що вона сама переносила). Далі — перевірка
   як раніше і вибірка старих шматків (200).

`package-id.json` описує лише власну збірку; перенесені файли — у `/package-carried.json` (`{packageId, carried: [{path,
sha256, fromPackageId}]}`), обидва файли в хеш не входять. Той самий шлях з іншим вмістом у двох збірках — відмова.
Ліміт Workers Paid — 100 000 файлів на версію, 25 MiB на файл; пакет — ~21 500 файлів, з них 598 у `/_next/static`.

Жива збірка хоста — `out-deploy/<env>/live/` (жорсткі посилання на файли пакета) і `out-deploy/<env>/record.json`;
перед кожним викладанням тека перераховується й звіряється із записом. Першого разу записів немає:

```
cd D:\Work\Pets\Time2Fest\web
pnpm deploy:site --package <новий пакет> --rehearsal-only --previous-rehearsal <тека, яку віддає дзеркало>
pnpm deploy:site --package <новий пакет> --previous-production <out-prelaunch, який віддає time2fest.com> --previous-worker-commit <коміт t2f-prelaunch>
```

Крок 1 іде на ЖИВОМУ коді Worker-а (`workerCommit` у записі): якщо код (`workers/edge`, `workers/prelaunch`,
`packages/contracts/src`, `lib`) між живим комітом і HEAD однаковий — з робочої копії, інакше — `git archive <живий
коміт>` у `out-deploy/worker-code/` (голі залежності бандла копіюються, без посилань на node_modules), wrangler звідти.
Передстартова збірка коміту не має — його дає `--previous-worker-commit` (останнє викладання t2f-prelaunch — у
`docs/services/cloudflare.md`). Кожен крок пишеться в `history` запису: вид Worker-а, коміт коду, звідки код.
`--dry-run` друкує план обох хостів і проходить підготовку справжнього запуску (лише GET; git archive, теки кроків і
`wrangler deploy --dry-run` без ключа — у тимчасовій `out-dry-run-*`, яка прибирається), нічого не викладає й не змінює
`out-deploy/`.

Кожен файл читається з диска один раз (2026-12-23): `scripts/site/hash-store.mjs` з одного читання рахує sha256
(посвідчення) і хеш ассета wrangler, паралельно, і пам'ятає їх за (том, file id, розмір, mtime) у
`~/.t2f/asset-hashes.json` (або `T2F_HASH_STORE`). `fetch-package.mjs` хешує файли під час розпакування; жорсткі посилання
(жива тека, теки кроків) — той самий файл, повторно не читаються. Wrangler отримує готові хеші через
`scripts/site/wrangler-hash-hook.cjs` (`NODE_OPTIONS=--require`, `T2F_ASSET_HASHES`): перші 3 звіряються читанням, файл зі
зміненим розміром чи mtime wrangler рахує сам. Перевірки (посвідчення, запис, колізії) лишаються, але для вже хешованого
файлу спираються на незмінні (file id, розмір, mtime), а не на повторне читання байтів. `--dry-run` сховище лише читає.

`--tooling-ahead` — пакет із коміту-предка HEAD, коли між ними змінено ЛИШЕ інструменти викладання (`scripts/site/`,
`tests/`, `.github/`, `docs/`, `*.md`); список файлів друкується в плані, будь-що інше (сайт, Worker, сервер,
`package.json`) — відмова. Код Worker-а кроку 2 — коміту пакета (він тоді той самий, що в HEAD), кроку 1 — живого коміту.

`--previous-<env>` звіряється з хостом (усі `/_next/static` сторінок `/` і `/uk/` — за sha256; для пакета ще й
`/package-id.json`). Передстартова збірка (без `__fest/`) у кроці 1 викладається Worker-ом передстарту
(`workers/prelaunch/wrangler.json`), крок 2 — уже Worker краю. `--single-step` — давнє викладання одним кроком
(розбіжність версій на хвилину), лише свідомо. Місце: поки жива тека й пакет — та сама збірка, зайвого місця немає;
під час викладання на диску дві збірки (~5,6 ГБ кожна, HTML і дані RSC змінюються щоразу).

Сторож для доказу (лише GET, паралельно з викладанням): `node scripts/site/deploy-watch.mjs --origin
https://rehearsal.time2fest.com --pages /,/uk/ --duration 900 --interval 2 --log out-deploy/watch.jsonl` — по колу
сторінки й усі їхні скрипти, стилі й шрифти; код 1, якщо був хоч один не-200.

### Чим відрізняються хости (усе — поза пакетом)

| Різниця | Де |
|---|---|
| Стан `prefest`/`festive` | KV `SITE_STATE` кожного env |
| Ім'я Worker-а, маршрути, прив'язки (KV, R2, Analytics) | `workers/edge/wrangler.json`, `env.rehearsal` / `env.production` |
| Клас хоста, адреса realtime, індексація | vars `HOST_CLASS`, `REALTIME_URL`, `SITE_INDEXABLE` там само; Worker вставляє їх у кожну HTML-сторінку як `window.__T2F_HOST__` (`workers/edge/src/hostConfig.ts`, сайт читає `lib/site/hostConfig.ts`) |
| `noindex` на дзеркалі | Worker: `X-Robots-Tag: noindex` і `<meta name="robots" content="noindex">` замість robots сторінки |
| Сервер застосунку, база, ключі | `ORIGIN_URL` у vars і секрети Worker-а; сервери — `infra/ops` |
| Годинник дзеркала | сервер дзеркала (`/api/time`); сайт на дзеркалі ще слухає подію `clock` (клас хоста `rehearsal`) |
| Access на адмінці | Cloudflare Access |

Каталог (`T2F_CATALOG_URL`) — дані збірки, однакові для обох хостів: береться під час збірки пакета (порожньо — `data/`).

## Один раз перед першим перемиканням (робить оркестратор)

1. Простори KV створено 2026-12-22: `t2f-site-state-rehearsal` (`9640debafbba4f1299cd2bbdbb5c7f85`) і
   `t2f-site-state-production` (`a0598afd8a5b47498ac84d7d8b333151`); id — у `workers/edge/wrangler.json`.
2. Пакет і викладання — розділ «Викладання» вище (`assets.directory` обох env — `out-package`).
3. Ключа `state` спочатку немає — Worker вважає `prefest`.
