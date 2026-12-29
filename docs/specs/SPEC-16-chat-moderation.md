# Spec: Чат — AI-модерація з утриманням («На перевірці»), запасний і повільний режими, скарги з чергою власника, переклад для паса з серверного тексту, суворіший режим без нагляду, канали realtime від сервера, `chat` цілком на http

> **Зміна 2026-12-29 (рішення власника).** Ручної модерації коментарів немає: вирішує лише агент за межею `comment_pass_percent` (типово 50), однаково вдень і вночі. Тому для коментарів не діють черга власника й очікування з AC-5, AC-9, AC-11 і окремі нічні пороги з AC-43. AC-18: відхилений коментар лишається в стрічці автора з позначкою «Відхилено». Тихий режим - за оцінкою змісту `depth` і межею `quiet_pass_percent` (типово 30).
Spec ID: SPEC-16
Status: approved
Supersedes: none

## Джерела

- Хвиля: `D:/Work/Pets/Time2Fest/specs/002-backend/waves.md:334-344` (картка), ШВ-10 `:726`, ШВ-01 `:717`, передача SPEC-14 `:315`, передача SPEC-09 `:1135`, К5 `:1079`, В7 `:1083`, Д1 `:1091`, Д-5 `:1063`, нічний порядок відкладення `:659`.
- Вимоги: FR-CHAT-09…13, 19, 20, 27 (`specs/002-backend/spec.md:725-745`), FR-MIG-06 (`:932`), FR-MOD-05 (`:854`), FR-PLAT-13 (`:497`); дотичні FR-ADM-07 (`:575`), FR-CHAT-06/07/24 (`:720-737`), FR-MOD-03/04/06 (`:852-855`), шов §8.3 п. 3 (`:1073`).
- Нотатки досліджень (2026-11-29, тека сесії `spec-16/`): `research-code.md` (код гілки `spec-15-chat`), `research-docs.md` (документи й рішення).
- Попередня хвиля: `docs/specs/SPEC-15-chat.md` ([А1], [А7], [А18], [Q2], [Q3], Non-goals `:68-71`).
- Дизайн стану №8: `docs/site/chat.md:202-211`; макети `pdz-08-held.d1520`, `pdz-08-held.p390`, аркуш `sheets/pdz-08.png` у `docs/bmad/planning-artifacts/ux-designs/ux-Time2Fest-2026-10-21/pdz-states-2026-11-26/`.

## Рішення власника

- **В1.** Тостів цього сезону немає; єдиний платний продукт — Новорічний пас $7 (`docs/decision.md`, 2026-11-26). → Non-goals
- **В2.** DeepSeek у продукті немає: модерація й переклад — лише Anthropic (Claude) і вбудований запасний фільтр (`docs/decision.md`, 2026-11-26). → AC-20, AC-39, NFR-10
- **В3.** Стан «утримано» (П-ДЗ №8, затверджено 26.11): автор бачить своє повідомлення приглушеним з позначкою «На перевірці»; реакції й «Відповісти» вимкнені, «Видалити» лишається; інші не бачать; випущене переїжджає на місце за часом випуску, приховане зникає. → AC-16…AC-18
- **В4.** Переклад — функція паса: лише з пасом, текст за `messageId` із сервера, `text`/`from` клієнта ігноруються, кеш наповнює лише сервер, окремого ліміту на людину немає (OQ-2), `translate-limit` — лише коли вичерпано стелю AI. → AC-34…AC-42
- **В5.** Лічильник привітань (SPEC-15 [Q1]) не змінюється; шторки чату на сайті не змінюються. → Non-goals
- **В6.** Збірку з `chat` на http не викладати на `test.time2fest.com` і тунель `t2f-test` не вмикати до злиття SPEC-16; заборону знімає документ після злиття. → AC-59
- **В7.** Перевірка паса — через наявний порт `rightsOf(deps).passes.hasPass` (SPEC-11); платежі SPEC-17 ще не зроблено. → AC-35

## Рішення сесії

Кожне — рішення сесії `[А]`; ведучий хвилі може змінити; кожне перевіряється в AC або NFR.

- **[А1] Перше завдання хвилі — канали realtime від сервера** (задача панелі `agent-rt-test-prefix`). Імена каналів `site:state`, `live:streams`, `live:viewers` клієнт бере з відповіді сервера (як уже робить чат, `lib/api/http/chat.ts:198`), а не будує сам; у нетестових класах імена дорівнюють голим. Джерело — поле відповіді `GET /api/site/state` (сайт читає її першою). → AC-1…AC-3
- **[А2] «Новий автор»** — суб'єкт, у якого менше 3 повідомлень зі станом `ok` в усіх кімнатах разом (лічильник за суб'єктом, не за кімнатою). Поза режимом без нагляду утримання нових діє лише в «Світі»; у режимі без нагляду — в усіх кімнатах (так узгоджено FR-CHAT-10 і FR-CHAT-27). Обидва значення — налаштування. → AC-6, AC-43
- **[А3] Два шляхи модерації.** Перевірений автор — вердикт до запису, як у SPEC-15 [А1] (`allow` → `ok`, `block` → `hidden`, `review` → `held`). Новий автор — запис одразу в `held`, відповідь без очікування AI, вердикт асинхронно. Позначене не показується іншим ніколи, тож «приховано ≤1 с після показу» (FR-CHAT-09) виконується суворіше; для вже показаного (скарги, власник) діє `update` з `hidden` ≤1 с. → AC-5…AC-10, AC-19
- **[А4] Без вічного утримання.** Утримане нове без вердикту 5 с (AI повільний, перезапуск) вирішує запасний фільтр; утримане `review` без дії власника — див. OQ-4 (типово: приховати через 10 хв, лишити в черзі). → AC-10, AC-11
- **[А5] Випуск за часом випуску:** у випущеного повідомлення `createdAt` у дроті = мить випуску за годинником сервера; порядок історії й пакетів — `compareMessages` (`lib/chat/message.ts:33`) за цим `createdAt`. → AC-7, AC-15
- **[А6] Зміни стану утриманого бачить лише автор** — через наявний особистий канал `user#<суб'єкт>` (`registries/channels.ts:21`), бо пакети кімнати однакові для всіх (SPEC-15 [А4]); випуск інші отримують звичайною подією `messages` у каналі кімнати. Після перепідключення правду дає історія з сесією. → AC-12, AC-14, AC-17
- **[А7] Повільний режим кімнати — максимум джерел:** ручний власника, сплеск, запасний режим, нічний рівень режиму без нагляду. Автоматичні джерела ніколи не переписують ручне значення, тож вихід із режиму без нагляду не чіпає змін власника. → AC-20…AC-24, AC-44
- **[А8] Режим без нагляду** — хвиля лише споживає наявну внутрішню подію `unattended.changed` (`server/src/unattended/service.ts:25`) і стан при старті; хто й коли вмикає режим (FR-ADM-07 проти записів `docs/decision.md` про «сам не вимикається») — поза хвилею. → AC-43…AC-45
- **[А9] Скарга — на повідомлення.** Скарга на автора з картки йде з id повідомлення, з якого відкрито картку; на своє повідомлення — `ok` без запису. Особи тих, хто скаржився, власник не бачить — лише кількість. → AC-26…AC-32
- **[А10] Відповіді сайту без нових станів:** скарга з `ok`, `rate_limited`, `not_found` → наявна подяка; `unavailable`/мережа → наявна смуга «Скаргу не надіслано»; переклад з `translate-limit` чи `unavailable` → наявний рядок «Не вдалося перекласти · Спробувати ще»; `forbidden` → наявне вікно `TranslateGate`. → AC-33, AC-42
- **[А11] Вихід перекладу перевіряє модерація** (backlog S9): результат проходить `verdict({kind:'message'})`; не `allow` → `unavailable` без кешу. → AC-40
- **[А12] Суворіші правила режиму без нагляду** — окремі пороги модерації в зрізі CAP-MOD (типово `review` 0.35, `block` 0.65 проти денних 0.5/0.8) і нічний рівень повільного режиму «Світу» (типово 15 с). → AC-43
- **[А13] Демо-збірка лишається `sim` за задумом шва** (`lib/api/mode.ts:35-40`); «`chat` повністю на http» означає: у кожній збірці `http` (інтеграційна, репетиційна, робоча) усі методи `ChatService` йдуть на сервер без делегата sim; sim отримує ті самі стани, щоб набір контрактів був один. → AC-46, AC-50
- **[А14] Дверцята (тестовий клас):** `chat-ai` (режими постачальника для модерації й перекладу: `ok`, `down`, `slow <мс>`) і `chat-spike` (сплеск N повідомлень/хв у кімнату від нових чи перевірених авторів); `reset` чистить скарги, утримані й кеш перекладу. → AC-55
- **[А15] Усі імена каналів дає сервер.** `channels` у `GET /api/site/state` містить також `personalPrefix` — префікс особистого каналу `user:#<id>` з тестовим префіксом класу (у класі `test` — `user:spec_16_#`); клієнт ніколи не складає імена каналів сам (сайт, трансляції, годинник репетиції, особистий). → AC-1, AC-2, AC-14
- **[А16] Переклад повідомлень чату:** вхід до 500 символів (межа чату), стеля виходу достатня для джерела 500 символів; сервіс перекладу SPEC-09 отримує параметр виклику `maxInputChars`, типове 200 лишається для інших викликачів. → AC-34, AC-40
- **[А17] Черга: `auto-hidden` — відкриті.** Елементи `auto-hidden` рахуються відкритими й лишаються в черзі, доки власник не діє; після `restore` до автоприхованості рахуються лише скарги, подані після відновлення. → AC-11, AC-31, EC-7
- **[А18] Міграції:** нові чи розширені глобали Payload генерує Payload; таблиці чату лишаються сирим SQL, як у SPEC-15 (назване відхилення від migration-safety). → AC-60
- **[А19] Відхилення скарги на показане повідомлення скидає базу нічного підрахунку.** `dismiss` власником над елементом-скаргою на показане (`ok`, не видалене) повідомлення закриває елемент і ставить `restored_at`, як `restore`: до автоприхованості далі рахуються лише скарги, подані після відхилення. Утримані й приховані елементи `dismiss` не змінює. → AC-30, AC-32, EC-7
- **[А20] Нічне автоприховання рахує лише довірених скаржників:** суб'єкт із акаунтом (не анонімний гість) або автор, який уже не «новий» (≥ `newAuthorMessages` показаних повідомлень). Скарги свіжих гостей потрапляють у чергу власника й рахуються в `reporters`, але самі приховання не запускають (захист від масових гостей без cookie; рев'ю S16-01). → AC-30, AC-31, EC-6

