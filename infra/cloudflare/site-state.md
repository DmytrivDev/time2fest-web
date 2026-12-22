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

## Один раз перед першим перемиканням (робить оркестратор)

1. `npx wrangler kv namespace create SITE_STATE --env production` (і `--env rehearsal`) — id вписати у
   `workers/edge/wrangler.json` замість `REPLACE_WITH_…_SITE_STATE_KV_ID`.
2. Пакет обох станів: `pnpm build:package` (або `--flavor rehearsal`) → `out-package/`; директорію assets Worker-а
   спрямувати на нього й викласти Worker один раз.
3. Ключа `state` спочатку немає — Worker вважає `prefest`.
