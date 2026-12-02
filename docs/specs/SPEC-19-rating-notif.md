# Spec: Рейтинг і сповіщення — серверні сповіщення з фінансовими й «налаштуй акаунт», акаунт при купівлі паса, перемикання передстартового сайту (частина A); рейтинг шоу, сповіщення штампів, цілей, серій і відповідей, листи-нагадування (частина B)
Spec ID: SPEC-19
Status: approved
Supersedes: none

> `approved-with-defaults`: жодне питання власнику не блокує частину A; три відкриті питання (OQ-1…OQ-3) мають типові відповіді, які вже застосовано в AC і Non-goals. Власник може змінити будь-яку з них до злиття частини B (OQ-1, OQ-2) або до наступної редакції юридичних текстів (OQ-3). Маркерів невирішених питань немає.

**Злиття — двома частинами.** Кожен AC позначено `[A]` або `[B]` після пакетів. Частина A зливається першою (потрібна для перевірки магазину Creem цього тижня) і мусить працювати і в демо/повній збірці, і в передстартовій `build:prelaunch:domain` (`time2fest.com`, `lib/prelaunch`). Частина B — другим злиттям; дві смуги з різними файлами (`waves.md:981`).

## Джерела

- Хвиля: `D:/Work/Pets/Time2Fest/specs/002-backend/waves.md:396-406` (картка SPEC-19), передачі `:217` (клас листа в `domain/mail/ceiling.ts`), `:240` (умови нагадування, `profiles.schedule`, відписка через `profiles.patch`), `:316` (таблиця штампів, події `passport.stamp-granted`/`passport.merged`, ключі досягнень із сезоном), `:337`, `:343` (`chat.reply`, `rating-leader` через `chatSystemOf(deps).publishSystem`, e2e `us16-notifications`), `:981` (дві смуги), `:1037` (графік зберігає обраний пояс/місто).
- Вимоги: CAP-RATE, CAP-NOTIF (`specs/002-backend/spec.md:383-393`), FR-RATE-01…07, FR-NOTIF-01…08 (`:815-832`), FR-CLK-23 (Δ за замовчуванням 1,5 с на користь людини, `:541`), FR-CLK-05 (один модуль правил часу), FR-PROF-11, FR-MAIL-04/06, FR-PLAT-13, FR-PRIV-02.
- Рішення власника 2026-12-01 (`docs/decision.md:9-54`).
- Нотатки: `spec-19/research.md` (дайджест 3 дослідників, 2026-12-02, `master` dd55e4cb; далі «дайджест»), `prelaunch-features/handoff-spec19.md` (перехід передстартових сповіщень на сервер; далі «передача»).
- Шов: `docs/backend/frontend-seam.md` §3.9 (рейтинг), §3.10 (сповіщення), §3.11; ШВ-13.
- Шаблон формату: `docs/specs/SPEC-17-creem-pass.md`.

## Рішення власника