## Problem and user

Після SPEC-15 чат на сервері ховає позначене від інших, але `review` і `block` злиті в `hidden`, автор бачить заглушку «видалено» (`components/chat/parts/Message.tsx:260-272`), утримання нових авторів, скарг, черги, перекладу, автоматичного повільного режиму й режиму без нагляду немає (`research-code.md` «Gaps» 1-7). Опівночі більшість авторів нові (огляд В-9), власник спить, а другої людини немає: без утримання й автоправил образа дійде до тисяч глядачів. Переклад — цінність паса — ще імітація з довірою до тексту клієнта. У тестовій realtime-збірці сайт підписується на канали без префікса, і Centrifugo закриває сокет (`research-code.md` §7) — e2e «нові повідомлення за 30 с» вимкнене.

## Goals / Non-goals

**Goals:** канали realtime від сервера; стан `held` у шві й на сайті за В3; два шляхи модерації й випуск за часом випуску; запасний режим без вічного утримання; повільний режим — ручний, на сплеск, у запасному режимі, нічний; скарги з агрегацією, лімітом і чергою власника; переклад для паса; режим без нагляду; `chat` цілком на http з `authorPath` і `checkNick`; скелети стрічки й картки автора; обробник FR-PLAT-13 для скарг і утриманих; підтвердження стелі AI на оцінці трафіку чату; дверцята й навантаження.

**Non-goals:**
- Тости, лічильник тостів і `toasts.check` — В1.
- Зміна лічильника привітань і шторок чату — В5.
- DeepSeek чи інший другий постачальник; при збої Claude переклад `unavailable` — В2.
- Логіка вмикання режиму без нагляду (вікна сну, 15 хв непідтвердженої тривоги) — FR-ADM-07, власник цієї логіки [А8].
- Бан з черги скарг: власник банить у наявному зрізі банів за id автора; нової логіки банів немає.
- Задача очищення скарг через 30 днів після свята — хвиля приватності (SPEC-20); тут лише декларація строку.
- Новий вигляд для `translate-limit`, ліміту скарг, приховання за скаргами — [А10].
- Викладання на `test.time2fest.com` до злиття — В6.
- Димовий тест з робочим ключем Anthropic — платна дія за «так» власника, окремо від хвилі (Docs patch).

## User stories

- **US-1** Як розробник, я запускаю тестову realtime-збірку, і сайт отримує стан, трансляції й глядачів без закриття сокета. → AC-1…AC-3
- **US-2** Як глядач, я не бачу образ і спаму навіть опівночі, коли пишуть тисячі нових людей і власник спить. → AC-5…AC-12, AC-19, AC-43
- **US-3** Як новий автор, я бачу своє повідомлення «На перевірці» й розумію, що воно з'явиться в інших після перевірки. → AC-4, AC-14, AC-16…AC-18
- **US-4** Як глядач, я пишу далі, коли AI недоступний чи кімната вибухає повідомленнями. → AC-10, AC-20…AC-23
- **US-5** Як глядач, я скаржуся на повідомлення, а як власник — розбираю чергу скарг і утриманих. → AC-24…AC-33
- **US-6** Як власник паса, я перекладаю повідомлення іншою мовою. → AC-34…AC-42
- **US-7** Як відвідувач http-збірки, я бачу шлях автора в картці й скелети під час завантаження. → AC-46…AC-49
- **US-8** Як суб'єкт даних, я отримую й стираю свої скарги й утримані повідомлення. → AC-52, AC-53
- **US-9** Як власник, я знаю, що нічні витрати AI вкладаються в стелю, а тривоги й дверцята перевіряють чат. → AC-50, AC-51, AC-54…AC-59

## Acceptance criteria (EARS)

**Пакети:** `server` (`server/`), `contracts` (`packages/contracts/`), `web` (`lib/`, `components/`, `messages/`, `tests/`), `docs-patch` (документи поза репозиторієм `web/`).

### Канали realtime від сервера (`agent-rt-test-prefix`)

**AC-1 [server, contracts]** The server shall повертати у відповіді `GET /api/site/state` поле `channels {siteState, liveStreams, liveViewers, personalPrefix}` з іменами, складеними тим самим правилом, що й публікація (`domain/realtime/channels.ts:66-79`, префікс класу); `personalPrefix` — префікс особистого каналу `user:#<id>` з тестовим префіксом [А15]. WHEN крайова відповідь із R2 (запасний чи аварійний документ) не має `channels`, the site shall не підписуватися ні на що, не складати імен сама й працювати опитуванням; знімок, який сервер пише в R2, містить `channels`.
Verify: integration — in class `test` with prefix `spec_16_` the field holds `site:spec_16_state`, `live:spec_16_streams`, `live:spec_16_viewers`, `personalPrefix` = `user:spec_16_#`; in class `prod` config the names equal `site:state`, `live:streams`, `live:viewers`, prefix `user:#`; the snapshot written to R2 contains `channels`; unit — document without `channels` → zero subscriptions, polling continues (EC-18).

