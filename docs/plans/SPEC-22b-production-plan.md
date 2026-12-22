# SPEC-22b · План production на 23–28.12 і перемикання 31.12

Чернетка від 2026-12-22. **Жоден крок на production не запускати без слова оркестратора.** Кожен крок записувати в
`docs/services/server.md` або `cloudflare.md` того ж дня. До і після кожного кроку на вузлі виміряти пам'ять, CPU, диск
і `https://time2fest.com/api/health`.

Відправна точка: production на `48199ab7` (= master). На `spec-22b` змінено `infra/ops` (origin Centrifugo, 0a4b6cbe),
`infra/cloudflare` (rt), `workers/edge` і `server/`: production тепер бере справжній адаптер YouTube (з
`T2F_YOUTUBE_API_KEY`; без ключа опитувач не стартує, у лозі один рядок `youtube_source` / `youtube_key_missing`) і є
команда `pnpm youtube:smoke`. Тож на кроці 5 образ сервера новий, а не лише compose і centrifugo.env.

## Порядок

| # | Коли (орієнтовно) | Хто | Крок | Час | Відкат |
|---|---|---|---|---|---|
| 0 | 22.12 | власник | Секрети Telegram краю: `npx wrangler secret put T2F_TELEGRAM_BOT_TOKEN --name t2f-prelaunch` і `… T2F_TELEGRAM_CHAT_ID …` у `web/workers/edge`. | 5 хв | — |
| 1 | 22–23.12 | власник | rt.time2fest.com: `infra/cloudflare/run-rt-apply.ps1` (plan → «так» → apply; три зміни). | 5 хв | `cf.mjs apply` з попереднього коміту |
| 2 | 23.12 | оркестратор | CI `spec-22b` зелений, злиття в master. Далі все — з чистого worktree на цьому коміті master. | — | — |
| 3 | 23.12, вечір UTC | оркестратор → сесія | Позачергова копія бази production (`pnpm backup:env -- --env production …`), як 21.12. | 5 хв | — |
| 4 | 23.12 | сесія | `pnpm edge:secret -- --env production --generate --target 165.245.222.188 --confirm production --allow-main-domain`: дописує `CENTRIFUGO_CLIENT_ALLOWED_ORIGINS=https://time2fest.com` у centrifugo.env. Поряд у `/srv/t2f/production/server.env` дописати `T2F_R2_OPS_BUCKET=time2fest-prod-ops` (запуск — лише за словом оркестратора). Доступ R2-ключа сервера до кошика вже перевірено 22.12: list/put/delete — ok, повторно не треба. | 5 хв | рядки прибрати |
| 4a | 23.12, до кроку 5 | власник | Ключ YouTube: у Google Cloud створити **окремий** API-ключ лише для YouTube Data API v3 (обмеження API — тільки YouTube Data API v3; обмеження застосунку — IP-адреса `165.245.222.188`), вписати його в `dashboard/secrets/.env` як `T2F_YOUTUBE_API_KEY`. Значення ніде не показувати й не пересилати. | 10 хв | ключ видалити в Google Cloud |
| 4b | 23.12, до кроку 5 | власник | Перенести ключ на вузол (скрипт бере значення з `dashboard/secrets/.env`, друкує лише назву й довжину, робить копію `server.env.bak-<мітка>` і перестворює контейнер `server`):<br>`cd D:\Work\Pets\Time2Fest\web`<br>`node infra/ops/.local/push-env-var.mjs T2F_YOUTUBE_API_KEY --env production` | 5 хв | на вузлі `cp -p /srv/t2f/production/server.env.bak-<мітка> /srv/t2f/production/server.env`, далі `docker compose -p t2f-production -f compose.yml --env-file current.env up -d --no-deps --force-recreate server` |
| 5 | 23.12 | сесія | `pnpm deploy:env -- --env production --target 165.245.222.188 --confirm production --allow-main-domain` з master. Образ той самий; Centrifugo перестворюється, realtime-клієнти перепідключаються (передстартовий сайт realtime не використовує). | 15–25 хв | `node infra/ops/ops.mjs rollback --env production …` |
| 6 | 23.12 | сесія | Перевірка: health 200; рукостискання `wss://rt.time2fest.com/connection/websocket` з Origin `https://time2fest.com` проходить, з чужим Origin — відмова; логи сервера й Centrifugo за 15 хв без помилок. | 10 хв | — |
| 6a | 23.12, удень UTC, після кроку 6 | сесія | Димовий тест YouTube: рівно ОДИН виклик `videos.list` (1 одиниця, рахується в денному лічильнику `queries`) для першого відео з `data/streams.json`:<br>`ssh deploy@165.245.222.188 "cd /srv/t2f/production && docker compose -p t2f-production -f compose.yml --env-file current.env exec -T server pnpm youtube:smoke"`<br>Очікувано `youtube-smoke: ok 2xx`; інакше `youtube-smoke: error <код>` (`no-source` — ключа немає, `invalid` — ключ або його обмеження, `quota-exceeded`, `unavailable`). Ключ, адреса й тіло відповіді не друкуються. Далі 15 хв логів: опитувач працює, `live/quota-80` немає. | 5 хв + 15 хв | ключ прибрати з `server.env` (відкат кроку 4b) → опитувач не стартує, статуси лишаються імпортовані; код — `node infra/ops/ops.mjs rollback --env production …` |
| 7 | 24.12 | сесія | `import catalog` у production: спершу без `--apply` (очікувано як на дзеркалі: +18 / змінено 817 / −4, Урумчі й Вейк за SPEC-24), потім `--apply`. Далі ще `products` (робочий Creem) і `chains`/`channels` — звірити з дзеркалом. | 10 хв | відновлення з копії кроку 3 |
| 8 | 24.12 | сесія | Перевірка передстартового сайту на time2fest.com після імпорту: головна, 5 сторінок країн, /pass/ — без змін. | 10 хв | — |
| 9 | 24–25.12 | сесія | Повна збірка production: `node scripts/site/build.mjs --flavor prod` з `NEXT_PUBLIC_REALTIME_URL=wss://rt.time2fest.com/connection/websocket` і `T2F_CATALOG_URL=https://time2fest.com`. Потім `wrangler versions upload --env production --tag full-site` — **без трафіку**. Мітка вмикає запобіжник `deploy.mjs` передстарту. Після кроку 0, бо `secret put` розгортає найновішу версію. | 40–60 хв (12 тис. файлів, повтори) | версія просто лишається без трафіку |
| 10 | 25–26.12 | сесія | Аудит лімітів і безпеки (фаза A), перезамір відновлення (фаза R). | — | — |
| 11 | 27.12 | сесія | Репетиція перемикання на дзеркалі в «моменті» 31.12 00:00 UTC (годинник дзеркала), проба B→A→B, як 22.12. | 30 хв | — |
| 12 | 28.12 | оркестратор | Так/ні. Записати ідентифікатори: повна версія, остання передстартова (для відкату). | — | — |
| 12a | 28.12, удень UTC | сесія | Повторний димовий тест YouTube на production (як крок 6a, та сама команда), щоб ключ і квота були перевірені до ночі. На production немає заборони 29.12–01.01 і підбюджету репетиції (AC-40 стосується лише `rehearsal`): виклики 31.12 дозволені в межах денних кошиків і резерву. | 5 хв | як у кроці 6a |
| 13 | 30.12 | сесія | Перезбірка й `versions upload` (крок 9 ще раз), якщо після 24.12 були затверджені набори країн або правки сайту. | 40–60 хв | — |
| 14 | 31.12 00:00 UTC (дата від власника, ще може змінитися) | сесія за окремим словом | `wrangler versions deploy <повна>@100% --env production` і `wrangler triggers deploy --env production`. Перевірка: головна, країна, кімната, вхід, /pass/, es/fr, realtime. | 5 хв + 20 хв перевірки | `wrangler versions deploy <передстартова>@100% --env production` (≈2 с, як на дзеркалі) |