- **В1.** (2026-12-01) Купівля паса без входу створює акаунт на вказану пошту; при оформленні це сказано; після оплати акаунт створюється сам (`decision.md:21-25`). → AC-21…AC-27
- **В2.** (2026-12-01) Після оплати — дві плашки: «Оплату підтверджено» і «Налаштуй акаунт» (ім'я, країна → нік і прапор профілю); ті самі дві події — у сповіщеннях сайту (`decision.md:25`). → AC-16, AC-29…AC-31
- **В3.** (2026-12-01) Фінансові сповіщення — лише на сайті, завжди увімкнені, на пошту не йдуть; розділ «Фінансові»: оплату зараховано (пас активний), заявку на повернення прийнято / повернення в обробці, повернення здійснено (пас вимкнено), автоповернення (другий пас, невідповідність суми, оплата після видалення акаунта) (`decision.md:26, 50-54`). → AC-15…AC-20
- **В4.** (2026-12-01) На пошту — лише початок трансляцій (FR-NOTIF-08) і отримання штампа (`decision.md:26`). Лист про штамп не має вимог і обсягу → OQ-1. → AC-58…AC-62, OQ-1
- **В5.** (2026-12-01) Лист-підтвердження згоди після покупки лишається; квитанцію надсилає Creem (`decision.md:31`). → AC-32
- **В6.** (2026-12-01) Фінансові сповіщення й акаунт при купівлі — одна задача 2.12 (`decision.md:15`). → поділ на частини A/B
- **В7.** Монетизація — лише пас $7; без реклами й підписки (`CLAUDE.md`). → Non-goals
- **В8.** Політика YouTube: без винагород за перегляд — голос і штамп лише за присутність (`CLAUDE.md`). → AC-41
- **В9.** Передстартовий сайт — лише наявні компоненти й дизайни (`web/CLAUDE.md`). → AC-17, AC-21, AC-29
- **В10.** Перемикач листів-нагадувань — за замовчуванням вимкнено (питання власнику Q2, дайджест E). → AC-58

## Рішення сесії

Кожне — рішення сесії `[А]`; ведучий хвилі може змінити; кожне перевіряється в AC або NFR.

- **[А1] Нові види сповіщень `pay` і `account` — «службові»:** вони входять у перелік видів сповіщення, але **не** входять у `NotifSettings.kinds` (форма налаштувань не змінюється: `enabled` + п'ять видів `live|stamp|reply|goal|streak`). Службові створюються незалежно від `enabled` і видів, ніколи не йдуть листом. → AC-1, AC-17, AC-18
- **[А2] Дані, не тексти:** сервер кладе в `params` лише id, коди, числа й причини (напр. `eventId`, `flagCode`, `midnight`, `change`, `reason`); тексти й назви міст/країн будує сайт мовою сторінки з каталогу (`notif.items.<kind>`). Подію, якої немає в каталозі клієнта, сайт показує загальним текстом виду. Наявні `params` імітації з готовими назвами (`city`, `country`) замінюються на дані в тому ж кроці контракту. → AC-1, AC-35
- **[А3] Ключі зі сезоном:** `live:<season>:<eventId>`, `stamp:<season>:<eventId>`, `reply:<season>:<messageId>`, ключі досягнень як є (`goal:<season>:countries|zones:<n>`, `streak:<season>:<n>`, `waves.md:316`), `pay:<season>:<orderId>:<change>`, `account:<season>:setup`, `account:<season>:sign-in:<orderId>`. Ключ — це `Notif.id`; повтор не створює другого запису, і запис, обрізаний за межею 60, не воскресає до кінця сезону. → AC-9
- **[А4] Читання без сесії не створює гостя:** `GET /api/me/notifications` і `GET /api/me/notification-settings` без сесії відповідають порожнім списком і типовими налаштуваннями без нового суб'єкта й без cookie сесії; записи (`POST …/read`, `PATCH …settings`) — `subject: 'required'`, як `PATCH /api/me/profile`. → AC-4, AC-5
- **[А5] Фінансові події — з оплат через внутрішню подію після коміту** (сьогодні оплати публікують лише realtime `order` на канал `orders`, дайджест B): оплати публікують подію `payments.order-changed` (proposed), підписник сповіщень створює `pay`. Оплати не знають про сповіщення. → AC-15
- **[А6] «Заявку на повернення прийнято / в обробці» = наш сервер почав повернення** (внутрішній стан `refundRequested` або `refundDue`, причина `pass-owned|mismatch|account-deleted`): це і є «автоповернення» з причиною. Повернення, яке власник робить у кабінеті Creem за листом людини, сервер бачить лише як `refund.created` → одразу «Повернення здійснено, пас вимкнено»; окремого сигналу «заявку прийнято» для нього немає (відповідь людині — листом підтримки). → AC-15, AC-16, EC-6
- **[А7] Акаунт при купівлі — «оновлення гостя на місці»:** для оплаченого гостьового замовлення, якщо жоден користувач не має цієї пошти (без урахування регістру), гостьовий суб'єкт покупця стає акаунтом з тим самим id: пошта (нижній регістр), `emailVerified=false`, не анонімний; пас видається `{account: цей id}`. Штампи, графік, профіль і сповіщення гостя лишаються на місці — злиття не потрібне. Браузер покупця (з cookie гостьової сесії) після оновлення сесії бачить себе в акаунті. → AC-22
- **[А8] Пошта вже має акаунт:** покупця не впускаємо в чужий акаунт; лишається сьогоднішній пас пристрою з `paymentEmail` (приєднується при вході з підтвердженою поштою, SPEC-11 `attachOnSignIn`); плашка й сповіщення «Увійди з цією поштою, щоб пас був в акаунті». → AC-23
- **[А9] Захист жертви чужої пошти:** перше успішне підтвердження пошти кодом для акаунта, створеного купівлею, відкликає всі сесії цього акаунта, створені до підтвердження (зокрема сесію браузера покупця). → AC-25
- **[А10] Другий пас на ту саму пошту:** перевірка `pass-owned` при видачі враховує й пас на непідтвердженому акаунті, створеному купівлею з тією самою поштою (сьогодні `passOwnedByEmail` бачить лише підтверджені, `server/src/rights/passes.ts:154-161`). → AC-26
- **[А11] Як сайт дізнається про результат для акаунта:** статус замовлення в дроті отримує необов'язкове поле `accountNotice: 'setup' | 'sign-in'` (proposed), лише власнику замовлення; плашки читають його, а не вгадують із сесії. → AC-28, AC-29
- **[А12] Профільний крок — наявний:** «Налаштуй акаунт» відкриває `ProfileForm` (нік + прапор, «Готово»/«Пізніше») тим самим механізмом, що `GoogleNotice` у `components/checkout/ReturnNotice.tsx:112-142`: вікно на повному сайті, сторінка `/signup/` з `rememberWelcome` на передстартовому (там `AuthWindow` — заглушка). → AC-29
- **[А13] `live` на передстартовому сайті — серверна задача за 15 хв до півночі** для подій із `profiles.schedule` суб'єктів з активним пасом (FR-NOTIF-01, правило «не пізніше ніж за 15 хв»), правило вікна — спільне `isInReminderWindow` з `@time2fest/rules/time`; ранній `live` за подією `live.changed` — частина B. → AC-35, AC-57
- **[А14] Злиття гостя:** записи — об'єднання за ключем, прочитано = прочитано хоч в одному, лишаються 60 найновіших; налаштування — акаунта, якщо вони не типові, інакше гостя. Голоси — пізніший на подію (FR-RATE-06). → AC-12, AC-49
- **[А15] Перенесення налаштувань пристрою (передача п.1):** при першому завантаженні передстартової збірки з серверним адаптером і наявною сесією (гість чи акаунт) сайт читає `t2f:notif:v1`; якщо сервер віддає типові налаштування, а локальні — ні, шле `PATCH`; ключ видаляє в будь-якому разі; вхідні не переносить. → AC-34
- **[А16] Рейтинг — правила в спільному модулі:** вікно (`ratingCloseAt`, `RATING_OPEN_AFTER` 15 с, `isRatingOpenFor`) і Δ FR-CLK-23 — з `packages/rules/src/time`; зважена оцінка (`m = RATING_TRUST = 200`, `lib/rating/rating.ts:20,62`) переїжджає в `packages/rules`, щоб сайт і сервер рахували однаково; «оцінювана подія» = `isMainCelebration && type !== 'countdown-only'` (`lib/passport/passport.ts:46-49`). → AC-41…AC-46
- **[А17] Знімок рейтингу:** публікується в канал `rating` не частіше разу на 30 с і не рідше разу на 60 с, поки є зміни; `GET /api/rating` — публічний маршрут з `s-maxage=15`. → AC-47, AC-48
- **[А18] Лист-нагадування — свій клас `reminder`** у `domain/mail/ceiling.ts`; поступається кодам (поріг 80 % основного постачальника, як `other`), але не відмовляється безумовно, як `other`. → AC-61
- **[А19] Тексти** — ключі в усіх 4 файлах `messages/{uk,en,es,fr}.json`; es/fr можуть нести англійський текст до SPEC-25 (практика SPEC-17, Non-goals). → NFR-8

## Problem and user

Дзвіночок сьогодні живе лише в браузері: імітація (`lib/api/sim/notifications.ts`, `t2f:notif:v1`) на повному сайті й пристрійний адаптер на передстартовому (`lib/prelaunch/deviceNotifications.ts`), тож на двох пристроях — різні сповіщення, а нагадування `live` робить вкладка (`components/prelaunch/ReminderWatcher.tsx`) — закрито вкладку, нема нагадування (дайджест A). Людина, що купила пас на `time2fest.com` без входу, отримує пас «лише на цьому пристрої» (`messages/uk.json:1725`) і не бачить на сайті ні оплати, ні повернення — власник після тестової покупки вирішив інакше (В1–В3). Для перевірки магазину Creem сайт мусить чесно показувати фінансові події й мати акаунт покупця. Рейтинг шоу існує лише в імітації (`lib/api/sim/rating.ts` ніколи не помиляється): немає перевірки штампа, вікна, зваженої оцінки на сервері, «нового лідера» й листів-нагадувань за 15 хв (FR-RATE-*, FR-NOTIF-08).

## Goals / Non-goals

**Goals (A):** домен `notifications` на сервері (сховище, маршрути, особистий канал, налаштування, прочитання, 60 останніх, ключі із сезоном, вимкнений вид, злиття гостя, дані суб'єкта); службові види `pay` і `account`; акаунт при купівлі паса й дві плашки; перемикання передстартового сайту на серверні сповіщення з серверним `live`.
**Goals (B):** рейтинг FR-RATE-01…07 на сервері й `http`; сповіщення `stamp`, `goal`, `streak`, `reply`, ранній `live`; листи-нагадування FR-NOTIF-08 з відпискою й класом листа; e2e `us16-notifications` увімкнено.

**Non-goals:**
- Лист «отримано штамп» — у цій хвилі немає (типова відповідь OQ-1); лише дзвіночок. Передача — нижче (Docs patch).
- Push у браузер (FR-NOTIF-06).
- Фінансові й акаунтні сповіщення листом (В3); окремий лист «вітаємо, акаунт створено» — не надсилаємо, лишається лист згоди (В5) і квитанція Creem.
- Кнопка «Повернути» на сайті й серверний стан «заявку прийнято» для повернень за листом людини ([А6], SPEC-17 [А11]).
- Нові компоненти чи макети: «Фінансові», плашки, порожні стани — з наявних (В9); стани завантаження/помилки дзвіночка — наявні дошки `10-notif-loading/-error` (шов §3.10), без нового дизайну.
- Перенесення вхідних пристрою на сервер (передача п.2).
- Платні рівні, тости, підписка, нагороди за перегляд (В7, В8).
- Повні переклади es/fr нових рядків — SPEC-25 ([А19]).

## User stories

- **US-1** Як людина з двома пристроями, я бачу ті самі сповіщення, прочитання й налаштування всюди за ≤3 с. → AC-4…AC-14
- **US-2** Як покупець паса, я бачу в дзвіночку «оплату зараховано», а при поверненні — «в обробці» з причиною й «повернено, пас вимкнено», і вимкнути ці сповіщення не можу. → AC-15…AC-20
- **US-3** Як покупець без входу, я знаю наперед, що на мою пошту буде створено акаунт, після оплати опиняюсь в акаунті й одним кроком задаю нік і прапор. → AC-21, AC-22, AC-28…AC-32
- **US-4** Як людина, чию пошту хтось ввів при купівлі, я при першому вході відрізаю всі чужі сесії. → AC-25
- **US-5** Як власник, я не продаю другий пас на ту саму пошту й не впускаю покупця в чужий акаунт. → AC-23, AC-24, AC-26, AC-27
- **US-6** Як відвідувач `time2fest.com` з пасом, я отримую нагадування за 15 хв до півночі з графіка, навіть коли вкладку було закрито. → AC-33…AC-39
- **US-7** Як глядач зі штампом, я ставлю 1–5 зірок у вікні після півночі й бачу однаковий для всіх рейтинг. → AC-40…AC-52
- **US-8** Як учасник ночі, я отримую сповіщення про штамп, ціль, серію й відповідь у чаті. → AC-53…AC-57
- **US-9** Як власник паса з підтвердженою поштою, я отримую один лист за 15 хв до півночі з графіка і відписуюсь одним кліком. → AC-58…AC-63
- **US-10** Як суб'єкт даних, я отримую й стираю свої сповіщення, налаштування й голоси. → AC-13, AC-50

## Acceptance criteria (EARS)

**Пакети:** `server` (`server/`), `contracts` (`packages/contracts/`), `rules` (`packages/rules/`), `web` (`lib/`, `components/`, `app/`, `stores/`, `messages/`, `tests/`, `next.config.ts`, `scripts/prelaunch/`), `edge` (`workers/edge/`, публічні маршрути), `infra` (`infra/ops/`).

### A — Контракт і адаптер `notifications` (ШВ-13, FR-NOTIF-04)

**AC-1 [contracts, web] [A]** The contracts shall містити домен `notifications` (типи, схеми, охоронець) з видами `live|stamp|reply|goal|streak|pay|account`, `NotifSettings` лише з п'ятьма перемикними видами [А1], `params` як дані за [А2] (по виду: `live {eventId, flagCode, midnight}`, `stamp {eventId, flagCode}`, `reply {messageId, nick, text}`, `goal {count, what}`, `streak {count}`, `pay {change, reason?, orderId}`, `account {action}`), а `lib/api/contracts/notifications.ts` реекспортує їх зі збереженням чистих редукторів `applyNotifEvent`/`applyNotifSettingsPatch`.
Verify: unit — schema/guard accept each kind's params and reject `pay` in `settings.kinds`; contract-surface baseline diff lists the domain move and the two new kinds only.

**AC-2 [web] [A]** The site shall мати `notifications` у `HTTP_DOMAINS` і адаптер `lib/api/http/notifications.ts` за зразком `lib/api/http/checkout.ts:52-181` (ін'єктований `fetch`, `credentials:'include'`, охоронець, `errorOf`, підписка на особистий канал `notif` з префіксом від сервера), а імітація — ті самі види, ключі й правила [А1]–[А3].
Verify: unit — adapter tests with injected fetch and a fake channel cover list, markRead ids/all, getSettings, updateSettings, `added|read|settings|snapshot` events and error mapping.

**AC-3 [web, server] [A]** The wave shall додати набір `tests/contract/notifications.suite.ts`, зелений на `sim` і на `http` проти сервера (за зразком `passport.suite`), з тестовими дверцятами для створення сповіщення.
Verify: integration — the suite is green on both adapters.

### A — Сервер: вхідні, прочитання, налаштування (FR-NOTIF-02…05)

**AC-4 [server] [A]** WHEN `GET /api/me/notifications` приходить із сесією, the server shall повернути до 60 записів суб'єкта, нові зверху; а без сесії — порожній список без створення суб'єкта й без `Set-Cookie` нової сесії [А4].
Verify: integration — 65 items seeded → 60 newest returned in order; anonymous request → `[]`, users count unchanged, no session cookie set.

**AC-5 [server] [A]** IF `GET /api/me/notification-settings` приходить без сесії, THEN the server shall повернути `DEFAULT_NOTIF_SETTINGS` без створення суб'єкта, а з сесією — збережені налаштування суб'єкта.
Verify: integration — anonymous → defaults, users count unchanged; after PATCH → stored values.

**AC-6 [server] [A]** WHEN `POST /api/me/notifications/read` приходить з `{ids}` або `{all:true}`, the server shall позначити прочитаними лише записи цього суб'єкта, мовчки пропускаючи чужі й невідомі id.
Verify: integration — subject A marks B's id → B's item stays unread; `{all:true}` marks only A's.

**AC-7 [server] [A]** WHEN `PATCH /api/me/notification-settings` приходить із частковим тілом, the server shall злити його з поточними налаштуваннями за `applyNotifSettingsPatch` і відхилити `validation/invalid-input` будь-яке поле поза `enabled` і п'ятьма видами.
Verify: integration — `{kinds:{reply:false}}` keeps other kinds; `{kinds:{pay:false}}` → 400.

**AC-8 [server, web] [A]** WHEN запис створено, прочитано чи налаштування змінено, the server shall опублікувати подію `added|read|settings` в особистий канал `notif` суб'єкта, щоб інша відкрита сесія того ж суб'єкта показала зміну ≤3 с.
Verify: integration — two sessions of one account; markRead in one → the other's inbox read state updates within 3 s (also NFR-1).

**AC-9 [server] [A]** IF запис із ключем, що вже був у суб'єкта цього сезону, створюється вдруге (зокрема після обрізання за межею 60), THEN the server shall не створити другий запис і не публікувати `added` [А3].
Verify: unit — key builder per kind includes season; integration — the same `stamp.granted` delivered twice → one item; 61st item pushes the oldest out, re-delivery of its key → no item.

**AC-10 [server] [A]** IF `enabled=false` або вид із п'яти перемикних вимкнено в момент події, THEN the server shall не створити запис цього виду й не створити його пізніше після ввімкнення.
Verify: integration — `live` off, live job runs → no item; turned on → still none for that key.

**AC-11 [server] [A]** The server shall обмежити маршрути сповіщень рядками лімітів (`notif-read`, `notif-settings`) і тілом ≤4 КіБ; `POST …/read` приймає ≤60 id.
Verify: integration — 61 ids → 400; limits rows present in `registries/rateLimits.ts` and asserted by the registry test.

**AC-12 [server] [A]** WHEN гість входить в акаунт (рядок `authLinks`), the server shall злити записи й налаштування гостя в акаунт за [А14] ідемпотентно.
Verify: integration — guest with 2 items (1 read) + account with 1 item and default settings → account has 3 items, read state kept, guest's settings; a second link call changes nothing.

**AC-13 [server] [A]** The server shall мати обробник даних суб'єкта (FR-PLAT-13) для сповіщень і налаштувань із рядком у `registries/subjectData.ts`: експорт віддає записи й налаштування, стирання видаляє їх.
Verify: integration — export contains items and settings; after erase both are gone; registry assertion passes.

**AC-14 [contracts, server] [A]** The server shall відповідати маршрутами `GET /api/me/notifications`, `POST /api/me/notifications/read`, `GET`/`PATCH /api/me/notification-settings` з формами контракту AC-1 (див. Module interactions).
Verify: integration — the contract suite (AC-3) on `http`.

### A — Фінансові сповіщення (В3)

**AC-15 [server] [A]** WHEN зміна замовлення закомічена — пас видано за оплатою (`paid`), сервер почав автоповернення (`refundRequested` або `refundDue` з причиною `pass-owned|mismatch|account-deleted`) чи замовлення стало `refunded` — the payments module shall опублікувати внутрішню подію `payments.order-changed` після коміту [А5].
Verify: integration — webhook processor with the Creem fake: paid → 1 event `paid`; mismatch → `refund-started` with reason `mismatch`; `refund.created` → `refunded`; replay of the same webhook → no second event.

**AC-16 [server] [A]** WHEN надходить `payments.order-changed`, the notifications module shall створити запис `pay` з ключем `pay:<season>:<orderId>:<change>`, `params {change: paid|refund-started|refunded, reason?, orderId}` і `href` на сторінку паса суб'єкту — власнику замовлення (акаунт, якщо пас на акаунті, інакше гостьовий суб'єкт).
Verify: integration — each of the three changes produces one item for the right subject; guest order → item in the guest's inbox, moves to the account on sign-in (AC-12).

**AC-17 [server, web] [A]** The system shall створювати записи `pay` і `account` незалежно від `enabled` і видів [А1], а вікно й сторінка кабінету показують групу «Фінансові» як завжди ввімкнену (перемикач увімкнено й заблоковано з поясненням) наявними компонентами `NotifSettings`.
Verify: integration — `enabled=false` → paid still creates `pay`; unit (RTL) — settings render «Фінансові» on and disabled; switching «Усі сповіщення» off leaves it on.

**AC-18 [server] [A]** The server shall ніколи не надсилати лист для записів `pay` і `account`.
Verify: integration — paid → test mailbox holds only the SPEC-17 consent letter.

**AC-19 [server] [A]** IF підписник сповіщень падає на події оплати, THEN the system shall повторити доставку з черги подій (outbox), створивши рівно один запис за ключем.
Verify: integration — subscriber throws once → retried → one item.

**AC-20 [server] [A]** IF суб'єкта замовлення стерто (причина `account-deleted`), THEN the notifications module shall не створювати запис, а лист автоповернення SPEC-17 лишається єдиним повідомленням.
Verify: integration — erased subject + late `checkout.completed` → no notification row, `passRefundAuto` sent once.

### A — Купівля паса після входу в картці оформлення (В1, В2; рішення 2026-12-02)

> Рішення власника 2026-12-02 (варіант А): пас купується лише після входу в картці оформлення. AC-21…AC-27 нижче замінили попередню версію (акаунт на неперевірену пошту після оплати); відпали [А7]–[А10] і `accountNotice:'sign-in'` — повний перелік у плані, «Spec clarifications».

**AC-21 [web] [A]** WHILE людина не увійшла, the checkout card on `/pass/` (повна й передстартова збірки) shall показувати замість поля пошти гостя наявні варіанти входу — «Продовжити з Google» і пошту з переходом до кроку коду з 6 цифр у тій самій картці — без згод і кнопки «Оплатити».
Verify: unit (RTL) — signed-out `PassBuy` renders the Google button and the email→code step, no guest `EmailField` hint, no consent checkboxes, no pay button; e2e — both builds.

**AC-21a [web] [A]** WHEN людина вводить у картці пошту й правильний код, the card shall увійти механізмом SPEC-10 (`POST /api/auth/email-otp/send-verification-otp`, `POST /api/auth/sign-in/email-otp`; нова пошта — новий акаунт, як при звичайному вході) і без перезавантаження сторінки показати форму того, хто увійшов: згоди й «Оплатити».
Verify: e2e — both builds with the test mailbox: email → code from the `auth-last-code` door → consent rows and the pay button visible in the same card, URL unchanged.

**AC-21b [web] [A]** WHEN людина обирає в картці «Продовжити з Google», the site shall вести наявний вхід Google з поверненням на ту саму сторінку пасу (на передстартовому сайті — мовну `/<мова>/pass/`), де картка показує форму того, хто увійшов.
Verify: unit — the Google start is called with the pass page as `returnPath` (prelaunch: the localized path from `passReturnPath()`); e2e (full build, Google test door `auth-google-user`) — return lands on `/pass/` signed in with the consent rows visible.

**AC-21c [web] [A]** IF акаунт, що увійшов у картці, уже має активний пас (зокрема приєднаний пас пристрою за AC-25), THEN the card shall показати наявний стан «Пас уже є» замість оплати.
Verify: unit (RTL) — signed-in with `hasPass` → existing «already have» state, no pay button.

**AC-22 [server] [A]** IF `POST /api/checkout` для паса приходить без сесії акаунта (гість або без сесії) чи від акаунта без підтвердженої пошти, THEN the server shall відповісти `unauthorized`/`sign-in-required` без створення замовлення й без звернення до Creem.
Verify: integration — guest session → 401 `sign-in-required`, orders count unchanged, fake Creem request log empty; account with `email_verified=false` → the same.

**AC-23 [contracts, server] [A]** WHEN акаунт із підтвердженою поштою починає оплату, the server shall брати пошту замовлення й передзаповнення Creem лише з акаунта (нижній регістр), а тіло старту не має поля пошти (поле `email` у тілі → `validation/invalid-input`).
Verify: unit — start body schema rejects `email`; integration — order `email` = account email lower-cased; fake `POST /v1/checkouts` carries that email.

**AC-24 [web] [A]** IF старт оплати повертає `sign-in-required` (сесія скінчилась між входом і оплатою), THEN the card shall повернутись до кроків входу AC-21 без повідомлення про помилку оплати.
Verify: unit — store test: `start` → `unauthorized/sign-in-required` → card phase = sign-in, no `startError`.

**AC-25 [server] [A]** WHEN гість, у якого на цьому пристрої є пас, куплений раніше без входу (SPEC-17, з `paymentEmail`), входить у картці, the server shall приєднати цей пас до акаунта наявним механізмом (`linkGuest` / `attachOnSignIn`) у тому ж запиті входу.
Verify: integration — device pass held by a guest → code sign-in from that device → `/api/me` of the account shows the pass active, one active pass; a second sign-in changes nothing.

**AC-26 [web] [A]** The prelaunch build shall мати вхід у картці пасу (`PASS_SIGN_IN = true` у `lib/prelaunch/noApi/passBuyLinks.ts`) без вікна входу (`AuthWindow` лишається заглушкою: «Вже маєш акаунт?» перемикає картку на крок входу на місці) і без нових сторінок.
Verify: unit — prelaunch `PassBuy` signed-out shows the sign-in steps in the card, no call to `openAuth`; `scripts/prelaunch/check.mjs` green.

**AC-27 [server, web] [A]** WHEN замовлення стає `paid`, а профіль акаунта-покупця не має ніка, the system shall віддати власнику замовлення `accountNotice: 'setup'` у статусі замовлення й створити запис дзвіночка `account:<season>:setup` (`params {action:'setup'}`); з ніком — жодного з них.
Verify: integration — paid by an account without nick → `GET /api/orders/:id` carries `accountNotice:'setup'`, one `account` item; with nick → neither; e2e — return shows «Оплату підтверджено» + «Налаштуй акаунт», bell shows `pay` and `account`.

**AC-27a [web] [A]** The site shall не мати шляху оплати паса гостем: гостьова форма з полем пошти, `pay.passOwned` за поштою гостя й підказки `pass.buy.emailHint`/`emailHintStream` прибрані з картки.
Verify: unit — static/RTL: `GuestForm` email path removed; no `submitEmail` in `stores/pass.ts`; i18n keys unused → removed in all 4 files.


**AC-28 [contracts, server, web] [A]** The order status wire shall мати необов'язкове поле `accountNotice: 'setup'` (proposed), яке сервер віддає лише власнику замовлення для `paid`, коли профіль акаунта-покупця не має ніка (AC-27) [А11].
Verify: unit — schema accepts both values and absence; integration — `GET /api/orders/:id` of the owner carries it, a foreign subject gets `not_found` (SPEC-17 AC-26 unchanged).

**AC-29 [web] [A]** WHEN повернення з оплати показує `paid` і `accountNotice='setup'`, `ReturnNotice` shall показати під «Оплату підтверджено» другу наявну смугу «Налаштуй акаунт» з дією, що відкриває `ProfileForm` (вікно на повному сайті, `/signup/` на передстартовому [А12]); а для `'sign-in'` — смугу «Увійди з цією поштою, щоб пас був в акаунті» з посиланням на вхід.
Verify: e2e — full and prelaunch builds with the Creem fake: signed-out buy → return → both strips visible; the action opens the nick+flag step (window / `/signup/` page); `sign-in` case shows the sign-in strip.

**AC-30 [web] [A]** WHEN замовлення стає `paid` з `accountNotice='setup'`, the site shall перечитати сесію (на передстартовому — `PaymentSync` → `refreshDeviceSession`) так, щоб шапка показала акаунт ≤3 с.
Verify: e2e — after return the header shows the signed-in state within 3 s without manual reload.

**AC-31 [web] [A]** IF у профілі вже є нік, або людина закрила смугу «Налаштуй акаунт», THEN the site shall її не показувати, а запис `account` у дзвіночку лишається.
Verify: unit (RTL) — strip hidden with a nick; e2e — close → reload `?order=` → strip gone, bell item present.

**AC-32 [server] [A]** The server shall надсилати після покупки лише наявний лист згоди SPEC-17 (без нового листа про акаунт), на пошту замовлення.
Verify: integration — test mailbox after paid with account creation = one consent letter.

### A — Перемикання передстартового сайту (передача)

**AC-33 [web] [A]** The prelaunch build shall брати `notifications` з адаптера `http`: псевдонім `@/lib/api/http/prelaunchFactories` (`next.config.ts:101`), `lib/api/http/prelaunchFactories.ts`, `lib/prelaunch/noApi/httpFactories.ts` і `lib/prelaunch/deviceNotifications.ts` прибрано, а `scripts/prelaunch/check.mjs` дозволяє `/api/me/notifications*` і `/api/me/notification-settings`.
Verify: unit — static check finds no `deviceNotifications`/`prelaunchFactories` imports; prelaunch check script green; e2e — prelaunch bell lists a server-created item.

**AC-34 [web] [A]** WHEN передстартова збірка вперше завантажується із сесією і знаходить `t2f:notif:v1`, the site shall перенести налаштування за [А15] і видалити ключ.
Verify: unit — server defaults + local `live:false` → one PATCH then key removed; server non-default → no PATCH, key removed; broken JSON → no PATCH, key removed.

**AC-35 [server] [A]** WHEN до півночі події з `profiles.schedule` суб'єкта з активним пасом лишається 15 хв (`isInReminderWindow`), the server shall створити запис `live:<season>:<eventId>` з `params {eventId, flagCode, midnight}` і `href` сторінки країни, з урахуванням AC-9 і AC-10 [А13].
Verify: integration — test clock: subject with pass and 2 scheduled events → 2 items at T−15 min; subject without pass → none; repeated job ticks → no duplicates.

**AC-36 [server] [A]** IF задача `live` спрацювала пізніше за північ події (простій), THEN the server shall не створювати запис для цієї події.
Verify: integration — clock jumps past midnight → no item for that event.

**AC-37 [web] [A]** The site shall не мати клієнтського генератора нагадувань: `components/prelaunch/ReminderWatcher.tsx` і `lib/prelaunch/reminders.ts` прибрано з передстартової збірки.
Verify: unit — static check: no import of `ReminderWatcher`/`prelaunch/reminders`; prelaunch build bundle has no `isInReminderWindow` caller in `components/`.

**AC-38 [server] [A]** IF пас суб'єкта відкликано до T−15 хв, THEN the server shall не створювати `live` для його графіка.
Verify: integration — refund before the window → no item.

**AC-39 [web] [A]** The prelaunch build shall показувати в дзвіночку записи `pay` і `account` з текстами з `notif.items.pay.*`/`notif.items.account.*` усіма 4 мовами й лічильником 1–99/99+.
Verify: e2e — prelaunch buy → bell count ≥2, texts «Оплату зараховано, пас активний» and «Налаштуй акаунт» shown; settings show «Фінансові» always on.

### B — Рейтинг (FR-RATE-01…07)

**AC-40 [contracts, web, server] [B]** The contracts shall містити домен `rating` (типи, схеми, охоронець, причини `no-stamp|closed|not-open|not-rated`), а сайт — адаптер `lib/api/http/rating.ts`, `rating` у `HTTP_DOMAINS` і набір `tests/contract/rating.suite.ts`, зелений на `sim` і `http`.
Verify: integration — suite green on both adapters; unit — adapter tests with injected fetch.

**AC-41 [server] [B]** WHEN суб'єкт зі штампом події (таблиця штампів, будь-який вид видачі) у відкритому вікні шле `PUT /api/me/rating-votes/:eventId {stars}` з цілим 1–5, the server shall зберегти один голос на суб'єкта й подію, замінюючи попередній (FR-RATE-01).
Verify: integration — vote 3 then 5 → one row, stars 5, aggregate counts 1 vote.

**AC-42 [server] [B]** IF суб'єкт не має штампа події, THEN the server shall відповісти `forbidden`/`no-stamp` і не змінювати голоси.
Verify: integration.

**AC-43 [server, rules] [B]** IF голос приходить раніше за північ події + 15 с − Δ (FR-CLK-23), THEN the server shall відповісти `conflict`/`not-open`.
Verify: unit — rules boundary table at +15 s −Δ −1 ms / −Δ; integration — test clock.

**AC-44 [server, rules] [B]** IF голос приходить пізніше за `ratingCloseAt` + Δ, THEN the server shall відповісти `conflict`/`closed`.
Verify: unit — boundary at close +Δ and +Δ +1 ms; integration — test clock.

**AC-45 [server] [B]** IF подія не оцінюється (не головне святкування або `countdown-only`), THEN the server shall відповісти `forbidden`/`not-rated` (FR-RATE-07) [А16].
Verify: integration — contract suite case.

**AC-46 [server] [B]** IF `stars` не ціле 1–5 або `eventId` невідомий, THEN the server shall відповісти `validation/invalid-input` або `not_found` відповідно.
Verify: integration.

**AC-47 [server, rules] [B]** The server shall рахувати для кожної оцінюваної події середнє, кількість, зважену оцінку (`m = 200`, спільна функція з сайтом) і місця, а `GET /api/rating` віддає `RatingBoard` (`rows`, `totalVotes`, `closeAt`, `closed`) з `Cache-Control: public, s-maxage=15` як публічний маршрут краю, а `GET /api/me/rating-votes` — голоси суб'єкта (`mine`).
Verify: unit — the shared weighted function gives the same numbers as `lib/rating` fixtures; integration — places for ties ordered by votes then event id; edge public-route row present.

**AC-48 [server, infra] [B]** WHILE вікно рейтингу відкрите й голоси змінюються, the server shall публікувати знімок рядків у публічний канал `rating` не частіше разу на 30 с і не рідше разу на 60 с [А17].
Verify: integration — test clock: votes every second for 3 min → 3–6 publications, gaps 30–60 s; no votes → none; Centrifugo namespace `rating` present in `infra/ops/node/compose.yml`.

**AC-49 [server] [B]** WHEN лідер рейтингу змінюється, the server shall надіслати системне повідомлення `rating-leader {eventId, city, flagCode, score}` у кімнату «Світ» через `chatSystemOf(deps).publishSystem` не частіше разу на годину; зміна в межах години не публікується окремо, а наступне повідомлення несе лідера на свою мить.
Verify: integration — test clock: three leader changes within 40 min → one message; change after 61 min → second message.

**AC-50 [server] [B]** WHEN гість входить в акаунт, the server shall злити голоси гостя: на подію лишається пізніший голос (FR-RATE-06), ідемпотентно; той самий обробник даних суб'єкта (FR-PLAT-13) має рядок для голосів (експорт; стирання прибирає голоси з агрегатів при наступному знімку).
Verify: integration — guest vote later than account vote → guest's stars kept; erase → vote gone, next snapshot without it.

**AC-51 [web] [B]** The site hook `vote` shall повертати причину відмови з контракту, а наявні компоненти рейтингу — показувати наявні стани без нових текстів, окрім ключа причини в повідомленні про невдачу.
Verify: unit — hook returns `no-stamp`/`closed`/`not-open`/`not-rated` from the http adapter error.

**AC-52 [web] [B]** WHERE подія ще не має голосів, the rating page shall показувати її за типовою відповіддю OQ-2: у кінці списку без місця й зірок, з наявним текстом «Ще немає оцінок».
Verify: unit (RTL) — row with `votes:0` renders last, no place number.

### B — Сповіщення штампів, цілей, серій, відповідей, ранній `live`

**AC-53 [server] [B]** WHEN надходить `passport.stamp-granted`, the server shall створити `stamp:<season>:<eventId>` (`params {eventId, flagCode}`, `href` паспорта), а для кожного ключа з `newKeys` — `goal`/`streak` з цим ключем.
Verify: integration — a stamp crossing 3 countries → `stamp` + `goal:<season>:countries:3`.

**AC-54 [server] [B]** WHEN надходить `passport.merged`, the server shall створити `goal`/`streak` для `newKeys` без запису `stamp`.
Verify: integration.

**AC-55 [server] [B]** WHEN надходить `chat.reply` і автор оригіналу (`toSubject`) має активний пас і ввімкнений `reply`, the server shall створити `reply:<season>:<messageId>` з `params {messageId, nick, text}`, де `text` обрізано до 90 символів (FR-NOTIF-07).
Verify: integration — author without pass → none; with pass → one; held message → item only after release (`waves.md:343`).

**AC-56 [web] [B]** The site shall показувати `nick` і `text` сповіщення `reply` як звичайний текст (екранування React), не як розмітку чи посилання.
Verify: unit (RTL) — `<img onerror>` in text renders literally.

**AC-57 [server] [B]** WHEN `live.changed` показує, що головне джерело події з графіка суб'єкта з пасом стало наживо раніше за T−15 хв, the server shall створити `live:<season>:<eventId>` одразу (той самий ключ — AC-35 не дублює).
Verify: integration — live flip at T−40 min → item at once; T−15 job → no second item.

**AC-58 [web] [B]** The e2e `us16-notifications` shall бути ввімкненим і зеленим на `http`.
Verify: e2e — spec not skipped, passes.

### B — Листи-нагадування (FR-NOTIF-08)

**AC-59 [server] [B]** WHEN до півночі моменту лишається 15 хв, the server shall надіслати один лист-нагадування акаунту з активним пасом, підтвердженою поштою й `settings.reminderEmails === true` (за замовчуванням вимкнено, В10), що перелічує всі події його графіка з цим моментом півночі; гостям і акаунтам без цих умов — нічого.
Verify: integration — test clock + test mailbox: eligible account with 2 events same midnight → 1 letter listing 2; unverified / no pass / toggle off / guest → 0.

**AC-60 [server] [B]** IF відправлення лише починається пізніше ніж через 5 хв після T−15 хв (простій, черга, стеля), THEN the server shall не надсилати лист цього моменту.
Verify: integration — clock jumps to T−9 min → no letter; metric `reminder.skipped-late` +1.

**AC-61 [server] [B]** The mail layer shall мати клас `reminder` у `domain/mail/ceiling.ts`: з 80 % денної стелі основного постачальника нагадування відмовляються, коди — ні [А18]; відмовлене нагадування не повторюється.
Verify: unit — ceiling table: `code` at 95 % → send, `reminder` at 80 % → refuse.

**AC-62 [server, web] [B]** WHEN людина відкриває посилання відписки з листа, the server shall записати `reminderEmails:false` через `profiles.patch` без входу; адреса посилання не містить пошти, id чи імені — лише непрозорий підписаний токен (FR-PRIV-02); лист має заголовки `List-Unsubscribe` і `List-Unsubscribe-Post` (один клік).
Verify: integration — GET/POST of the link flips the toggle, a tampered token → 400 and no change; URL regex finds no `@` and no subject id.

**AC-63 [server] [B]** The server shall гарантувати один лист на суб'єкта й момент півночі сезону (ключ із сезоном і моментом), навіть за повтору задачі чи двох вузлів.
Verify: integration — job run twice / two workers → one letter.

## Edge cases

- **EC-1** Людина ввела чужу пошту при купівлі — акаунт непідтверджений; власник пошти при першому вході відрізає сесію покупця (AC-25); пас лишається в акаунті цієї пошти; лист згоди йде на ту пошту. → AC-22, AC-25
- **EC-2** Покупець помилився в пошті (друкарська помилка) — увійти з іншого пристрою не зможе; на цьому браузері працює до виходу. Розв'язання — підтримка. → Non-goal (як SPEC-17), OQ-3
- **EC-3** Пошта вже має акаунт (зокрема інший непідтверджений, створений купівлею, із пасом) → AC-23 або AC-26.
- **EC-4** Гостя злито/стерто між стартом і вебхуком. → AC-24, AC-20
- **EC-5** Покупець увійшов в акаунт до вебхука — замовлення гостьове, суб'єкт уже злитий → AC-24; сповіщення `pay` гостя переходить злиттям (AC-12).
- **EC-6** Повернення за листом людини — сервер бачить лише `refund.created`. → [А6], AC-15, Non-goal
- **EC-7** Два вебхуки однієї пошти одночасно. → AC-27
- **EC-8** «Усі сповіщення» вимкнено, а пас оплачено. → AC-17
- **EC-9** Передстартовий відвідувач без сесії відкрив дзвіночок — не створюється гість. → AC-4, AC-5
- **EC-10** Локальні налаштування пристрою й інший пристрій уже змінив серверні. → AC-34
- **EC-11** Простій сервера під час T−15 хв / після півночі. → AC-36, AC-60
- **EC-12** Подія з графіка, якої немає в каталозі передстартового сайту. → [А2]
- **EC-13** Голос рівно на межі відкриття/закриття. → AC-43, AC-44
- **EC-14** Лідер змінюється тричі за годину. → AC-49
- **EC-15** Відповідь у чаті утримано модерацією. → AC-55
- **EC-16** Нагадування на межі стелі листів. → AC-61, NFR-7
- **EC-17** Подія без жодного голосу. → AC-52, OQ-2
- **EC-18** Сесії, відкликані після підтвердження, і відкритий `/pass/` покупця — наступний запит дає гостя, плашки зникають. → AC-25

## Non-functional requirements

**NFR-1 [server, web] [A]** The system shall доставляти зміну вхідних, прочитання й налаштувань на іншу сесію того ж суб'єкта ≤3 с p95 (FR-NOTIF-04).
Verify: integration — 50 changes measured across two sessions; p95 ≤3 s.

**NFR-2 [server] [A]** The server shall відповідати на `GET /api/me/notifications` ≤300 мс p95 при 60 записах і 200 запитах/с.
Verify: integration — local load run with seeded 60 items.

**NFR-3 [server] [A]** The system shall створювати запис `pay` ≤3 с p95 після коміту зміни замовлення.
Verify: integration — 50 webhooks with the fake; p95 ≤3 s from commit to row.

**NFR-4 [server] [A]** The server shall створювати `live` не пізніше 60 с після T−15 хв для 10 000 суб'єктів із пасом і графіком по 10 подій.
Verify: integration — seeded load on the test clock; last item ≤60 s after the window opens.

**NFR-5 [server] [B]** The server shall приймати голос ≤300 мс p95 при 200 голосах/с.
Verify: integration — k6 or local load run.

**NFR-6 [server, edge] [B]** The system shall віддавати `GET /api/rating` з краю (кеш ≤15 с), щоб на 1 000 запитів/с до сервера доходило ≤1 запиту на 15 с на вузол краю.
Verify: integration — edge test with the stub origin counts origin hits.

**NFR-7 [server] [B]** The wave shall задокументувати пікову добову оцінку листів-нагадувань = (акаунти з пасом × частка з увімкненим перемикачем × моментів півночі в графіку) і перевірити, що денна стеля (`T2F_MAIL_DAILY_CEILING` + `SMTP_FALLBACK_DAILY_CEILING`) ≥3× цієї оцінки (FR-MAIL-06); при меншій — тривога `mail/reminder-capacity` (`log`) на старті задачі.
Verify: unit — estimate function over seeded counts; integration — ceiling 100, estimate 40 → alarm raised.

**NFR-8 [web] [A, B]** The site shall мати кожен новий рядок (види `pay`, `account`, «Фінансові», дві плашки, підказка пошти, відписка) у `messages/{uk,en,es,fr}.json` [А19].
Verify: unit — i18n key parity test passes.

**NFR-9 [web] [A]** The new strips and the always-on group shall бути досяжні з клавіатури, а заблокований перемикач — мати `aria-disabled` і текст пояснення (WCAG 2.2 AA).
Verify: unit (RTL) — tab order reaches the strip action; switch has accessible name and description.

**NFR-10 [server] [A, B]** The server shall не писати пошту, текст відповіді чи токен відписки в журнали.
Verify: unit — log capture during AC-22, AC-55, AC-62 tests holds no email, text or token.

**NFR-11 [server] [A, B]** The server shall рахувати метрики `notif.created{kind}`, `notif.suppressed{reason}`, `reminder.sent|skipped-late|refused`, `rating.votes{result}`.
Verify: unit — counters increment in the respective tests.

## Module interactions

**Частина A — оплата створює акаунт і сповіщення:**
1. Сайт (гість) → `POST /api/checkout` (SPEC-17, без змін; підказка AC-21).
2. Creem → `POST /api/webhooks/creem` → оплати: `checkout.completed` → видача паса; перед видачею — рішення «акаунт»: немає користувача з поштою → оновлення гостя на місці (AC-22); є → пас пристрою (AC-23). Синхронно в обробці вебхука; збій → повтор із вхідної скриньки (SPEC-17).
3. Оплати → шина подій (outbox, після коміту) → `payments.order-changed` → підписник сповіщень → запис `pay`/`account` → особистий канал `notif` (асинхронно; збій підписника → повтор, AC-19).
4. Сайт покупця: `ReturnNotice` опитує `GET /api/orders/:id` (SPEC-17) → `paid` + `accountNotice` → дві смуги (AC-29) і перечитування сесії (AC-30). Канал недоступний → дзвіночок підтягує список при відкритті (`GET`).
5. Auth (Better Auth emailOTP) → перше підтвердження акаунта з купівлі → відкликання давніших сесій (AC-25). Збій відкликання → вхід відхиляється (fail-closed), людина повторює.

**Частина A — `live` за графіком:** планувальник моментів (SPEC-07) → задача `live` на T−15 хв → профілі (`profiles.schedule`) + права (активний пас) → записи → канал. Пропущене вікно після півночі → нічого (AC-36).

**Частина B:** `passport.stamp-granted`/`passport.merged` (SPEC-14) і `chat.reply` (SPEC-15) і `live.changed` (SPEC-12) → підписник сповіщень → записи. Рейтинг: `PUT` голосу → штампи (SPEC-14) + правила часу → голоси; задача знімка → `rating` канал (Centrifugo) і кеш краю; зміна лідера → `chatSystemOf(deps).publishSystem`. Нагадування: задача моментів → профілі + права + пошта акаунта → `mailOf(deps)` з класом `reminder` → постачальник; відмова стелі → не надсилається (AC-61).

**Контракти (proposed, крім позначених «є»):**

- `GET /api/me/notifications` → `200 {items: Notif[]}` (≤60, нові зверху); без сесії → `{items: []}`.
- `POST /api/me/notifications/read` body `{ids: string[≤60]} | {all: true}` → `204`; помилки `validation/invalid-input`, `rate_limited`.
- `GET /api/me/notification-settings` → `200 NotifSettings`; без сесії — типові.
- `PATCH /api/me/notification-settings` body `NotifSettingsPatch` (`enabled?`, `kinds?` з п'яти) → `200 NotifSettings`; помилки `validation/invalid-input`.
- Канал `notif:<prefix>user#<id>` (рядок реєстру є, `server/src/registries/channels.ts`; простір Centrifugo `notif` є, `infra/ops/node/compose.yml:61`) — події `NotifEvent` `added|read|settings|snapshot` (є в `lib/api/contracts/notifications.ts`).
- `Notif` (є) — `{id, kind, createdAt, read, params, href, flag?}`; `kind` + `pay`, `account`; `params` за AC-1.
- Внутрішня подія `payments.order-changed` `{subject, accountId|null, orderId, season, change: 'paid'|'refund-started'|'refunded', reason?: 'pass-owned'|'mismatch'|'account-deleted'|'merchant'|'dispute', accountNotice?: 'setup'|'sign-in'}`.
- `Order` статус (є, SPEC-17) + `accountNotice?: 'setup'|'sign-in'`.
- `GET /api/rating` (є в контракті, `lib/api/contracts/rating.ts`) → `RatingBoard` без `mine`, публічний; `GET /api/me/rating-votes` → `{mine: Record<eventId, stars>}`; `PUT /api/me/rating-votes/:eventId` body `{stars: 1..5}` → `200 RatingAggregate`; помилки `forbidden/no-stamp`, `forbidden/not-rated`, `conflict/not-open`, `conflict/closed`, `validation/invalid-input`, `not_found`.
- Канал `rating` (публічний; простору Centrifugo `rating` немає — додати) → `{rows: RatingAggregate[]}`.
- Посилання відписки `GET|POST /api/unsubscribe/reminders?t=<opaque>` → сторінка «Відписано» / `204`.

## Inputs and provenance

| Input | Source | Producer | Freshness | Trusted |
|---|---|---|---|---|
| `ids`, `all`, патч налаштувань | запит | браузер (підробний) | на запит | ні |
| Пошта замовлення | форма купівлі → замовлення | відвідувач | на старт | ні (може бути чужа) |
| Факт оплати / повернення | вебхук Creem після підпису | Creem | на подію | так |
| Графік (`profiles.schedule`) | профіль | суб'єкт | на зміну | так як вибір суб'єкта; id звіряються з каталогом |
| Активний пас | права (SPEC-11) | сервер | на запит | так |
| Штампи, `newKeys` | паспорт (SPEC-14) | сервер | на подію | так |
| `nick`, текст відповіді | чат (SPEC-15) | інший відвідувач | на подію | ні |
| `stars`, `eventId` голосу | запит | браузер | на запит | ні |
| Годинник, Δ, вікно рейтингу | правила часу (SPEC-03/07) | сервер | на запит | так |
| Токен відписки | посилання з листа | будь-хто | на клік | ні — до перевірки підпису |
| `t2f:notif:v1` | localStorage | браузер | одноразово | ні |

## Untrusted inputs

- `ids`/патч → схема, ≤60 id, лише свої записи (AC-6, AC-7, AC-11).
- Пошта замовлення → нижній регістр; акаунт непідтверджений, сесії покупця відкликаються при першому підтвердженні (AC-22, AC-25); ніколи в журналах (NFR-10).
- `nick`/текст відповіді → обрізано до 90, показ як текст (AC-55, AC-56).
- `stars`/`eventId` → схема й каталог (AC-46); голос лише свого суб'єкта (AC-41).
- Токен відписки → підпис, без особистих даних (AC-62).
- `t2f:notif:v1` → розбір із запасним шляхом; лише налаштування (AC-34).
- Тенантність: записи, налаштування, голоси, замовлення — лише суб'єкта сесії (AC-6, AC-28, AC-41).

## Design review

- DR-1 Оплати не публікують внутрішніх подій (дайджест B) — accepted [А5] → AC-15.
- DR-2 Немає серверного «створити користувача за поштою», вебхук без запиту покупця — accepted: оновлення гостя на місці [А7] → AC-22, AC-30.
- DR-3 `passOwnedByEmail` бачить лише підтверджених (`rights/passes.ts:154-161`) — accepted [А10] → AC-26.
- DR-4 Створення акаунта на чужу пошту — accepted [А9] → AC-25; людська помилка в пошті → EC-2.
- DR-5 Читання без сесії створює гостя через `subject:'required'` — accepted [А4] → AC-4, AC-5.
- DR-6 `params` імітації з готовими назвами мовою сторінки, сервер мови не знає — accepted [А2] → AC-1.
- DR-7 Фінансові види не мають місця в `NotifSettings.kinds` — accepted [А1] → AC-17.
- DR-8 «Заявку прийнято» для ручних повернень — немає сигналу — accepted [А6] → Non-goal.
- DR-9 Простору Centrifugo `rating` немає (`compose.yml:61`) — accepted → AC-48.
- DR-10 Лист про штамп — deferred → OQ-1.
- DR-11 Показ подій без голосів (`docs/site/rating.md`) — deferred → OQ-2 (типова відповідь у AC-52).
- DR-12 Юридичні тексти не кажуть про акаунт при купівлі — deferred → OQ-3.
- DR-13 Підзаголовок рейтингу «щохвилини» проти 30–60 с (`docs/site/rating.md`) — accepted: текст лишається, 60 с — верхня межа → AC-48.
- DR-14 Стан завантаження/помилки дзвіночка (шов §3.10) — accepted: наявні дошки `10-notif-loading/-error` → Non-goals.

## Traceability

| AC / NFR | From | Packages | Verify |
|---|---|---|---|
| AC-1 | US-1, А1, А2, DR-6, ШВ-13 | contracts, web | unit |
| AC-2 | US-1, ШВ-13 | web | unit |
| AC-3 | US-1, FR-NOTIF-04 | web, server | integration |
| AC-4 | US-1, А4, EC-9, DR-5 | server | integration |
| AC-5 | US-1, А4, EC-9 | server | integration |
| AC-6 | US-1, FR-NOTIF-04 | server | integration |
| AC-7 | US-1, FR-NOTIF-04 | server | integration |
| AC-8 | US-1, FR-NOTIF-04 | server, web | integration |
| AC-9 | FR-NOTIF-02, А3 | server | unit, integration |
| AC-10 | FR-NOTIF-03 | server | integration |
| AC-11 | US-1 | server | integration |
| AC-12 | FR-NOTIF-05, А14, EC-5 | server | integration |
| AC-13 | US-10, FR-PLAT-13 | server | integration |
| AC-14 | US-1, ШВ-13 | contracts, server | integration |
| AC-15 | US-2, В3, А5, DR-1 | server | integration |
| AC-16 | US-2, В2, В3 | server | integration |
| AC-17 | US-2, В3, А1, EC-8, DR-7 | server, web | integration, unit |
| AC-18 | В3 | server | integration |
| AC-19 | US-2 | server | integration |
| AC-20 | US-2, EC-4 | server | integration |
| AC-21 | US-3, В1, В9 | web | unit |
| AC-22 | US-3, В1, А7, DR-2 | server | integration |
| AC-23 | US-5, А8, EC-3 | server | integration |
| AC-24 | US-5, EC-4, EC-5 | server | integration |
| AC-25 | US-4, А9, DR-4, EC-1, EC-18 | server | integration |
| AC-26 | US-5, А10, DR-3 | server | integration |
| AC-27 | US-5, EC-7 | server | integration |
| AC-28 | US-3, А11 | contracts, server, web | unit, integration |
| AC-29 | US-3, В2, А12 | web | e2e |
| AC-30 | US-3, В1 | web | e2e |
| AC-31 | US-3, В2 | web | unit, e2e |
| AC-32 | В5 | server | integration |
| AC-33 | US-6, передача п.3 | web | unit, e2e |
| AC-34 | US-6, передача п.1, А15, EC-10 | web | unit |
| AC-35 | US-6, FR-NOTIF-01, А13 | server | integration |
| AC-36 | US-6, EC-11 | server | integration |
| AC-37 | US-6, передача п.3 | web | unit |
| AC-38 | US-6 | server | integration |
| AC-39 | US-2, US-3, В2 | web | e2e |
| AC-40 | US-7, ШВ-13 | contracts, web, server | integration, unit |
| AC-41 | US-7, FR-RATE-01, В8 | server | integration |
| AC-42 | US-7, FR-RATE-02 | server | integration |
| AC-43 | US-7, FR-RATE-02, FR-CLK-23, EC-13 | server, rules | unit, integration |
| AC-44 | US-7, FR-RATE-02, FR-CLK-23, EC-13 | server, rules | unit, integration |
| AC-45 | US-7, FR-RATE-03, FR-RATE-07, А16 | server | integration |
| AC-46 | US-7 | server | integration |
| AC-47 | US-7, FR-RATE-04, А16 | server, rules | unit, integration |
| AC-48 | US-7, FR-RATE-04, А17, DR-9, DR-13 | server, infra | integration |
| AC-49 | US-7, FR-RATE-05, EC-14 | server | integration |
| AC-50 | US-7, US-10, FR-RATE-06, FR-PLAT-13 | server | integration |
| AC-51 | US-7 | web | unit |
| AC-52 | US-7, EC-17, OQ-2, DR-11 | web | unit |
| AC-53 | US-8, FR-NOTIF-01 | server | integration |
| AC-54 | US-8, FR-NOTIF-01 | server | integration |
| AC-55 | US-8, FR-NOTIF-07, EC-15 | server | integration |
| AC-56 | US-8 | web | unit |
| AC-57 | US-8, FR-NOTIF-01, А13 | server | integration |
| AC-58 | US-8, waves.md:337 | web | e2e |
| AC-59 | US-9, FR-NOTIF-08, В4, В10 | server | integration |
| AC-60 | US-9, FR-NOTIF-08, EC-11 | server | integration |
| AC-61 | US-9, FR-MAIL-06, А18, EC-16 | server | unit |
| AC-62 | US-9, FR-NOTIF-08, FR-PRIV-02 | server, web | integration |
| AC-63 | US-9, FR-NOTIF-08 | server | integration |
| NFR-1 | US-1, FR-NOTIF-04 | server, web | integration |
| NFR-2 | US-1 | server | integration |
| NFR-3 | US-2 | server | integration |
| NFR-4 | US-6 | server | integration |
| NFR-5 | US-7 | server | integration |
| NFR-6 | US-7, FR-RATE-04 | server, edge | integration |
| NFR-7 | US-9, FR-MAIL-06, EC-16 | server | unit, integration |
| NFR-8 | А19 | web | unit |
| NFR-9 | US-3, В9 | web | unit |
| NFR-10 | US-3, US-8, US-9 | server | unit |
| NFR-11 | US-1, US-9 | server | unit |

## Docs patch

Робить оркестратор (не AC коду):
- `specs/002-backend/spec.md` — CAP-NOTIF (`:389-393`): службові види `pay`, `account`; FR-NOTIF-01 — доповнити фінансовими (В3); CAP-PAY — подія `payments.order-changed`; FR-ID — акаунт при купівлі (В1).
- `specs/002-backend/waves.md` — картка SPEC-19 (`:396-406`) за цією специфікацією (дві частини).
- `docs/backend/frontend-seam.md` §3.10 — маршрути, `pay`/`account`, `params` даними; §3.5 — `accountNotice`.
- `docs/site/notifications.md`, `account.md`, `pass.md` (`:117` «пас лише на пристрої» — замінено; `:201` «за 10 хв» → 15), `rating.md`, `prelaunch-*.md`.
- **Передача (OQ-1 типово):** лист «отримано штамп» — окреме рішення власника й окрема хвиля/задача з оцінкою обсягу в стелі листів.
- `docs/legal/drafts/` — за відповіддю на OQ-3.

## Open questions

Відкладені питання власнику — без маркерів; типові відповіді вже застосовано, вони не блокують частину A.

- **OQ-1** → Non-goals, AC-59 — Лист «отримано штамп»: (а) не надсилати в цій хвилі, лише дзвіночок (**типово**); (б) один лист-підсумок наступного ранку з усіма штампами ночі; (в) лист на кожен штамп (до ~10 листів на людину за ніч — ризик денної стелі 1 000 листів). Типове: (а), з передачею на окрему задачу.
- **OQ-2** → AC-52 — Як показувати в рейтингу шоу без жодної оцінки: (а) у кінці списку без місця, з написом «Ще немає оцінок» (**типово**); (б) не показувати зовсім, доки немає хоча б однієї оцінки.
- **OQ-3** → EC-2, Docs patch — Юридичні тексти: (а) додати в Політику приватності й Умови одне речення «Якщо купуєш пас без входу, ми створюємо акаунт на вказану пошту; акаунт можна видалити в кабінеті» у наступній редакції (**типово**); (б) не змінювати тексти.