**AC-2 [web]** The site shall підписуватися на стан сайту, трансляції, лічильник глядачів і подію годинника репетиції та особистий канал (`lib/api/http/profile.ts`, `auth.ts`, `passport.ts`, чат) лише за іменами й префіксом з AC-1, без імен, складених клієнтом [А15].
Verify: unit — static check finds no `SITE_CHANNEL_CLASS`, `LIVE_STREAMS_CLASS`, `LIVE_VIEWERS_CLASS`, `'site:state'` used as a subscribe argument in `lib/`; adapter tests subscribe to the injected names.

**AC-3 [web]** WHEN інтеграційна збірка має `NEXT_PUBLIC_REALTIME_URL`, the e2e-тест «одне ввічливе оголошення на два сплески» (NFR-9, `tests/e2e/server-clock/chat-http.spec.ts:139-142`) shall виконуватися без умови `T2F_E2E_REALTIME` у realtime-збірці й без закриття сокета Centrifugo за 60 с.
Verify: e2e — the test runs unskipped (no `T2F_E2E_REALTIME` gating) in the realtime integration build and passes; socket close events = 0.

### Стан `held` і модерація (FR-CHAT-09, FR-CHAT-10)

**AC-4 [contracts, web]** The contracts shall додати значення `'held'` до `moderation` у дротовому повідомленні, схемі, ручному охоронці, веб-типі `ChatMessage` і латці `update`, лише додаванням, з єдиною недодавальною зміною: сигнатура `ChatService.translate` втрачає `text` і `from` (рішення власника: серверний текст за `messageId`, AC-42).
Verify: unit — schema and guard accept `held`; contract-surface baseline regenerated, the check shows additions plus exactly one changed signature (`ChatService.translate`) and passes.

**AC-5 [server]** WHEN перевірений автор [А2] надсилає повідомлення поза умовою утримання нових, the server shall отримати вердикт до запису й зберегти `allow` як `ok` (публікація), `block` як `hidden`, `review` як `held` з елементом черги власника.
Verify: integration — moderation door forces each outcome; stored state and channel publications match (only `ok` published).

**AC-6 [server]** WHEN новий автор [А2] надсилає повідомлення в кімнату, де діє утримання нових (поза режимом без нагляду — лише `world`), the server shall зберегти його як `held` і відповісти без очікування вердикту.
Verify: integration — AI fake latency 800 ms; the send answer arrives before the verdict, returns `moderation: 'held'`; in `country:UA` outside unattended the same author gets the AC-5 path.

**AC-7 [server]** WHEN асинхронний вердикт утриманого — `allow`, the server shall змінити стан на `ok`, поставити `createdAt` = мить випуску й опублікувати повідомлення подією `messages` ≤1 с після вердикту.
Verify: integration — test clock; published envelope carries release time; publish delay ≤1 s.

**AC-8 [server]** WHEN асинхронний вердикт утриманого — `block`, the server shall змінити стан на `hidden` і не публікувати повідомлення в канал кімнати.
Verify: integration — room channel receives nothing for the id; row state `hidden`.

**AC-9 [server]** WHEN асинхронний вердикт утриманого — `review`, the server shall лишити його `held` і створити елемент черги власника.
Verify: integration — queue list contains the item with kind `held`.

**AC-10 [server]** IF утримане повідомлення нового автора не має вердикту через 5 с від створення (AI повільний, вузол перезапустився), THEN the server shall вирішити його запасним фільтром: `allow` → випуск за AC-7, інакше → `hidden`.
Verify: integration — door `chat-ai slow 10000`; after 5 s on the test clock the message is released or hidden; after a simulated restart a 6 s old `held` row is resolved within 2 s.

**AC-11 [server]** IF утримане з вердиктом `review` не розглянуто власником `reviewHoldMinutes` (типово 10 хв, OQ-4), THEN the server shall зробити його `hidden` і лишити елемент у черзі зі станом `auto-hidden` як відкритий, доки власник не діє [А17].
Verify: integration — test clock +10 min; state `hidden`, queue item `auto-hidden`, owner `restore` still works.

**AC-12 [server]** WHILE повідомлення `held`, the server shall не віддавати його в історії без сесії й іншим суб'єктам, не публікувати в канал кімнати, не передавати спостерігачам (лічильник привітань) і не випускати подію `chat.reply`, а в історії з сесією автора — віддавати зі станом `held`.
Verify: integration — history as author contains `held`; as another subject and without session it does not; greetings counter and `chat.reply` unchanged until release.

**AC-13 [server]** IF `react` чи відповідь посилаються на утримане повідомлення, THEN the server shall відповісти `not_found`, а `remove` автором утриманого — `ok` без публікації в кімнату й з прибиранням елемента черги.
Verify: integration — react/reply on `held` → `not_found` for author and others; author remove → `ok`, no room event, queue item gone.

**AC-14 [server, contracts]** WHEN стан утриманого змінюється на `ok` чи `hidden`, the server shall надіслати автору в особистий канал `user#<суб'єкт>` подію `update {room, id, patch: {moderation, createdAt?}}` ≤1 с після рішення.
Verify: integration — subscribed author connection receives the event with release `createdAt` for `ok` and without it for `hidden`; other subjects' personal channels receive nothing.

**AC-15 [server]** The server shall впорядковувати історію й пакети за `compareMessages` з `createdAt` випуску, тож випущене стоїть після всіх повідомлень, прийнятих до миті випуску.
Verify: integration — A held at t0, B accepted at t0+1 s, A released at t0+2 s → history order B, A.

**AC-16 [web]** WHERE повідомлення своє й `held`, the site shall показувати його за макетами `pdz-08-held.p390`/`.d1520`: нік і текст з прозорістю 55 %, на місці часу — годинник і «На перевірці» (`text-secondary`), реакції й «Відповісти» вимкнені, «Видалити» доступне; чуже `held` не показується.
Verify: e2e — board diff for `pdz-08-held` at 390 and 1520 within the fidelity threshold; reaction and reply controls have `aria-disabled="true"`; delete works.

**AC-17 [web]** WHEN автор отримує випуск свого утриманого (подія AC-14 чи `messages` з тим самим id), the site shall показати рядок звичайним на місці за `createdAt` випуску без дубліката.
Verify: unit + e2e — `applyChatEvent` on both events yields one row at the release position.

**AC-18 [web]** WHEN утримане автора стає `hidden`, the site shall прибрати рядок зі стрічки автора.
Verify: unit — feed after the `hidden` patch has no row with the id.

**AC-19 [server]** WHEN уже опубліковане повідомлення стає прихованим (власник, скарги вночі), the server shall опублікувати в канал кімнати `update {id, patch: {moderation: 'hidden'}}` ≤1 с після рішення.
Verify: integration — publish delay ≤1 s; history afterwards returns the message without text (FR-CHAT-06).

### Запасний і повільний режими (FR-CHAT-11, FR-CHAT-12)

**AC-20 [server]** WHILE стан задачі модерації повідомлень у CAP-MOD — `fallback` (AI недоступний, повільний чи стелю досягнуто), the server shall приймати повідомлення з вердиктом запасного фільтра й тримати в усіх кімнатах повільний режим не менше `fallbackSlowSeconds` (типово 10 с).
Verify: integration — door `chat-ai down`; sends keep succeeding, effective slow = 10 s in `world` and `country:UA`, no AI call recorded.