Перша північ — Кірітіматі, 31.12 10:00 UTC. Тож перемикання о 00:00 UTC дає 10 год запасу.

## Заборони й запобіжники

- **ЗАБОРОНЕНО: `wrangler secret put` (і `secret delete`, `secret bulk`) на `t2f-prelaunch` від `versions upload`
  (крок 9) до перемикання (крок 14).** Секрет створює нову версію з найновішої завантаженої, тобто повної, і одразу
  розгортає її на 100 %: повний сайт увімкнувся б на time2fest.com раніше часу. Усі секрети — до кроку 9 (крок 0).
  Якщо секрет конче треба змінити в цьому проміжку — спершу `versions upload` передстарту, потім `secret put`,
  потім знову крок 9.
- **Запобіжник у `workers/prelaunch/scripts/deploy.mjs`** (є в коді, 2026-12-22): якщо серед версій Worker'а є версія
  з міткою `full-site`, викладання передстарту відмовляє з кодом 4. Свідомо — лише з `--over-full-site`. Якщо список
  версій не вдалося отримати — теж відмова. Отже, від кроку 9 щоденна публікація наборів країн падатиме; задачу о
  8:00 оркестратор зупиняє перед перемиканням. Набори, затверджені після кроку 9, потрапляють у повний сайт через
  крок 13.
- **Видалення Урумчі й Вейка з production-каталогу** (крок 7) — це видалення рядків бази. Робити лише з копією кроку 3.

## Що не перевірено на дзеркалі

- Вхід і тестова покупка (тестовий Creem) — потрібна людина.
- Трекери (Plerdy, GA, Pixel) після згоди: на дзеркалі вимкнені навмисно (дозволені лише на time2fest.com), згоду
  покривають юніт-тести. Подивитись очима — після перемикання, на кроці 14.