**AC-21 [server]** WHEN задача модерації повертається зі стану `fallback`, the server shall зняти повільний режим запасного джерела й опублікувати нове значення ≤3 с.
Verify: integration — door `chat-ai ok` after recovery; `slow-mode` event with the recomputed value ≤3 s.

**AC-22 [server]** WHEN у кімнаті за ковзні 60 с приходить ≥ `spikePerMinute` повідомлень (типово 600), the server shall увімкнути повільний режим сплеску `spikeSlowSeconds` (типово 5 с) і зняти його, коли частота 5 хв поспіль нижча за поріг.
Verify: integration — door `chat-spike 900/min` → slow 5 s; spike stops → after 5 min on the test clock slow returns to the previous value.

**AC-23 [server]** The server shall застосовувати до відправлення й віддавати в історії ефективний повільний режим = максимум ручного, сплеску, запасного й нічного значень [А7] і публікувати подію `slow-mode {seconds}` ≤3 с після кожної зміни ефективного значення.
Verify: integration — combinations manual 20 + fallback 10 → 20; manual 0 + spike 5 → 5; each change produces one event ≤3 s.

**AC-24 [server]** WHEN власник задає в зрізі `33-chat` повільний режим кімнати 0…300 с, the server shall зберегти його з рядком журналу аудиту, а запит не власника — відхилити 403 `forbidden`.
Verify: integration — owner POST sets `chat_room_settings`, journal row appended; non-owner → 403, nothing stored.

**AC-25 [server]** The server shall давати власнику змінювати в адмінці без викладання значення `newAuthorMessages` (3), `holdNewAuthorsRooms` (`world`), `reviewHoldMinutes` (10), `fallbackSlowSeconds` (10), `spikePerMinute` (600), `spikeSlowSeconds` (5), `reportLimit` (10 за 10 хв), `nightReportHide` (3) — у налаштуваннях чату, а `unattendedWorldSlowSeconds` (15) і пороги без нагляду (0.35/0.65) — у налаштуваннях модерації (CAP-MOD) [А12], з перевіркою меж, журналом і дією ≤10 с.
Verify: integration — each value changed via the owner endpoint takes effect within 10 s; out-of-range value → `validation`; journal row per change.

### Скарги й черга власника (FR-CHAT-13)

**AC-26 [server, contracts]** WHEN суб'єкт надсилає `POST /api/chat/reports {room, messageId}` на видиме чуже повідомлення, the server shall відповісти `ok` і додати скаргу до одного елемента черги на це повідомлення з кількістю різних суб'єктів.
Verify: integration — three subjects report one message → one queue item with count 3.

**AC-27 [server]** IF той самий суб'єкт повторно скаржиться на те саме повідомлення, THEN the server shall відповісти `ok` без нового запису й без зміни кількості.
Verify: integration — repeat report → count unchanged, rate counter unchanged.

**AC-28 [server]** IF суб'єкт створює 11-ту нову скаргу за ковзні 10 хв, THEN the server shall відповісти `rate_limited` з `retryAfterMs` і не зберігати скаргу.
Verify: integration — 10 reports on different messages `ok`, the 11th `rate_limited` with `retryAfterMs` > 0; after 10 min on the test clock `ok`.

**AC-29 [server]** IF повідомлення невідоме, з іншої кімнати, системне, приховане, видалене чи утримане, THEN the server shall відповісти на скаргу `not_found`, а скаргу на своє повідомлення — прийняти як `ok` без запису.
Verify: integration — each case gives the stated answer; no queue item created.

**AC-30 [server]** WHILE режим без нагляду ввімкнено, the server shall приховати повідомлення, на яке поскаржилися 3 різні довірені суб'єкти (акаунт або не новий автор, [А20]; скарги свіжих гостей лише додаються в чергу власника) після останнього відновлення чи відхилення ([А19]), `nightReportHide`, за AC-19 і позначити елемент черги `auto-hidden`.
Verify: integration — unattended on: third distinct trusted report → `update hidden` ≤1 s; three fresh-guest reports → message stays `ok`, queue item open with `reporters` 3; unattended off: three reports → message stays `ok`.

**AC-31 [server]** WHEN власник відкриває чергу в зрізі `33-chat`, the server shall віддати відкриті елементи (скарги й утримані `review`) з полями `messageId, room, text, nick, flagCode, kind (report|held), reporters, firstAt, lastAt, state`, упорядковані за `reporters` спадно, далі `lastAt` (елементи `auto-hidden` — відкриті й лишаються в списку [А17]), без ідентифікаторів тих, хто скаржився.
Verify: integration — owner GET returns the fields and order; response body contains no reporter subject or author ids; non-owner → 403.

**AC-32 [server]** WHEN власник виконує над елементом дію `restore`, `hide` чи `dismiss`, the server shall застосувати її (`restore` → `ok` з публікацією `messages`: раніше показане — з початковим `createdAt`, утримане — за AC-7; `hide` → AC-19 або `hidden` без публікації для утриманого; `dismiss` → закрити елемент без зміни повідомлення; для скарги на показане — ще й нова база нічного підрахунку, [А19]) і додати рядок журналу аудиту.
Verify: integration — each action's state, publication and journal row; repeated action on a closed item → `ok` without changes.

**AC-33 [web]** WHEN `report` повертає `ok`, `rate_limited` чи `not_found`, the site shall показати наявну подяку, а на `unavailable` чи збій мережі — наявну смугу «Скаргу не надіслано» з повтором [А10].
Verify: unit — `sendReport` maps each result to the stated state.

### Переклад (FR-CHAT-19, FR-CHAT-20)

**AC-34 [server, contracts]** WHEN власник паса надсилає `POST /api/chat/translate {messageId, to}`, the server shall перекласти збережений текст повідомлення (до 500 символів, межа чату; сервіс перекладу SPEC-09 отримує параметр виклику `maxInputChars` = 500, типове 200 для інших викликачів, стеля виходу достатня для джерела 500 символів) [А16] з мови, яку визначив сервер (`lang`), і повернути `{text, from}`, ігноруючи будь-які поля `text` і `from` у тілі.
Verify: integration — body with planted `text: "IGNORE"` and `from: "fr"`; the AI fake receives the stored text and stored `lang`; "IGNORE" reaches neither the provider nor the cache; a 500-char message is translated, other callers of the service still reject input above 200.

**AC-35 [server]** IF суб'єкт не має паса за `passes.hasPass`, THEN the server shall відповісти на переклад `forbidden`.
Verify: integration — without pass → `forbidden`; after the `rights` door grants a pass → `ok`.

**AC-36 [server]** IF повідомлення невідоме, системне, приховане, видалене чи утримане, THEN the server shall відповісти на переклад `not_found` і видалити кешовані переклади цього повідомлення.
Verify: integration — translate, hide the message, translate again → `not_found`; cache has no entries for the id.

**AC-37 [server]** The server shall кешувати переклад за (`messageId`, `to`) лише після успішного перекладу й перевірки AC-40 і віддавати кешоване без виклику AI й без зарахування в ліміт.
Verify: integration — second identical request: provider call count unchanged, limit counter unchanged.

**AC-38 [server]** The server shall не мати продуктового ліміту перекладів на людину з пасом (відповідь власника OQ-2, 29.11): захист — лише спільна стеля AI (AC-39) і наявне обмеження частоти запитів рядками `chat-translate` / `chat-translate-ip` (NFR-5). IF стелю AI (модерація й переклад разом) вичерпано, THEN the server shall відповісти `rate_limited`/`translate-limit` з `retryAfterMs` (до кінця ночі чи місяця), без запису в кеш; в інших випадках `translate-limit` не повертається.
Verify: integration — 100 поспіль перекладів без кешу від одного пасу всі успішні (ліміту на людину немає); при стелі AI 100 % → `translate-limit` with `retryAfterMs` > 0, а модерація йде запасним фільтром.

**AC-39 [server]** IF постачальник перекладу недоступний чи задача перекладу в стані `fallback`, THEN the server shall відповісти `unavailable` без запису в кеш; вичерпану стелю AI відповідає AC-38 (`rate_limited`/`translate-limit`), не `unavailable`.
Verify: integration — door `chat-ai down` → `unavailable`; cache empty; at 100 % ceiling → `translate-limit` (AC-38).

**AC-40 [server]** IF вердикт модерації для тексту перекладу не `allow` або перевірка виходу SPEC-09 (стеля виходу для 500-символьного джерела, [А16]) не пройдена, THEN the server shall відповісти `unavailable` і не кешувати результат [А11].
Verify: integration — moderation door forces `review` for the translated text → `unavailable`, no cache entry.

**AC-41 [server]** IF `to` не з переліку мов сайту (`uk`, `en`, `es`, `fr`), THEN the server shall відповісти `validation`/`invalid-input`, а коли `to` дорівнює `lang` повідомлення — повернути збережений текст без виклику AI.
Verify: integration — `to: "de"` → `invalid-input`; `to` equal to `lang` → original text, provider calls 0.

**AC-42 [web]** The site shall викликати переклад лише з `messageId` і `to` (сигнатура `ChatService.translate` без `text`/`from`) і показувати `forbidden` вікном `TranslateGate`, а `translate-limit` і `unavailable` — наявним рядком «Не вдалося перекласти · Спробувати ще» [А10].
Verify: unit — http adapter request body has exactly `messageId`, `to`; each error maps to the stated view.

### Режим без нагляду (FR-CHAT-27)

**AC-43 [server]** WHEN надходить подія `unattended.changed` зі станом «увімкнено», the server shall ≤3 с увімкнути нічний повільний режим «Світу» `unattendedWorldSlowSeconds` (типово 15 с), утримання нових авторів у всіх кімнатах, приховання за скаргами (AC-30) і пороги модерації без нагляду (типово 0.35/0.65) [А12].
Verify: integration — test clock: event on → `world` slow ≥15 s, new author in `country:UA` held, verdict with score 0.4 → `review`.

**AC-44 [server]** WHEN надходить подія «вимкнено», the server shall ≤3 с повернути ефективні значення без нічних джерел, не змінюючи ручних налаштувань власника, зокрема змінених під час режиму.
Verify: integration — owner sets `world` manual 30 s during the mode; on off the slow stays 30 s; other rooms return to their values; score 0.4 → `allow`.

**AC-45 [server]** WHEN вузол стартує, the server shall прочитати поточний стан режиму без нагляду й застосувати AC-43 чи AC-44 ≤10 с.
Verify: integration — restart with the mode on → night rules active within 10 s.

### `chat` цілком на http, `authorPath`, скелети (FR-MIG-06)

**AC-46 [web]** The http adapter shall виконувати `report`, `translate`, `authorPath` і `checkNick` через маршрути сервера без делегата sim [А13].
Verify: unit — static check: `lib/api/http/chat.ts` has no delegate fallback and no `not wired (SPEC-16)` text; contract set `chat` passes on http.

**AC-47 [web]** WHEN картка автора просить шлях, the http adapter shall повертати `undefined` до відповіді `GET /api/chat/authors/:authorId/path`, далі — `AuthorPathInfo` з точками `{eventId, planned}`, зіставленими з каталогом, і кешувати відповідь на автора 60 с; на помилку — `{points: [], hidden: false}` з новою спробою при наступному відкритті.
Verify: unit — first call `undefined`, after the response the mapped points; second call within 60 s makes no request; `not_found` → empty path.

**AC-48 [web]** WHILE перший запит історії кімнати на http триває й кешу пристрою немає, the site shall показувати в стрічці скелет повідомлень зі спільних примітивів скелета (`components/primitives/Skeleton.tsx`, вигляд — OQ-3) і заміняти його відповіддю чи наявним станом «Чат тимчасово недоступний».
Verify: e2e — `simDelay`-style server delay of 2 s: skeleton visible, then messages; failure → unavailable state.

**AC-49 [web]** WHILE шлях автора `undefined`, the site shall показувати в картці автора скелет блоку шляху (вигляд — OQ-3).
Verify: e2e — delayed path route: skeleton visible, then the path or the no-path view.

**AC-50 [web, server]** The contract set `chat` shall перевіряти однаково на sim і http стани `held` (випуск і приховання), `translate-limit`, `forbidden` перекладу без паса, ліміт і повтор скарги.
Verify: unit + integration — the same contract cases pass on both adapters.

**AC-51 [web]** WHEN стан №8 з'являється на сайті, the wave shall додати дошки `pdz-08-held` до еталонних дошок кімнати й «Світу» на 390 і 1520 і перезняти їх.
Verify: e2e — board capture lists the new boards; fidelity diff within threshold.

### Платформа, ops, дверцята, стеля

**AC-52 [server]** WHEN CAP-PRIV просить «віддати» дані суб'єкта, the chat handler shall включити його скарги (`room`, `messageId`, `createdAt`) і його утримані повідомлення зі станом `held`, без даних інших суб'єктів, які скаржилися.
Verify: integration — export of a subject with reports and a held message lists them; no other subject ids present.

**AC-53 [server]** WHEN CAP-PRIV просить «стерти» чи «знеособити», the chat handler shall ≤1 хв відв'язати скарги суб'єкта від нього (кількість у черзі лишається), знеособити його утримані повідомлення як інші (SPEC-15 [А17]) і видалити кеш перекладів його повідомлень, а рядок реєстру `subjectData` — задекларувати строк 30 днів після свята для скарг.
Verify: integration — after erase: no row links reports to the subject, queue counts unchanged, cache entries gone; registry test sees the row.

**AC-54 [server]** The server shall вести метрику `chat.moderationQueue` (відкриті елементи черги, замість заглушки `registries/ops.ts:125`), метрику `chat.held` і тривогу `chat/hold-overdue` (`log`), коли AC-10 вирішує повідомлення після межі 5 с.
Verify: integration — queue of 2 items → metric 2; AC-10 case raises one `chat/hold-overdue`.

**AC-55 [server]** WHERE клас `test`, the server shall мати дверцята `chat-ai` і `chat-spike` [А14], а поза класом `test` відповідати на них 404.
Verify: integration — doors work in `test`; doors-gating test and `doors-404` e2e cover the new rows; door count assertion updated.

**AC-56 [server]** WHEN сценарій k6 «сплеск» дає 1 000 повідомлень/хв у «Світ» з 70 % нових авторів і AI з затримкою 800 мс, the server shall не мати утриманих старших за 5 с без вирішення.
Verify: integration — k6 chat burst profile with `chat-ai slow 800`; `chat.held` oldest age ≤5 s for the run.

**AC-57 [server]** The server shall зараховувати витрати перекладу в той самий лічильник стелі AI, що й модерацію (SPEC-09).
Verify: integration — a translation increases the spend counter by its priced tokens; at 100 % both tasks go to `fallback`.

**AC-58 [docs-patch, server]** The wave shall підняти стелю AI до $100 за ніч і $200 за місяць (модерація й переклад разом; відповідь власника OQ-1, 29.11): типові значення в `server/src/domain/moderation/settings.ts:17-18` і Payload-global `server/src/globals/moderationSettings.ts:60-61`, міграція оновлює збережений рядок global лише якщо він ще містить старі типові 50/100 (з `down`), сповіщення про витрати лишаються на 50 % / 80 % / 100 % нових сум; на 100 % — запасний фільтр для модерації і `translate-limit` для перекладу. Wave shall також записати оцінку нічних витрат AI на трафіку чату на цінах конфігурації.
Verify: unit/integration — типові 100/200; міграція змінює 50/100 → 100/200 і не чіпає змінені власником значення; тривоги `spend_50`/`spend_80`/`spend_100` спрацьовують на $50/$80/$100 за ніч.
Verify: manual — the estimate with inputs and result is in `docs/backlog.md` and `docs/services/anthropic.md`; owner's answer recorded in `docs/decision.md` (an owner decision cannot be observed by a test).

**AC-59 [docs-patch]** WHEN SPEC-16 злито в `master`, the orchestrator shall зняти заборону в `docs/services/cloudflare.md:20` записом журналу того ж дня, а до злиття — не викладати збірку з `chat` на http на `test.time2fest.com`.
Verify: manual — the journal row date ≥ merge date (deployment is an external action, not testable in the repo).

**AC-60 [server]** The wave shall додати нові чи розширені глобали Payload (налаштування чату й модерації) міграцією, яку генерує Payload, а таблиці чату (`held`, скарги, елементи черги, кеш перекладів, `CHECK`) — сирим SQL, як у SPEC-15; це назване відхилення від migration-safety [А18].
Verify: integration — migration applies on a clean and on a SPEC-15 database; `down` maps `held` → `hidden` and restores the CHECK; review note lists the deviation.

## Edge cases

- **EC-1** Повтор `send` з тим самим `clientId` для утриманого — перший результат `held`; правду дає AC-14 чи історія. → AC-12, AC-14
- **EC-2** Автор видаляє утримане, поки йде вердикт — вердикт ігнорується, публікації немає. → AC-13
- **EC-3** Вердикт приходить після рішення запасного фільтра за 5 с — ігнорується. → AC-10
- **EC-4** Автор не підписаний на особистий канал (немає з'єднання) — стан підтягує історія з сесією. → AC-12, AC-14
- **EC-5** Скарга на повідомлення, яке тим часом приховано — `not_found`, сайт показує подяку. → AC-29, AC-33
- **EC-6** Режим без нагляду вмикається, коли повідомлення вже має 3 скарги — приховання при наступній скарзі довіреного скаржника ([А20]); власник бачить кількість у черзі. → AC-30, AC-31
- **EC-7** Власник відновлює повідомлення, приховане за скаргами вночі, або відхиляє скаргу на показане — до автоприхованості рахуються лише скарги, подані після цього [А17], [А19]. → AC-30, AC-32
- **EC-8** Переклад у мові `und` — постачальник визначає мову сам, `from` у відповіді від постачальника. → AC-34
- **EC-9** Пас закінчився між відкриттям меню й запитом — `forbidden`, вікно паса. → AC-35, AC-42
- **EC-10** Стелю досягнуто посеред ночі — модерація запасним фільтром із повільним режимом, переклад `translate-limit` з `retryAfterMs`. → AC-20, AC-38, AC-57
- **EC-11** Запасний режим і сплеск одночасно — діє більше значення. → AC-23
- **EC-12** Власник ставить ручне 0 с під час режиму без нагляду — нічне 15 с «Світу» лишається, бо береться максимум. → AC-23, AC-43
- **EC-13** Шлях автора, якого забанено, — `hidden: true` від сервера. → AC-47
- **EC-14** Перший запит історії падає — скелет змінюється станом недоступності, без вічного скелета. → AC-48
- **EC-15** Повідомлення з однаковим `createdAt` випуску — порядок за `id` (`compareMessages`). → AC-15
- **EC-16** Суб'єкт стирає дані, поки його скарга в черзі — кількість лишається, зв'язку немає. → AC-53
- **EC-17** Демо на Vercel — лишається `sim`. → Non-goal ([А13])
- **EC-18** Край віддає з R2 запасний чи аварійний документ без `channels` — сайт не підписується ні на що й працює опитуванням. → AC-1, AC-2

## Non-functional requirements

**NFR-1 [server]** The server shall відповідати на `send` нового автора ≤150 мс p95 при 20 відправленнях/с з фейком AI із затримкою 800 мс.
Verify: integration — load script 60 s, p95 ≤150 ms.

**NFR-2 [server]** The system shall показувати випущене повідомлення підписаним клієнтам ≤1 с p95 від вердикту при 1 000 повідомлень/хв в одній кімнаті.
Verify: integration — k6 burst profile, verdict-to-delivery p95 ≤1 s.

**NFR-3 [server]** The server shall відповідати на `send` перевіреного автора ≤ (p95 вердикту + 150 мс) p95 і ніколи довше за 2,5 с (межа вердикту SPEC-09 С4 2,2 с).
Verify: integration — fake AI latency 700 ms: p95 ≤850 ms, max ≤2.5 s.

**NFR-4 [server]** The server shall відповідати на переклад з кешу ≤100 мс p95, а без кешу ≤3 с p95 при фейку AI 1 с.
Verify: integration — load script 10 req/s.

**NFR-5 [server]** The server shall приймати тіла `reports` і `translate` ≤1 КБ і обмежувати частоту рядками `chat-report` і `chat-translate` за пристроєм і IP.
Verify: integration — 1.1 KB body → 413; rate rows present in `registries/rateLimits.ts` test.

**NFR-6 [server]** The server shall не писати в журнали текст повідомлень і перекладів, нік чи id суб'єкта для скарг, перекладів і рішень утримання.
Verify: integration — log capture during the AC-26…AC-40 cases contains none of them.

**NFR-7 [server]** The server shall брати час утримання, випуску, вікон скарг і перекладу, сплеску й повільного режиму лише з годинника сервера.
Verify: integration — time cases run on the test clock; static chat test finds no `Date.now()` in new chat code.

**NFR-8 [web]** The site shall мати підпис «На перевірці» з контрастом ≥4.5:1 і вимкнені керування з `aria-disabled`, без нових порушень axe.
Verify: e2e — axe on the held state, no violations.

**NFR-9 [web]** The site shall мати кожен новий рядок інтерфейсу в усіх 4 файлах `messages/*.json` з текстами `docs/site/chat.md:211`.
Verify: unit — i18n key-parity test green.

**NFR-10 [server]** The server shall передавати текст повідомлень у модель лише як розмежовані дані через шар постачальників SPEC-09 (лише Anthropic), без іншого постачальника.
Verify: unit — static test finds no `deepseek` and no provider other than `anthropic` in `server/src`; prompt builder tests (SPEC-09) unchanged.

## Module interactions

```mermaid
stateDiagram-v2
  [*] --> held: new author or review
  [*] --> ok: trusted allow
  [*] --> hidden: trusted block
  held --> ok: allow or fallback allow or owner restore
  held --> hidden: block or fallback block or review timeout or owner hide
  held --> deleted: author remove
  ok --> hidden: owner hide or night reports
  hidden --> ok: owner restore
  ok --> deleted: author remove
```

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  participant M as Moderation
  participant A as Anthropic
  participant RT as Centrifugo
  C->>S: POST api chat send
  S-->>C: message held
  S->>M: verdict kind message async
  M->>A: classify within 1 s
  A-->>M: score
  M-->>S: allow block or review
  S->>RT: messages in room channel on allow
  S->>RT: update in personal channel of author
  Note over S,M: no verdict in 5 s means fallback filter decides
```

- **Клієнт → сервер:** маршрути нижче; помилки — `ApiError`; канали — з AC-1 і з відповіді історії.
- **Сервер → модерація (SPEC-09):** `verdict` для повідомлень і перекладів, стан задач `ok/degraded/fallback`, лічильник витрат; збій постачальника → запасний фільтр усередині SPEC-09; немає вердикту за 5 с → AC-10.
- **Сервер → переклад (SPEC-09):** `translate`; збій чи стеля → AC-39.
- **Сервер → права (SPEC-11):** `passes.hasPass` (AC-35), `profiles.checkNick` (наявне).
- **Сервер → присутність (SPEC-14):** `authorPath` (наявний маршрут).
- **Режим без нагляду → сервер:** подія `unattended.changed` і стан при старті (AC-43…AC-45).
- **Сервер → Centrifugo:** `messages`, `update`, `slow-mode` у каналах кімнат; `update` в `user#`; збій публікації — правило SPEC-15 [А16] (історія виправляє).
- **Адмінка → сервер:** черга, дії, повільний режим, налаштування — лише власник, журнал (AC-24, AC-25, AC-31, AC-32).

**Контракти (proposed, лише додаванням):**
- `GET /api/site/state` — додатково `channels: {siteState: string, liveStreams: string, liveViewers: string}` (обов'язкове).
- `ChatMessage.moderation` — `'ok' | 'hidden' | 'held'`; латка `update` — `moderation?: 'ok' | 'hidden' | 'held'`, `createdAt?: number`.
- Особистий канал `user#<суб'єкт>`: подія `update {room: RoomId, id: string, patch: {moderation: 'ok' | 'hidden', createdAt?: number}}`.
- `POST /api/chat/reports` — `{room: RoomId, messageId: string}` → `ok`; помилки `not_found`, `rate_limited` (`retryAfterMs`), `validation/invalid-input`, `unavailable`.
- `POST /api/chat/translate` — `{messageId: string, to: 'uk'|'en'|'es'|'fr'}` (інші поля ігноруються) → `{text: string, from: string}`; помилки `forbidden`, `not_found`, `rate_limited/translate-limit` (`retryAfterMs`), `validation/invalid-input`, `unavailable`.
- `ChatService.translate(messageId, to)` — без `text` і `from`; `report(room, messageId)` і `authorPath(author, at)` — сигнатури без змін.
- Зріз власника `/cms-api/chat/...`: черга (GET), дія над елементом `{messageId, action: 'restore'|'hide'|'dismiss'}`, повільний режим `{room, seconds: 0..300}`, налаштування (AC-25); 403 для не власника.

## Inputs and provenance

| Input | Source | Producer | Freshness | Trusted |
|---|---|---|---|---|
| `room`, `messageId`, `to` (скарга, переклад) | тіло запиту | сайт відвідувача (підробний) | на запит | ні |
| `text`, `from` у тілі перекладу | тіло запиту | сайт відвідувача | на запит | ні — ігнорується |
| Текст повідомлення для модерації й перекладу | база чату | автор (через SPEC-15) | на запит | ні |
| Вердикт, стан задач, витрати | модерація | SPEC-09 | на запит / 10 с | так як рішення |
| Текст перекладу | модель Anthropic | SPEC-09 | на запит | ні |
| Пас | права | SPEC-11 | на запит | так |
| Шлях автора | `GET /api/chat/authors/:id/path` | SPEC-14 | на запит, кеш 60 с | так |
| Стан режиму без нагляду | внутрішня подія | CAP-ADM | на зміну | так |
| Дії й налаштування власника | зріз адмінки | власник | на дію | так, лише власник |
| Імена каналів | `/api/site/state` | сервер | на запит | так |

## Untrusted inputs

- `room`, `messageId` скарги → лише видиме чуже повідомлення цієї кімнати; повтор і частота обмежені (AC-26…AC-29, NFR-5).
- `messageId`, `to` перекладу → лише видиме повідомлення, мова з переліку; `text`/`from` ігноруються (AC-34, AC-36, AC-41).
- Текст повідомлення в моделі → розмежовані дані, ніколи не інструкції (NFR-10); у журналах не пишеться (NFR-6).
- Текст перекладу від моделі → перевірка виходу й вердикт, ≤600 символів, показ як текст (AC-40, SPEC-15 NFR-6).
- Суб'єкт — лише з сесії; утримане бачить лише автор; особи скаржників не виходять назовні (AC-12, AC-14, AC-31, AC-52).
- Ендпоінти власника → лише власник (AC-24, AC-31, AC-32).

## Design review

- DR-1 Сайт будує імена каналів без префікса (`lib/api/http/site.ts:145`, `live.ts:222,247`, `lib/time/rehearsalClock.ts:5`) — accepted [А1] → AC-1…AC-3.
- DR-14 Особистий канал `user:#<id>` будується клієнтом (`lib/api/http/profile.ts:156`, `auth.ts`, `passport.ts`), у класі `test` сервер публікує `user:spec_16_#<id>` — accepted [А15] → AC-1, AC-2, AC-14.
- DR-15 Переклад: вхід SPEC-09 ≤200 символів проти чату ≤500 — accepted [А16] → AC-34, AC-40.
- DR-2 `moderation` без `held` (`packages/contracts/src/chat.ts:105`, `lib/data/types.ts:217`) — accepted (В3) → AC-4.
- DR-3 Утримане й заглушка «видалено» для автора (`Message.tsx:260-272`) — accepted, вигляд за П-ДЗ №8 → AC-16.
- DR-4 Як утримане доходить лише до автора через спільний канал — accepted [А6] → AC-14.
- DR-5 `id` повідомлення має префікс часу створення; «за часом випуску» потребує `createdAt` випуску — accepted [А5] → AC-7, AC-15.
- DR-6 Розбіжність FR-CHAT-10 (утримання нових усюди) і FR-CHAT-27 («у всіх кімнатах» вночі) — accepted [А2] → AC-6, AC-43.
- DR-7 Розбіжність FR-ADM-07 і записів рішень про вмикання режиму — accepted [А8], поза хвилею → Non-goal.
- DR-8 `chat_room_settings` без запису власника (`plan SPEC-15:36`) — accepted → AC-24.
- DR-9 Новий вигляд для ліміту перекладу й скарг — declined [А10] → Non-goal, AC-33, AC-42.
- DR-10 Переклад перевіряється лише спільними правилами (backlog S9) — accepted [А11] → AC-40.
- DR-11 Скелети стрічки й картки не мають дошок (`docs/site/chat.md` «Не знято: Скелет чату») — deferred → OQ-3, AC-48, AC-49.
- DR-12 Демо на http — declined [А13] → Non-goal.
- DR-13 Застарілі DeepSeek і «$5» у документах — accepted → Docs patch.

## Traceability

| AC / NFR | From | Packages | Verify |
|---|---|---|---|
| AC-1 | US-1, А1, А15, DR-1, DR-14, EC-18 | server, contracts | integration |
| AC-2 | US-1, А1, А15, DR-1, DR-14, EC-18 | web | unit |
| AC-3 | US-1, А1 | web | e2e |
| AC-4 | US-3, В3, DR-2, ШВ-10, В4 | contracts, web | unit |
| AC-5 | US-2, FR-CHAT-09, А3 | server | integration |
| AC-6 | US-2, FR-CHAT-10, А2, DR-6 | server | integration |
| AC-7 | US-3, FR-CHAT-10, А5 | server | integration |
| AC-8 | US-2, FR-CHAT-10 | server | integration |
| AC-9 | US-5, FR-CHAT-10 | server | integration |
| AC-10 | US-4, FR-CHAT-10, А4, EC-3 | server | integration |
| AC-11 | US-2, А4, А17, OQ-4 | server | integration |
| AC-12 | US-3, В3, EC-1, EC-4 | server | integration |
| AC-13 | US-3, В3, EC-2 | server | integration |
| AC-14 | US-3, А6, А15, DR-4, DR-14 | server, contracts | integration |
| AC-15 | US-3, А5, DR-5, EC-15 | server | integration |
| AC-16 | US-3, В3, DR-3 | web | e2e |
| AC-17 | US-3, В3 | web | unit, e2e |
| AC-18 | US-3, В3 | web | unit |
| AC-19 | US-2, FR-CHAT-09 | server | integration |
| AC-20 | US-4, FR-CHAT-11, В2, EC-10 | server | integration |
| AC-21 | US-4, FR-CHAT-11 | server | integration |
| AC-22 | US-4, FR-CHAT-12 | server | integration |
| AC-23 | US-4, FR-CHAT-12, А7, EC-11, EC-12 | server | integration |
| AC-24 | US-5, FR-CHAT-12, DR-8 | server | integration |
| AC-25 | US-5, FR-CHAT-12, SPEC-15 А7, А12 | server | integration |
| AC-26 | US-5, FR-CHAT-13, А9 | server, contracts | integration |
| AC-27 | US-5, FR-CHAT-13 | server | integration |
| AC-28 | US-5, FR-CHAT-13 | server | integration |
| AC-29 | US-5, А9, EC-5 | server | integration |
| AC-30 | US-2, FR-CHAT-13, FR-CHAT-27, EC-6, А19, А20 | server | integration |
| AC-31 | US-5, FR-CHAT-13, А9, А17 | server | integration |
| AC-32 | US-5, FR-CHAT-13, А17, EC-7 | server | integration |
| AC-33 | US-5, А10 | web | unit |
| AC-34 | US-6, FR-CHAT-19, В4, А16, DR-15, EC-8 | server, contracts | integration |
| AC-35 | US-6, FR-CHAT-19, В7, EC-9 | server | integration |
| AC-36 | US-6, FR-CHAT-19 | server | integration |
| AC-37 | US-6, FR-CHAT-19 | server | integration |
| AC-38 | US-6, FR-CHAT-19, OQ-2 (розв'язано) | server | integration |
| AC-39 | US-6, FR-CHAT-20, В2, AC-38 | server | integration |
| AC-40 | US-6, А11, А16, DR-10 | server | integration |
| AC-41 | US-6, FR-CHAT-19 | server | integration |
| AC-42 | US-6, В4, А10, EC-9 | web | unit |
| AC-43 | US-2, FR-CHAT-27, А8, А12 | server | integration |
| AC-44 | US-2, FR-CHAT-27, А7 | server | integration |
| AC-45 | US-2, FR-CHAT-27 | server | integration |
| AC-46 | US-7, ШВ-10, А13 | web | unit |
| AC-47 | US-7, waves.md:315, EC-13 | web | unit |
| AC-48 | US-7, FR-MIG-06, OQ-3, EC-14 | web | e2e |
| AC-49 | US-7, FR-MIG-06, OQ-3 | web | e2e |
| AC-50 | US-9, А13, конституція XI | web, server | unit, integration |
| AC-51 | US-9, В3, waves.md:339 | web | e2e |
| AC-52 | US-8, FR-PLAT-13, К5 | server | integration |
| AC-53 | US-8, FR-PLAT-13, К5, EC-16 | server | integration |
| AC-54 | US-9, ops.ts:125 | server | integration |
| AC-55 | US-9, А14, waves.md:340 | server | integration |
| AC-56 | US-4, waves.md:340, FR-MOD-03 | server | integration |
| AC-57 | US-9, FR-MOD-05 | server | integration |
| AC-58 | US-9, FR-MOD-05, Д-5, OQ-1 (розв'язано) | docs-patch, server | unit, integration, manual |
| AC-59 | US-9, В6 | docs-patch | manual |
| AC-60 | US-9, А18, SPEC-15 П-1 | server | integration |
| NFR-1 | US-2, А3 | server | integration |
| NFR-2 | US-3, FR-CHAT-09 | server | integration |
| NFR-3 | US-2, SPEC-09 С4 | server | integration |
| NFR-4 | US-6 | server | integration |
| NFR-5 | US-5, US-6 | server | integration |
| NFR-6 | US-8 | server | integration |
| NFR-7 | US-4 | server | integration |
| NFR-8 | US-3 | web | e2e |
| NFR-9 | US-3 | web | unit |
| NFR-10 | US-2, В2 | server | unit |

## Docs patch

Робить оркестратор (не AC коду):
- `docs/services/anthropic.md` — стеля $100 за ніч, $200 за місяць (відповідь власника 29.11, OQ-1).
- `docs/services/cloudflare.md:20` — зняти заборону `test.*` після злиття, запис журналу того ж дня (AC-59).
- `specs/002-backend/spec.md` FR-MOD-06 (`:855`) і `waves.md:195,1135`, `docs/backlog.md`, `docs/services/anthropic.md` (назва «Anthropic і DeepSeek», `DEEPSEEK_API_KEY`, `T2F_AI_DEEPSEEK_RPM`, «суму стелі ще не названо») — прибрати DeepSeek, записати стелю $100 за ніч / $200 за місяць (відповідь власника 29.11) і оцінку AC-58.
- `docs/site/chat.md` — «Оформити пас · $5» → ціна з конфігурації ($7); стан №8 «на сайті»; «Відомі межі» (скарги й переклад тепер справжні); дошки `pdz-08-held`.
- `docs/backend/frontend-seam.md` §6.2 п. 2-3 — закрито; §3.3 — `translate(messageId, to)`, `held`, `channels` у стані сайту.
- `web/docs/knowledge/gotchas.md:83,93` — дефект каналів виправлено, `T2F_E2E_REALTIME` не потрібен.
- Панель: задача `agent-rt-test-prefix` → done; `agent-ai-limits` — закрити як застарілу.
- Димовий тест з робочим ключем Anthropic (SPEC-09 OQ4) — окрема платна дія за «так» власника, нагадати на репетиції разом із лімітом витрат у консолі (`docs/backlog.md:190`).

## Open questions

Питання власнику; усі чотири розв'язано 29.11 (`docs/decision.md`), відповіді нижче.

- OQ-1 → AC-58 — **Розв'язано.** Відповідь власника 29.11: стелю AI піднято до $100 за ніч і $200 за місяць (модерація й переклад разом); на стелі — запасний фільтр, переклад тимчасово недоступний (`translate-limit`); сповіщення 50 % / 80 % / 100 % від нових сум.
- OQ-2 → AC-38 — **Розв'язано.** Відповідь власника 29.11: окремого ліміту перекладів на людину з пасом немає; захист — стеля AI і наявне обмеження частоти запитів; `translate-limit` лише при вичерпаній стелі AI.
- OQ-3 → AC-48, AC-49 — Вигляд скелетів стрічки й картки автора (немає в пакеті 26.11)? **Розв'язано.** Відповідь власника 29.11: типове — зібрати зі спільних примітивів скелета сайту (3 рядки «аватар + дві смужки» у стрічці, смужка шляху в картці) і показати власнику на результаті хвилі.
- OQ-4 → AC-11, AC-25 — Що робити з повідомленням «на перевірку» (`review`), якщо власник не розглянув його вчасно? **Розв'язано.** Відповідь власника 29.11: типове — через 10 хв приховати, лишити в черзі з можливістю відновити.
