# Spec: Чат — кімнати «Світ» і країн, відправлення з правилами клієнта й ідемпотентністю, пакети з порядком `update` після повідомлення, історія з застосованою модерацією, реакції з агрегацією, відповіді, видалення свого, системні повідомлення («зустріла», лічильник привітань, оголошення, «час уточнюється»), позначка паса, `chat-closed`, обробник «дані суб'єкта», `chat` на http
Spec ID: SPEC-15
Status: approved
Supersedes: none

## Джерела

- Хвиля: `D:/Work/Pets/Time2Fest/specs/002-backend/waves.md:322-332` (картка SPEC-15), рядок `:51`, бриф `:951`, ШВ-09 `:725`, передачі SPEC-06 `:1110`, SPEC-07 `:1119`, SPEC-08 `:182,1146`, SPEC-09 `:1130`, SPEC-11 `:238`, SPEC-12 `:263`, SPEC-13b `:299`, SPEC-14 `:314-315`, обмеження SPEC-24 `:1006`.
- Вимоги (18 + 2 перенесені + платформна): FR-CHAT-01…08, 16, 17, 18, 22…26, 28 (`specs/002-backend/spec.md:715-750`), FR-I18N-03 (`:949`); FR-SITE-04 (`:623`, перенесено з SPEC-08); FR-PLAT-13 (`:497`) для повідомлень і реакцій; дотичні FR-PLAT-15 (`:499`), FR-CLK-10/12/16 (`:536,538,546`), FR-RT-05…09 (`:561-565`), FR-PRIV-03/05/06 (`:904-907`), FR-MOD-01 (`:850`), NFR-01 (`:867`), NFR-06/07 (`:875-877`), NFR-14 (`:880-890`), A-20 (`:1162`), A-27 (`:1169`), модель даних (`:990-991`).
- Конституція `D:/Work/Pets/Time2Fest/.specify/memory/constitution.md`: I, III (збій чату не ламає сайт), V (доступність), VI (модерація, приватність), VIII (тестовий годинник), XI (шов, один набір на sim і http), XII (дошки), XIII (дверцята лише в тесті).
- Шов клієнта: `lib/api/contracts/chat.ts:13-116` (`ChatSendReason` `:15-17`, `ChatSendRequest` `:25-31`, `ChatEvent` `:33-43`, `ChatService` `:57-97`, `applyChatEvent` `:99-116`); типи `lib/data/types.ts:139,178-221`; правила відправлення `lib/chat/send.ts:63-129`; sim `lib/api/sim/chat.ts:63-175`, симулятор `lib/chat-sim/simulator.ts:120-168`; показ `components/chat/parts/Message.tsx:237-358,366`.
- Сервер: `registries/{channels,moments,ops,rateLimits,idempotency,subjectData,subscribers,adminSlots,routes}.ts`, `endpoints/chatNick.ts`, `endpoints/chatAuthors.ts`, `realtime/batcher.ts`, `moderation/verdict.ts:29-52`, `rights/bans.ts:44,176`, `presence/authorIds.ts:34-39`, `corrections/service.ts:181-234`, `packages/contracts/src/{result,realtime,site,siteRules}.ts`.
- Документи сайту: `D:/Work/Pets/Time2Fest/docs/site/chat.md:40-129,180-200`.
- Нотатки досліджень (2026-11-27, тека сесії `spec-15/`): `research-docs.md`, `research-code.md`.

## Рішення власника

- **В1.** Тостів цього сезону немає; єдиний платний продукт — Новорічний пас $7 (`docs/decision.md:37`, 2026-11-26). Сервер не публікує `toast` і `toast-midnight`, лічильника тостів немає; типи в шві лишаються (вилучення ламає перевірку «лише додаванням» і сайт). Пас — єдине джерело позначки автора. → AC-11, AC-32, AC-51, Non-goals
- **В2.** Пакет видимих станів 26.11: №6 `announcement` — окремий вид повідомлення від Time2Fest зі значком і рамкою; №7 «час уточнюється» (`docs/decision.md:17,75-76`); текст оголошення на макеті — лише приклад. Хвиля показує обидва на сайті 4 мовами й перезнімає дошки кімнати й «Світу». → AC-46, AC-47, AC-53
- **В3.** Шторки чату підняти вгору — вигляд не погоджено (`docs/decision.md:39`): не в цій хвилі. → Non-goals
- **В4.** DeepSeek прибрано з продукту (`docs/decision.md:47`): ніщо в хвилі на нього не посилається. → AC-51
- **В5.** SPEC-24: кімнати лишаються за країнами (`country:ISO`), регіони кімнат не мають (`waves.md:1006`). → AC-2, AC-56
- **В6.** Тривоги — рядки `registries/ops.ts`, доставка перевіряється в тестовому каналі (`waves.md:299`). → AC-41
- **В7.** Перемикачі оплат і чату — без нових видимих станів (`docs/decision.md:80`, рішення 16.11). → AC-45
- **В8.** Смуги оголошень немає — оголошення лише системним повідомленням у чаті; «час уточнюється» — за секунди після поправки (`docs/decision.md:815,820`). → AC-35, AC-37

## Питання власнику (перший прохід, не блокують)

- **[Q1] — відповідь власника 2026-11-27** (`docs/decision.md`): згортання однакових коротких привітань у лічильник — функція паса, частина **тихого режиму** чату. Згортання бачить лише глядач з Новорічним пасом, який увімкнув тихий режим; усі інші (без паса або з пасом без тихого режиму) бачать усі повідомлення як є. Пороги лишаються: ≤30 символів після нормалізації, від 4-го однакового за 60 с, 10 хв після півночі країни кімнати (у «Світі» — будь-якої півночі), повідомлення власників паса не згортаються ніколи, сталі змінні конфігурацією. Тихий режим уже є на сайті: `lib/chat/quiet.ts` (`isQuietHidden`), налаштування `effectivePref('quiet')` (без паса — вимкнено), типове значення `quietDefault` у профілі (SPEC-11 AC-36); `docs/site/chat.md` п. 10, 18. → AC-30, AC-31, AC-31a
- **[Q2] — прийнято 2026-11-27 за типовим** Чи можна десь публічно показати чат на сервері до SPEC-16 (модерація без утримання, без скарг)? Типово: ні — `chat` на `http` лише в інтеграційній і репетиційній збірках; демо на Vercel лишається на `sim`, публічна збірка з сервером не виходить до злиття SPEC-16 (11.12). → AC-50
- **[Q3] — прийнято 2026-11-27 за типовим** Повідомлення з вердиктом «на перевірку» (`review`) до SPEC-16 (стану «утримано» ще немає). Типово: ховаються від інших, як `block` (безпечніше), автор бачить свій рядок у наявному вигляді прихованого; SPEC-16 замінить на «утримано». → AC-13

## Рішення сесії

Кожне — рішення сесії `[А]`, ведучий хвилі може змінити; кожне перевіряється в AC або NFR.

- **[А1] Модерація при відправленні.** FR-CHAT-24 («стан модерації на мить пакета», перевірка «вердикт раніше за пакет») і FR-CHAT-06 вимагають, щоб стан модерації існував уже в цій хвилі. Відправлення викликає наявний `verdict({kind:'message'})` (SPEC-09) до запису: `allow` → `ok`, публікація; `block` і `review` → повідомлення зберігається з `moderation: 'hidden'`, не публікується іншим, автор отримує його у відповіді [Q3]. Утримання, черга, скарги, автоповільний режим — SPEC-16. → AC-13, AC-16
- **[А2] Маршрути** — під `/api/chat/...`: `POST /api/chat/send`, `POST /api/chat/react`, `DELETE /api/chat/messages/:id`, `GET /api/chat/rooms/:room/history`; наявні `POST /api/chat/nick-check` і `GET /api/chat/authors/:authorId/path` не змінюються. Коментарі шва з `/chat/...` виправляються. → AC-1, AC-17, AC-22, AC-28, AC-42
- **[А3] Кімнати й ключі перемикача.** `RoomId` = `world` | `country:<ISO>`, де ISO — країна каталогу сезону; ключі `chatRooms` — ті самі рядки (`world`, `country:UA`); рішення — лише `isEnabled` з `siteRules.ts`. → AC-2, AC-10
- **[А4] Поля глядача.** Пакети в каналі однакові для всіх і не несуть `isMine` і `reactions[].mine`; відповідь історії з сесією несе їх, а також `viewerAuthorId` і точне ім'я каналу кімнати від сервера (з префіксом тестового класу); адаптер позначає свої повідомлення за `viewerAuthorId` і веде свої реакції локально з відповідей `react`. → AC-18, AC-56
- **[А5] Історія** — останні до 200 повідомлень (`limit` 1…200, типово 200); без сесії — однакова для всіх, `Cache-Control: public, max-age=2`; з сесією — `private, no-store`. → AC-17, AC-19
- **[А6] Ідемпотентність** — метод `chat-send`, ключ (суб'єкт, `clientId` 1…64), зберігання 24 год; повтор віддає перший результат (і з іншим текстом); паралельний повтор — `conflict`/`in-progress`. `react` (явне `on`) і `remove` ідемпотентні за змістом. → AC-9, AC-22, AC-28
- **[А7] Ліміти й сталі** — у блоці конфігурації сервера `T2F_CHAT_CONFIG` з типовими: 1 повідомлення / 2 с на суб'єкта (A-20), 5 різних кімнат / 10 хв (A-27), 30 реакцій / хв (A-27), повільний режим кімнати 0 с, сталі [А9]; зміна без зміни коду; зріз власника для повільного режиму — SPEC-16. → AC-6, AC-7, AC-8, AC-25, AC-55
- **[А8] Вимкнений чат** закриває лише запис: `send`, `react`, `remove` → `unavailable`/`chat-closed`; історія читається; системні повідомлення публікуються далі; сайт показує наявний стан «Чат тимчасово недоступний» (В7). → AC-10, AC-45
- **[А9] Лічильник привітань — подання для глядача, не правило кімнати** (за [Q1]): сервер **ніколи не ховає** звичайних повідомлень — кожне привітання публікується всім і є в історії всіх; додатково сервер рахує однакові (збіг нормалізованого тексту: нижній регістр, без розділових знаків і емодзі) і в кінці хвилини публікує системний рядок `greetings-counter {count, flagCodes ≤5, eventId}` з id від (кімната, хвилина), `eventId` — подія останньої півночі кімнати. Сайт показує рядок лічильника лише глядачу з пасом і ввімкненим тихим режимом (тоді банальні привітання ховає наявне правило `isQuietHidden`); решта глядачів рядків лічильника не бачить. Увесь лічильник — за прапором `T2F_CHAT_CONFIG.greetingsCounter.enabled` (типово `true`), окремі файли, від яких ніщо інше не залежить. → AC-30, AC-31, AC-31a
- **[А10] «Зустріла».** На мить m + 15 с кожного моменту півночі: у «Світ» одне `country-midnight` з усіма країнами моменту, у кімнату кожної країни — своє; `createdAt` = m + 15 с; id детермінований від (момент, кімната); правило запізнення 5 хв (FR-CLK-12), пропуск — запис у журналі й тривога `log`. Рядок реєстру моментів обирає план з урахуванням застереження `registries/moments.ts:93`. → AC-33, AC-34
- **[А11] Оголошення** — лише в «Світ» (FR-CHAT-18, В8); текст 1…500 символів, одна мова, без перевірки посилань і без автопосилань (показ як текст); публікує й прибирає лише власник у зрізі адмінки `33-chat` з журналом аудиту; прибране — стан «видалено». → AC-35, AC-36
- **[А12] «Час уточнюється»** — підписник внутрішньої події `event-patch.changed`: умова — ефективний момент до й після різний, подія не схована після поправки, час поправки ≥ min(старий, новий) − 2 год, новий момент ще не минув; публікація `time-pending {eventId}` у кімнату країни події й у «Світ» з id від (подія, версія поправки) — кожна нова поправка, що відповідає умові, дає одне повідомлення. → AC-37, AC-38
- **[А13] Мова оригіналу** — локальна евристика за письмом і частотними словами з повертанням тегу BCP 47 або `und`, коли впевненості немає; жодного виклику AI. → AC-12
- **[А14] Позначка паса (FR-CHAT-28)** — сервер ставить `badges: ['pass']`, коли автор мав пас за `rightsOf(deps).passes` у мить відправлення, і ніколи не перераховує; `pass` і `vip` сайт показує однаково (`Message.tsx:366`, `lib/chat/authorPath.ts:54`), sim дає `pass` (`lib/chat/send.ts:85`) — так набір однаковий на sim і http; `vip` лишається в типі. → AC-11
- **[А15] Реакції й відповіді** — лише на видимі звичайні повідомлення тієї ж кімнати; системні, приховані, видалені, невідомі → `not_found`. Подія «Відповідь на повідомлення» — раз на нове повідомлення-відповідь, не на повтор і не на відповідь собі. → AC-23, AC-26, AC-27
- **[А16] Збій публікації пакета** — без повтору (повтор ламає порядок; відповідає на відкрите питання 2 `docs/specs/SPEC-06-realtime.md:637`): повідомлення лишається прийнятим, пропущене клієнти бачать при наступному читанні історії. → AC-21
- **[А17] Дані суб'єкта.** «Віддати» — повідомлення й реакції суб'єкта (через його id авторів); «стерти» й «знеособити» — автор повідомлень стає «видаленим» (без id, ніка, прапора, позначок), реакції суб'єкта прибираються з лічильниками; строк зберігання 30 днів після свята — декларативно в рядку реєстру, задача очищення — у хвилі приватності. → AC-39, AC-48
- **[А18] Обсяг http-адаптера:** `history`, `peekRoom`, `subscribeRoom`, `connection`, `slowModeSeconds`, `send`, `react`, `remove`, `checkNick` (наявний маршрут), `takenNickHints` (порожньо) — на сервері; `report`, `translate`, `authorPath` — поведінка sim в інтеграційній збірці до SPEC-16 (проводка `authorPath` не тривіальна: кешування й складання `PathPoint`; передача SPEC-14 віддає її SPEC-16). → AC-43
- **[А19] Ops:** домен `chat` без `reserved`, тривоги `chat/publish-failed` і `chat/system-skipped` (`log`), `chat/unavailable` (`page`); метрики `chat.messages`, `chat.deliveryP95`, `chat.sendErrors`, `chat.reactions`; метрики `presence.rooms` і `presence.realtimeConnections` переходять під SPEC-23 (у просторі `chat` немає присутності, SPEC-06 AC-3). → AC-41
- **[А20] Нормалізація тексту** — NFC, обрізання пробілів, переноси рядків → пробіл, кілька пробілів → один; довжина й правила — після нормалізації. → AC-1, AC-3
- **[А21] Дверцята (тестовий клас):** `chat-seed` (повідомлення в кімнату на заданий час), `chat-slow` (повільний режим кімнати), `chat-flush` (закрити хвилину лічильника й пакети зараз), `chat-traffic` (сценарний трафік і реакції для навантаження); `reset` чистить таблиці й ключі чату; вердикти — наявні дверцята `moderation` (`kind:'message'`). → AC-52

## Problem and user

Чат на сайті живе лише на пристрої: sim показує власне повідомлення тільки автору (`lib/api/sim/chat.ts:114-139`), не має обмеження кімнат і реакцій, пакетів і порядку подій (`research-code.md` §2.1). На сервері чату немає — лише нік, шлях автора, рядки каналів і зарезервований рядок ops (`registries/ops.ts:91-100`). Глядачі не бачать одне одного; «X зустріла Новий рік», оголошення власника й «час уточнюється» не мають джерела; вимикач чату ні на що не впливає (`SPEC-08:164`); у ніч навантаження 1 000 повідомлень/хв в одній кімнаті доставка, дублікати при повторах і порядок `update` мають бути передбачувані, а збій чату не сміє зачепити відео й відлік.

## Goals / Non-goals

**Goals:** кімнати «Світ» і країн з анти-бот обмеженням; відправлення з правилами клієнта, баном, ніком, повільним режимом, лімітом і ідемпотентністю; вердикт модерації до пакета; доставка пакетами з порядком; історія з застосованими станами; реакції з агрегацією й лімітом; відповіді з подією; видалення свого; системні повідомлення («зустріла», лічильник привітань, оголошення, «час уточнюється») через один інтерфейс; позначка паса; мова оригіналу; `chat-closed`; обробник FR-PLAT-13; рядок ops; `chat` на http в інтеграційній збірці; набір контрактів `chat` на sim і http; показ станів №6 і №7.

**Non-goals:**
- Модерація AI з приховуванням ≤1 с після публікації, утримання нових, скарги, переклад, режим без нагляду, автоматичний і ручний повільний режим у адмінці (FR-CHAT-09…13, 19, 20, 27, FR-MIG-06) — SPEC-16.
- Тости (`toast`, `toast-midnight`, лічильник) і вилучення інтерфейсу тостів із сайту — В1; прибирання тостів із сайту — окреме завдання сайту.
- Підняття шторок чату — В3.
- Проводка `authorPath` у картку автора — SPEC-16 [А18]; схеми `authorPath` не змінюються (SPEC-14).
- Опитування в чаті (`poll-open`) і окремі кімнати за трансляцією (`spec.md` розділ 9); кімнати регіонів (В5).
- Масштаб 30 000 підключень і шторм перепідключень 30 000 за 60 с (FR-RT-07/09) — SPEC-23; тут — локальний масштаб (NFR-2, NFR-3).
- Задача очищення повідомлень через 30 днів після свята (FR-PRIV-06) — хвиля приватності [А17].
- Новий стан «чат на паузі» (В7) і оголошення в кімнатах країн [А11].
- Повідомлення «новий лідер рейтингу» — публікує SPEC-19 через інтерфейс AC-32.

## User stories

- **US-1** Як глядач, я пишу в «Світ» чи кімнату країни й бачу повідомлення інших за секунду. → AC-1…AC-3, AC-12, AC-15, AC-17
- **US-2** Як людина з поганою мережею, я тисну «надіслати» повторно й не створюю дублікатів; помилка каже, що не так, і текст лишається. → AC-9, AC-14, AC-45
- **US-3** Як власник, я знаю, що бот не розсилає спам по кімнатах, бан діє, а образливе не потрапляє до інших. → AC-4…AC-8, AC-13
- **US-4** Як глядач, я реагую, відповідаю й видаляю своє; шквал реакцій не заливає стрічку. → AC-22…AC-29
- **US-5** Як глядач опівночі, я бачу «X зустріла Новий рік», лічильник привітань, оголошення Time2Fest і «час уточнюється». → AC-30…AC-38, AC-46, AC-47
- **US-6** Як відвідувач, я дивлюсь відео й відлік, навіть коли чат упав чи вимкнений. → AC-10, AC-44, AC-45
- **US-7** Як суб'єкт даних, я отримую й стираю свої повідомлення й реакції. → AC-39, AC-48
- **US-8** Як розробник і власник, я перевіряю чат набором контрактів, дверцятами, тривогами й дошками. → AC-40…AC-43, AC-49…AC-56

## Acceptance criteria (EARS)

**Пакети:** `server` (`server/`), `contracts` (`packages/contracts/`), `web` (`web/lib/api/*`, `components/chat/*`, `messages/*`), `docs-patch` (документи поза репозиторієм).

### Кімнати й відправлення (FR-CHAT-01, 02, 03, 05, 28, FR-I18N-03, FR-SITE-04)

**AC-1 [server, contracts]** WHEN суб'єкт сесії надсилає `POST /api/chat/send` з `{clientId: string 1..64, room: RoomId, text: string, replyToId?: string}`, the server shall повернути `ChatMessage` у вигляді, який отримають інші: нормалізований текст [А20], `author` з непрозорим `id` (`authorIdOf`), ніком і прапором з профілю, позначками, `lang`, `createdAt` за годинником сервера; гість створюється при першому записі.
Verify: integration — text `"  Привіт \n світ "` → `"Привіт світ"`; `author.id` ≠ subject id and passes `isAuthorId`; no cookie → guest created, `ok`.

**AC-2 [server]** IF `room` не `world` і не `country:<ISO>` країни каталогу сезону, THEN the server shall відповісти `validation`/`invalid-input`.
Verify: integration — `country:ZZ`, `region:US-CA`, `World` → `invalid-input`; `country:UA` → `ok`.

**AC-3 [server]** The server shall перевіряти відправлення в порядку `chat-closed` → `banned` → `room-forbidden` → `empty` / `too-long` / `link-forbidden` → `nick-required` → `slow-mode` і повертати першу причину з кодом як у шві (`unavailable`, `forbidden`, `forbidden`, `validation`, `validation`, `rate_limited` з `retryAfterMs`).
Verify: unit + integration — a banned subject without nick sending a link gets `banned`; each reason alone gives its code; order matches `lib/chat/send.ts:96-108`.

**AC-4 [server]** The server shall перевіряти текст лише функціями `@time2fest/rules/text` (`textRulesFor('message')`, `MAX_TEXT` = 200), без власної копії правил.
Verify: unit — the shared text-rule cases run unchanged against the server send path; the lint rule against rule copies passes on `server/`.

**AC-5 [server]** IF `bans.isBlocked(subject, {device, subjectKind})` повертає `blocked: true`, THEN the server shall відповісти `forbidden`/`banned` і не зберігати повідомлення.
Verify: integration — door `rights/ban` on the subject, then send → `banned`, no row; a ban placed while composing is applied at send.

**AC-6 [server]** IF суб'єкт надсилає в 6-ту різну кімнату за ковзні 10 хв, THEN the server shall відповісти `forbidden`/`room-forbidden`, а відправлення в уже використані за ці 10 хв кімнати приймати.
Verify: integration (test clock) — 5 rooms ok, 6th → `room-forbidden`, 1st again → `ok`; after 10 min 1 s the 6th → `ok`.

**AC-7 [server]** WHILE для кімнати діє повільний режим S > 0 с, the server shall відповідати на друге відправлення суб'єкта в цю кімнату раніше ніж за S с `rate_limited`/`slow-mode` з `retryAfterMs` до кінця інтервалу.
Verify: integration — door `chat-slow {room, seconds: 15}`, two sends 5 s apart → second `slow-mode`, `retryAfterMs` ≈ 10000.

**AC-8 [server]** IF суб'єкт (гість чи акаунт однаково) надсилає друге повідомлення раніше ніж за 2 с після попереднього, THEN the server shall відповісти `rate_limited` з `retryAfterMs` без причини, а при недоступному Redis — застосувати той самий ліміт у пам'яті вузла.
Verify: integration — guest and account, two sends 1 s apart → `rate_limited`; same with Redis-down fake.

**AC-9 [server]** WHEN надходить повтор `send` того ж суб'єкта з тим самим `clientId` протягом 24 год, the server shall повернути перший результат без нового запису й нової публікації, а паралельний повтор — `conflict`/`in-progress`.
Verify: integration — two sends with one `clientId` (second with other text) → identical response, one row, one channel event; 2 parallel → one `ok`, one `in-progress`.

**AC-10 [server]** IF перемикач `chat` вимкнено або `chatRooms[room]` = `false`, THEN the server shall відповідати на `send`, `react` і `remove` для цієї кімнати `unavailable`/`chat-closed`, а історію віддавати далі.
Verify: integration — door switch `chat: false` → three writes `chat-closed`, history `ok`; `chatRooms: {"country:UA": false}` → only `country:UA` closed.

**AC-11 [server]** The server shall ставити автору позначку `pass`, коли `rightsOf(deps).passes` дає авторові пас у мить відправлення, і не змінювати позначки збереженого повідомлення пізніше.
Verify: integration — send without pass, grant pass, send again, revoke → first without badge, second with `pass` in history and in channel events.

**AC-12 [server, contracts]** The server shall визначати мову оригіналу повідомлення локальною евристикою [А13], зберігати її й віддавати в полі `lang` (тег BCP 47 або `und`).
Verify: integration — "З Новим роком, друзі" → `uk`, "Happy new year everyone" → `en`, "🎉🎉" → `und`; no AI call recorded by the fake.

**AC-13 [server]** WHEN вердикт `verdict({kind:'message'})` для тексту — `block` чи `review`, the server shall зберегти повідомлення з `moderation: 'hidden'`, повернути його автору й не публікувати іншим.
Verify: integration — door `moderation {op:'verdict', kind:'message'}` set to `block`, then `review` → author response `hidden`, no channel event, absent from another viewer's history.

**AC-14 [server]** IF основна база недоступна під час запису, THEN the server shall відповісти `unavailable` з `retryAfterMs` 5 000 і нічого не публікувати.
Verify: integration — database-write fault → `unavailable`, `retryAfterMs` = 5000, no channel event.

### Доставка й історія (FR-CHAT-04, 06, 24)

**AC-15 [server]** WHEN повідомлення прийнято з `moderation: 'ok'`, the server shall опублікувати його подією `messages` у канал кімнати (`chat:world` або `chat:country.<ISO>`) пакетом не пізніше ніж за 1 с від прийому.
Verify: integration (Centrifugo) — a second subscribed client receives the message ≤ 1 s after the send response.

**AC-16 [server]** The server shall публікувати `update` для повідомлення лише після того, як подію `messages` з ним опубліковано в тому самому каналі, зокрема коли реакцію прийняв інший вузол.
Verify: integration — reaction posted in the same batch window as the message and via a second process → subscriber log never shows `update` before `messages` for that id (1 000 runs).

**AC-17 [server, contracts]** The server shall віддавати `GET /api/chat/rooms/:room/history?limit=` (1…200, типово 200) останні повідомлення кімнати в порядку `compareMessages` з уже застосованими модерацією, видаленням і реакціями: приховане інших — відсутнє, видалене — `deleted: true` без тексту.
Verify: integration — seed 250 messages incl. hidden and deleted → 200 newest, hidden absent for others, deleted without `text`, reaction counts current.

**AC-18 [server, contracts]** WHERE запит історії має сесію, the server shall позначати `author.isMine` і `reactions[].mine` для глядача й повертати `viewerAuthorId`, а події каналу шле без полів глядача.
Verify: integration — own message `isMine: true` with own reaction `mine: true`; channel payload contains no `isMine`/`mine`.

**AC-19 [server]** The server shall віддавати історію без сесії з `Cache-Control: public, max-age=2` однаковою для всіх, а з сесією — з `private, no-store`.
Verify: integration — headers in both cases; two anonymous responses byte-identical.

**AC-20 [web]** WHEN транспорт повідомляє `onResync`, the http adapter shall перечитати історію й видати подію `snapshot` зі станом як в історії.
Verify: unit — fake transport fires `onResync` → one history call, one `snapshot` equal to history.

**AC-21 [server]** IF публікація пакета не вдається, THEN the server shall лишити повідомлення прийнятим, не повторювати пакет і записати тривогу `chat/publish-failed` рівня `log` не частіше разу на хвилину.
Verify: integration — realtime publish fault → send `ok`, message in history, one alarm row per minute, no second publish.

### Реакції, відповіді, видалення (FR-CHAT-07, 22, 25)

**AC-22 [server, contracts]** WHEN суб'єкт надсилає `POST /api/chat/react` з `{room, messageId, reaction: ReactionId, on: boolean}`, the server shall встановити чи зняти реакцію суб'єкта (повтор того самого стану нічого не змінює) і повернути `ok`.
Verify: integration — on, on, off → count 1, 1, 0; unknown reaction id → `validation/invalid-input`.

**AC-23 [server]** IF реакція чи відповідь стосується прихованого, видаленого, системного чи невідомого повідомлення або повідомлення іншої кімнати, THEN the server shall відповісти `not_found`.
Verify: integration — five cases for react and for `replyToId` → `not_found`.

**AC-24 [server]** WHILE реакції на повідомлення змінюються протягом вікна пакета, the server shall опублікувати не більше однієї події `update` на повідомлення за пакет з підсумковими лічильниками.
Verify: integration — door `chat-traffic` 500 reactions on one message within 300 ms → one `update` per batch, final counts equal history.

**AC-25 [server]** IF суб'єкт надсилає 31-шу реакцію за 60 с, THEN the server shall відповісти `rate_limited` з `retryAfterMs`.
Verify: integration — 31 reactions in one minute → 31st `rate_limited`, `retryAfterMs` > 0.

**AC-26 [server]** WHEN відправлення має `replyToId` видимого звичайного повідомлення тієї ж кімнати, the server shall додати `replyTo {id, nick, excerpt}` з уривком ≤60 символів за `excerptOf`.
Verify: integration — reply to a 150-char message → excerpt equals `excerptOf(text)` (≤60).

**AC-27 [server]** WHEN збережено нове повідомлення-відповідь на чуже повідомлення, the server shall опублікувати рівно одну внутрішню подію «Відповідь на повідомлення» (суб'єкт автора оригіналу, суб'єкт того, хто відповів, id повідомлень).
Verify: integration — reply → 1 event; idempotent repeat → no second; reply to own message → none.

**AC-28 [server]** WHEN автор надсилає `DELETE /api/chat/messages/:id` для свого повідомлення, the server shall позначити його видаленим, опублікувати подію `deleted` і на повтор відповідати `ok`.
Verify: integration — delete → history `deleted: true` without text, one `deleted` event; repeat → `ok`, no second event.

**AC-29 [server]** IF суб'єкт видаляє чуже повідомлення, THEN the server shall відповісти `forbidden`, а для невідомого id — `not_found`.
Verify: integration — two subjects → `forbidden`; random id → `not_found`.

### Лічильник привітань (FR-CHAT-08)

**AC-30 [server]** WHILE `greetingsCounter.enabled` і триває 10 хв після півночі країни кімнати (для «Світу» — будь-якої півночі), the server shall публікувати всім кожне привітання звичайним повідомленням і додатково рахувати 4-те й наступні однакові короткі привітання за 60 с у рядок `greetings-counter {count, flagCodes ≤5, eventId}`, один на кімнату за хвилину з детермінованим id [А9]; IF прапор вимкнено, THEN рядків лічильника немає.
Verify: integration (test clock) — 10 identical "з новим роком" in 60 s after UA midnight in `country:UA` → 10 regular events delivered to every subscriber and present in history, plus one counter with `count: 7`; outside the 10-min span or with the flag off → 10 regular, no counter.

**AC-31 [server]** The server shall не враховувати в лічильнику повідомлення автора з позначкою `pass`.
Verify: integration — pass holder's identical greeting is a regular event and does not increase `count`.

**AC-31a [web]** WHERE глядач має пас і ввімкнений тихий режим, the site shall показувати рядки `greetings-counter` і ховати банальні привітання (`isQuietHidden`); IF глядач без паса або тихий режим вимкнено, THEN the site shall показувати всі повідомлення як є й не показувати рядків `greetings-counter`.
Verify: unit — viewer without pass sees all 10 identical greetings and no counter; viewer with pass and quiet mode sees the counter and the greetings hidden; pass without quiet mode sees all 10 and no counter.

### Системні повідомлення (FR-CHAT-16, 17, 18, 26)

**AC-32 [server]** The server shall давати іншим можливостям лише внутрішній інтерфейс «опублікувати / прибрати системне повідомлення виду» з видами `country-midnight`, `greetings-counter`, `slow-mode`, `rating-leader`, `announcement`, `time-pending`, а `poll-open`, `toast` і `toast-midnight` — відхиляти.
Verify: unit + integration — each allowed kind publishes; the three refused kinds → error; no server code path sets `ChatMessage.toast`.

**AC-33 [server]** WHEN настає m + 15 с моменту півночі, the server shall опублікувати в «Світ» одне `country-midnight` з усіма країнами моменту, а в кімнату кожної з цих країн — одне своє, з `createdAt` = m + 15 с і id, детермінованими від (момент, кімната).
Verify: integration (test clock; zone UTC+1) — at 2026-12-31T23:00:15Z the World gets one message with all UTC+1 countries, `country:DE` gets its own; ids equal across two runs.

**AC-34 [server]** IF дію «зустріла» повторено після збою, THEN the server shall опублікувати той самий id без нового повідомлення, а при запізненні >5 хв — пропустити дію, записати її в журнал і тривогу `chat/system-skipped` рівня `log`.
Verify: integration — failure fault on first run, retry → one message per room; scheduler started at m + 6 min → no message, journal row, alarm row.

**AC-35 [server]** WHEN власник публікує оголошення в зрізі адмінки `33-chat` (текст 1…500 символів), the server shall опублікувати в «Світ» системне `announcement {text}` без автора й прапора не пізніше ніж за 3 с і записати дію в журнал аудиту.
Verify: integration — owner publish → World subscriber receives ≤ 3 s, audit row; 501 chars → `validation`; non-owner → `unauthorized`.

**AC-36 [server]** WHEN власник прибирає оголошення, the server shall позначити його видаленим і опублікувати `deleted`.
Verify: integration — remove → `deleted` event, history `deleted: true`, audit row.

**AC-37 [server]** WHEN надходить `event-patch.changed`, де ефективний момент змінився, подія не схована, час поправки ≥ min(старий, новий) − 2 год і новий момент ще не минув, the server shall опублікувати `time-pending {eventId}` у кімнату країни події й у «Світ» з id від (подія, версія поправки).
Verify: integration (test clock) — correction at m − 30 min → two messages; replayed event → no new; second correction (new version) → two more.

**AC-38 [server]** IF поправка не змінює момент, зроблена раніше ніж за 2 год до ранішого з моментів, новий момент уже минув або подію сховано, THEN the server shall не публікувати `time-pending`.
Verify: integration — four cases → no message.

### Дані суб'єкта (FR-PLAT-13)

**AC-39 [server]** WHEN викликано «віддати», «стерти» чи «знеособити», the subject-data handler `chat` shall віддати повідомлення й реакції суб'єкта, а стирання й знеособлення — замінити автора його повідомлень на «видаленого» (`author.deleted: true` без id, ніка, прапора, позначок) і прибрати його реакції з лічильниками.
Verify: integration — `runSubjectDataInScope` export lists messages and reactions; after erase history shows `author.deleted`, counts decreased; registry row `chat` with retention "30 днів після свята".

### Ops, контракти, сайт

**AC-40 [server]** The server shall мати рядки `chat-send`, `chat-react`, `chat-remove`, `chat-history` реєстру лімітів (історія — 120 / хв на пристрій) з запасним лімітом у пам'яті та рядок `chat-send` реєстру ідемпотентності з утриманням `chat`.
Verify: integration — 121 history calls/min from one device → `rate_limited`; registry tests list the rows.

**AC-41 [server]** The ops registry shall мати домен `chat` без `reserved` з тривогами `chat/publish-failed` і `chat/system-skipped` (`log`) і `chat/unavailable` (`page`, частка `unavailable` у відправленнях >5% за 1 хв) і метриками `chat.messages`, `chat.deliveryP95`, `chat.sendErrors`, `chat.reactions`, а жодна метрика не лишається з позначкою SPEC-15.
Verify: integration — `expectAlarmInTestChannel` for each of the 3 codes into the test Telegram channel; registry tests green; `presence.rooms`, `presence.realtimeConnections` noted SPEC-23.

**AC-42 [contracts, web]** The contracts package shall лише додаванням мати схеми й захисники без zod для тіл `send` і `react`, повідомлення (з `lang` і `author.deleted`), відповіді історії `{messages, viewerAuthorId?, channel}`, подій каналу чату й системних видів, а коментарі шва — маршрути [А2].
Verify: unit — contract-surface check additive; guard tests accept server fixtures and reject malformed ones.

**AC-43 [web]** The site shall мати `chat` у `HTTP_DOMAINS` і http-адаптер з методами [А18] на сервері, а `report`, `translate`, `authorPath` — з поведінкою sim в інтеграційній збірці.
Verify: unit — integration-build test lists `chat` as http; adapter unit test with fake fetch and fake transport covers each method.

**AC-44 [web]** IF історія не читається (`unavailable`, `network`) або транспорт відключений ≥10 с, THEN the http adapter shall повідомити `onConnection('unavailable')`, а сайт — показати наявний стан «Чат тимчасово недоступний», лишаючи відео, відлік і штамп робочими.
Verify: e2e — integration build with chat routes faulted and realtime stopped → country page plays video and counts down, chat shows the unavailable state; recovery → `ok`.

**AC-45 [web]** WHILE `isEnabled(switches, {kind:'room', room})` хибне або відправлення повернуло `chat-closed`, the site shall показувати для кімнати наявний стан «Чат тимчасово недоступний», а на `banned` і `room-forbidden` — наявний рядок «Не надіслано», лишаючи текст у полі.
Verify: e2e — switch `chat: false` via door → unavailable state on home and country page without reload; `room-forbidden` → "not sent" line, composer text kept.

**AC-46 [web]** The site shall показувати `announcement` за `docs/site/chat.md:180-189`: рамка 1 px `highlight`, тло `highlight-tint`, значок Time2Fest і підпис «Time2Fest · оголошення» / «Time2Fest · announcement» / «Time2Fest · anuncio» / «Time2Fest · annonce», текст як звичайний, без автора, прапора, реакцій і меню.
Verify: e2e — layout-fidelity against `pdz-06-07-chat-announcement.d1520` and `.p390` within thresholds; 4 locales show the caption.

**AC-47 [web]** The site shall показувати `time-pending` системним рядком у вигляді «зустріла» з текстом «{країна} · час уточнюється» / «{country} · time to be confirmed» / «{país} · hora por confirmar» / «{pays} · heure à confirmer», а для невідомої події — не показувати рядок.
Verify: unit + e2e — known event renders the country name in 4 locales; unknown `eventId` renders nothing; board `pdz-07` comparison.

**AC-48 [web]** The site shall показувати автора з `author.deleted` словом «видалений» / «deleted» / «eliminado» / «supprimé» без прапора й позначки і не відкривати для нього картку автора.
Verify: unit — `Message` renders the word per locale; click on the nick opens nothing.

**AC-49 [web]** The contract suite shall мати домен `chat` з половинами sim і http для `history`, `subscribeRoom`, `send` (усі причини AC-3, AC-6), ідемпотентності, `react` (ліміт), `remove`, а sim — давати `room-forbidden` і ліміт реакцій з тими самими сталими.
Verify: e2e — `contract-run`: `chat` green in both columns; server-only time cases skipped on sim by a context flag.

**AC-50 [web]** The http adapter shall брати транспорт лише через `realtimeLoader`, а перевірки `check-bundle`, `realtime-boundary` і `check:prelaunch` — проходити, і демо-збірка лишається з `chat` на `sim`.
Verify: unit — the three checks green; demo build reports `chat` served by sim.

**AC-51 [server, web]** The wave shall не додавати жодного виробника `toast`, `toast-midnight` чи поля `toast` і жодного згадування DeepSeek у новому коді.
Verify: unit — static check over the wave's diff finds no producer of these kinds and no "deepseek" string.

**AC-52 [server]** WHERE `T2F_ENV=test` і `T2F_TEST_DOORS=1`, the server shall мати дверцята `chat-seed`, `chat-slow`, `chat-flush`, `chat-traffic`, а `reset` — очищувати повідомлення, реакції, ключі лімітів і хвилини лічильника.
Verify: integration — door-count assertions updated; each door 404 outside `test`; after `reset` chat tables empty.

**AC-53 [web]** The site shall після хвилі збігатися з дошками кімнати й «Світу» (`05-chat-room`, `14-world`, `14-sys-midnight`) на `d1520` і `p390` в інтеграційній збірці.
Verify: e2e — layout-fidelity re-shoot within existing thresholds.

**AC-54 [docs-patch]** The wave shall оновити `frontend-seam.md` (3.3, 3.11: маршрути, `chat` на http), `docs/site/chat.md` («Код», «Відомі межі», стани 6–7 на сайті), `alarms.md`, `code-map.md`.
Verify: manual — the orchestrator reviews the patch draft; documents outside the repo are not checked automatically.

**AC-55 [server]** IF блок `T2F_CHAT_CONFIG` має недопустиме значення (ліміт ≤0, вікно ≤0), THEN the server shall не стартувати з повідомленням про поле.
Verify: unit — env schema rejects `roomsPer10Min: 0`; defaults equal [А7].

**AC-56 [server, web]** The server shall вказувати в історії точне ім'я каналу кімнати (з префіксом тестового класу), а адаптер — підписуватися лише на нього.
Verify: integration — in the test class history `channel` = `chat:<slug>_country.UA` and the adapter subscribes to it; rehearsal → `chat:country.UA`.

## Edge cases

- **EC-1** Повтор «надіслати» після тайм-ауту мережі → той самий результат. → AC-9
- **EC-2** Бан, накладений поки людина друкує → `banned` при відправленні, текст лишається. → AC-5, AC-45
- **EC-3** Нік змінено в іншій вкладці між повідомленнями → кожне повідомлення має нік на мить відправлення. → AC-1
- **EC-4** Гість входить в акаунт → новий id автора, старі повідомлення лишаються за гостем (SPEC-14). → AC-1, AC-39
- **EC-5** Бот пише в 20 кімнат → з 6-ї `room-forbidden`. → AC-6
- **EC-6** Два пояси з однаковою північчю → у «Світ» одне повідомлення з усіма країнами. → AC-33
- **EC-7** Сервер лежав опівночі й піднявся за 6 хв → «зустріла» пропущено з тривогою. → AC-34
- **EC-8** Помилку часу виправлено о 23:40, потім ще раз о 23:50 → два «час уточнюється». → AC-37
- **EC-9** Подію сховано поправкою → без «час уточнюється». → AC-38
- **EC-10** Перезапуск Centrifugo чи обрив WebSocket → `resync` і `snapshot` з історії. → AC-20
- **EC-11** Збій пакета → пропущене видно при наступному читанні історії. → AC-21
- **EC-12** Реакція на повідомлення, яке щойно видалив автор → `not_found`. → AC-23
- **EC-13** Відповідь на повідомлення іншої кімнати → `not_found`. → AC-23
- **EC-14** Шквал 10 000 реакцій/хв на одне повідомлення → одна `update` за пакет. → AC-24, NFR-3
- **EC-15** Чат вимкнено, поки людина друкує → `chat-closed`, стан «недоступний», текст лишається. → AC-10, AC-45
- **EC-16** Оголошення, коли чат вимкнено → публікується, видно після ввімкнення в історії. → AC-35, [А8]
- **EC-17** Текст лише з емодзі чи справа наліво → `lang: und`. → AC-12
- **EC-18** Прохання стерти дані, поки повідомлення ще в історії Centrifugo (≤300 с) → прийнятий ризик: історія каналу спливає сама. → AC-39
- **EC-19** Привітання від власника паса в шквалі однакових → окремим повідомленням. → AC-31
- **EC-20** Кімната регіону (SPEC-24) → `invalid-input`. → AC-2
- **EC-21** Скарга, переклад, «утримано» → поведінка sim до SPEC-16. → Non-goal, AC-43
- **EC-22** 30 000 перепідключень за хвилину → поза хвилею. → Non-goal

## Non-functional requirements

**NFR-1 [server]** The server shall відповідати на `send` ≤150 мс p95 при 20 відправленнях/с на локальному стеку з фейком AI без затримки.
Verify: integration — load script 20 sends/s for 60 s, p95 ≤ 150 ms.

**NFR-2 [server]** The system shall доставляти повідомлення підписаним клієнтам ≤1 с p95 від відповіді `send` при 1 000 повідомлень/хв в одній кімнаті й 1 000 підписаних клієнтах на локальному стеку.
Verify: integration — `chat-traffic` load profile with k6 clients, p95 delivery ≤ 1 s.

**NFR-3 [server]** The server shall при 10 000 реакцій/хв на одне повідомлення публікувати в канал не більше 4 пакетів за секунду й не більше однієї `update` на повідомлення в пакеті.
Verify: integration — load profile, publication counter per channel.

**NFR-4 [server]** The server shall віддавати історію з 200 повідомлень ≤100 мс p95 на локальному стеку.
Verify: integration — load script 50 req/s, p95 ≤ 100 ms.

**NFR-5 [server]** The server shall приймати тіла `send` і `react` ≤4 КБ.
Verify: integration — 4.1 KB body → 413.

**NFR-6 [server, web]** The system shall зберігати й віддавати тексти повідомлень і оголошень лише як текст, а сайт — показувати їх без розмітки й автопосилань.
Verify: unit + e2e — text `<b>x</b> https://a.b` from the announcement renders literally.

**NFR-7 [server]** The server shall не пов'язувати IP чи відбиток з повідомленнями й не писати в журнали текст, нік чи id суб'єкта.
Verify: integration — log capture during sends contains no text, nick or subject id; message rows have no IP column.

**NFR-8 [server]** The server shall брати час рішень чату (ліміти, повільний режим, «зустріла», лічильник, «час уточнюється») лише з годинника сервера.
Verify: integration — time cases run on the test clock; static check finds no `Date.now()` in chat domain code.

**NFR-9 [web]** The site shall оголошувати нові рядки `announcement` і `time-pending` через наявний `role="log"` з `aria-live="polite"` не частіше разу на 30 с, з контрастом підпису ≥4.5:1.
Verify: e2e — axe on the chat with both kinds, no violations; announcement count check.

**NFR-10 [web]** The site shall мати кожен новий рядок інтерфейсу в усіх 4 файлах `messages/*.json`.
Verify: unit — i18n key-parity test green.

## Module interactions

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  participant R as Redis
  participant DB as Postgres
  participant M as Moderation
  participant RT as Centrifugo
  C->>S: POST /api/chat/send
  S->>R: idempotency, limits, rooms in 10 min
  S->>DB: ban, profile, pass
  S->>M: verdict kind message
  S->>DB: message insert
  S-->>C: ChatMessage or ApiError
  alt moderation ok and not collapsed
    S->>RT: batched messages event
  end
  RT-->>C: batch to subscribers
  Note over S,RT: scheduler at m plus 15 s and event-patch.changed publish system messages
```

- **Клієнт → сервер:** маршрути [А2]; помилки — `ApiError`; недоступність → `onConnection('unavailable')` (AC-44).
- **Сервер → Redis:** ідемпотентність, ліміти, кімнати за 10 хв, хвилини лічильника; недоступність → ліміти в пам'яті (AC-8), ідемпотентність — `unavailable`.
- **Сервер → Postgres:** повідомлення, реакції, бани, профіль, пас; недоступність → AC-14.
- **Сервер → модерація (SPEC-09):** вердикт до запису (AC-13); збій постачальника — запасний фільтр усередині SPEC-09.
- **Сервер → Centrifugo:** пакети `messages`, `update`, `deleted`, `slow-mode`; збій → AC-21.
- **Планувальник (SPEC-07) → сервер:** «зустріла» (AC-33, AC-34); **поправки (SPEC-04) → сервер:** `event-patch.changed` (AC-37).
- **Сервер → інші:** подія «Відповідь на повідомлення» (SPEC-19/21, AC-27); інтерфейс системних повідомлень (SPEC-19 `rating-leader`, AC-32); обробник FR-PLAT-13 (AC-39); ops (AC-41).

**Контракт (proposed, лише додаванням):**
- `POST /api/chat/send` — `{clientId: string 1..64, room: RoomId, text: string, replyToId?: string}` → `ChatMessage`; помилки `validation` (`empty`, `too-long`, `link-forbidden`, `nick-required`, `invalid-input`), `rate_limited` (`slow-mode` + `retryAfterMs` або без причини), `forbidden` (`banned`, `room-forbidden`), `unavailable` (`chat-closed` або `retryAfterMs`), `not_found` (відповідь), `conflict/in-progress`.
- `POST /api/chat/react` — `{room, messageId, reaction: ReactionId, on: boolean}` → `ok`; помилки `not_found`, `rate_limited`, `unavailable/chat-closed`, `validation`.
- `DELETE /api/chat/messages/:id` → `ok`; помилки `forbidden`, `not_found`, `unavailable/chat-closed`.
- `GET /api/chat/rooms/:room/history?limit=1..200` → `{messages: ChatMessage[], viewerAuthorId?: string, channel: string}`; помилки `validation/invalid-input`, `rate_limited`, `unavailable`.
- `ChatMessage` (дріт) = тип `lib/data/types.ts:205-221` без `deleteAt`, з `lang?: string` і `author.deleted?: true`; `isMine`, `reactions[].mine` — лише у відповідях з сесією.
- Канал: `RealtimeEnvelope` з подіями `ChatEvent` (`messages`, `update` з `reactions`/`moderation`, `deleted`, `slow-mode`); id конверта унікальний; системні — `SystemPayload` наявних видів.

## Inputs and provenance

| Input | Source | Producer | Freshness | Trusted |
|---|---|---|---|---|
| `clientId`, `room`, `text`, `replyToId` | тіло запиту | сайт відвідувача (підробний) | на запит | ні |
| `messageId`, `reaction`, `on`, `:id`, `:room`, `limit` | тіло, шлях, запит | сайт відвідувача | на запит | ні |
| Нік, прапор | профіль | SPEC-11 | на запит | так (перевірено при збереженні) |
| Бан, пас | права | SPEC-11 | на запит | так |
| Вердикт | модерація | SPEC-09 (AI чи фільтр) | на запит | так як рішення, текст — ні |
| Моменти півночі, країни | каталог з поправками | SPEC-04/07 | на імпорт/поправку | так |
| `event-patch.changed` | внутрішня подія | SPEC-04 | на поправку | так |
| Перемикачі `chat`, `chatRooms` | знімок `site` | SPEC-08 | на зміну | так |
| Текст оголошення | зріз адмінки | власник | на дію | так, лише власник; показ — як текст |

## Untrusted inputs

- `text` → нормалізація й спільні правила, ≤200 символів, тіло ≤4 КБ, вердикт модерації, показ лише як текст (AC-1, AC-3, AC-4, AC-13, NFR-5, NFR-6).
- `room` → лише `world` і країни каталогу (AC-2); обмеження кімнат (AC-6).
- `clientId` → 1…64, ключ у межах суб'єкта (AC-9).
- `replyToId`, `messageId`, `:id` → лише видимі повідомлення тієї ж кімнати; чуже видалити не можна (AC-23, AC-29).
- `reaction` → перелік `ReactionId` (AC-22); частота → ліміти (AC-8, AC-25, AC-40).
- Суб'єкт — лише з сесії; автор назовні — лише непрозорий id (AC-1); поля глядача — лише у приватній відповіді (AC-18, AC-19).
- Текст оголошення → лише власник, ≤500, показ як текст (AC-35, NFR-6).

## Design review

- DR-1 Шов пише маршрути як `/chat/...` (`lib/api/contracts/chat.ts`), сервер усе має під `/api` — accepted [А2] → AC-42.
- DR-2 `isMine`/`mine` не можуть їхати в спільному пакеті (`research-code.md` §1.2) — accepted [А4] → AC-18.
- DR-3 Префікс тестового класу в імені каналу (`domain/realtime/channels.ts:66`) — accepted, ім'я від сервера → AC-56.
- DR-4 `announcement` і `time-pending` падають у загальний рядок з порожнім текстом (`Message.tsx:343-358`) — accepted → AC-46, AC-47.
- DR-5 Сайт не читає `chat`/`chatRooms`; на `chat-closed`, `banned`, `room-forbidden` немає показу (`useChatSend.ts:68-90`) — accepted, наявні стани → AC-45.
- DR-6 Ключі `chatRooms` — вільний рядок (`domain/site/switches.ts:80-117`) — accepted [А3] → AC-10.
- DR-7 Пакет при збої скидається без повтору (`realtime/batcher.ts`, SPEC-06 OQ2) — accepted [А16] → AC-21.
- DR-8 `vip` без виробника; сайт показує `pass` і `vip` однаково — accepted [А14] → AC-11.
- DR-9 `review` без стану «утримано» до SPEC-16 — accepted [А1], [Q3] → AC-13.
- DR-10 Метрики `presence.*` позначені SPEC-15 (`ops.ts:597-598`), присутності в просторі `chat` немає — accepted [А19] → AC-41.
- DR-11 Розбіжність адресатів: FR-CHAT-26 — країна й «Світ», `frontend-seam.md:167` — «Світ» — accepted специфікацію → AC-37.
- DR-12 Шторки вгору — declined (В3) → Non-goal.
- DR-13 Публічний показ чату без SPEC-16 — deferred → [Q2], AC-50.

## Traceability

| AC / NFR | From | Packages | Verify |
|---|---|---|---|
| AC-1 | US-1, FR-CHAT-02, FR-CHAT-04, А20, EC-3, EC-4 | server, contracts | integration |
| AC-2 | US-1, FR-CHAT-01, В5, А3, EC-20 | server | integration |
| AC-3 | US-2, FR-CHAT-02, А20 | server | unit, integration |
| AC-4 | US-3, FR-MOD-01 | server | unit |
| AC-5 | US-3, FR-CHAT-02, FR-ID-16, EC-2 | server | integration |
| AC-6 | US-3, FR-CHAT-01, А7, EC-5 | server | integration |
| AC-7 | US-3, FR-CHAT-02, А7 | server | integration |
| AC-8 | US-3, FR-CHAT-05, NFR-14, А7 | server | integration |
| AC-9 | US-2, FR-CHAT-03, FR-PLAT-15, А6, EC-1 | server | integration |
| AC-10 | US-6, FR-SITE-04, А3, А8, EC-15 | server | integration |
| AC-11 | US-1, FR-CHAT-28, В1, А14, DR-8 | server | integration |
| AC-12 | US-1, FR-I18N-03, А13, EC-17 | server, contracts | integration |
| AC-13 | US-3, FR-CHAT-24, А1, Q3, DR-9 | server | integration |
| AC-14 | US-2, NFR-14 | server | integration |
| AC-15 | US-1, FR-CHAT-04, FR-RT-06 | server | integration |
| AC-16 | US-1, FR-CHAT-24 | server | integration |
| AC-17 | US-1, FR-CHAT-06, А5 | server, contracts | integration |
| AC-18 | US-1, А4, DR-2 | server, contracts | integration |
| AC-19 | US-6, FR-RT-09, А5 | server | integration |
| AC-20 | US-6, FR-RT-05, FR-CHAT-24, EC-10 | web | unit |
| AC-21 | US-1, А16, DR-7, EC-11 | server | integration |
| AC-22 | US-4, FR-CHAT-07, А6 | server, contracts | integration |
| AC-23 | US-4, FR-CHAT-07, А15, EC-12, EC-13 | server | integration |
| AC-24 | US-4, FR-CHAT-25, EC-14 | server | integration |
| AC-25 | US-4, FR-CHAT-25, А7 | server | integration |
| AC-26 | US-4, FR-CHAT-07 | server | integration |
| AC-27 | US-4, FR-CHAT-22, А15 | server | integration |
| AC-28 | US-4, FR-CHAT-07, А6 | server | integration |
| AC-29 | US-4, FR-CHAT-07 | server | integration |
| AC-30 | US-5, FR-CHAT-08, А9, Q1 | server | integration |
| AC-31 | US-5, FR-CHAT-08, Q1, EC-19 | server | integration |
| AC-31a | US-5, FR-CHAT-08, Q1, А9 | web | unit |
| AC-32 | US-5, FR-CHAT-16, В1 | server | unit, integration |
| AC-33 | US-5, FR-CHAT-17, FR-CLK-10, FR-CLK-16, А10, EC-6 | server | integration |
| AC-34 | US-5, FR-CLK-12, А10, EC-7 | server | integration |
| AC-35 | US-5, FR-CHAT-18, В8, А11, EC-16 | server | integration |
| AC-36 | US-5, А11 | server | integration |
| AC-37 | US-5, FR-CHAT-26, В8, А12, DR-11, EC-8 | server | integration |
| AC-38 | US-5, FR-CHAT-26, А12, EC-9 | server | integration |
| AC-39 | US-7, FR-PLAT-13, FR-PRIV-05, А17, EC-18 | server | integration |
| AC-40 | US-3, NFR-06, FR-PLAT-14, А6 | server | integration |
| AC-41 | US-8, В6, А19, SPEC-13b hand-off, DR-10 | server | integration |
| AC-42 | US-8, ШВ-09, А2, DR-1 | contracts, web | unit |
| AC-43 | US-8, waves.md:327, А18 | web | unit |
| AC-44 | US-6, FR-CHAT-23, конституція III | web | e2e |
| AC-45 | US-6, FR-SITE-04, В7, DR-5, EC-2, EC-15 | web | e2e |
| AC-46 | US-5, В2, DR-4 | web | e2e |
| AC-47 | US-5, В2, DR-4 | web | unit, e2e |
| AC-48 | US-7, FR-PRIV-05, А17 | web | unit |
| AC-49 | US-8, конституція XI, waves.md:327 | web | e2e |
| AC-50 | US-8, Q2, DR-13, SPEC-06 hand-off | web | unit |
| AC-51 | US-8, В1, В4 | server, web | unit |
| AC-52 | US-8, waves.md:328, А21, EC-21 | server | integration |
| AC-53 | US-8, В2, конституція XII | web | e2e |
| AC-54 | US-8 | docs-patch | manual |
| AC-55 | US-3, А7 | server | unit |
| AC-56 | US-1, В5, DR-3 | server, web | integration |
| NFR-1 | US-1, FR-CHAT-04 | server | integration |
| NFR-2 | US-1, FR-CHAT-04, FR-RT-07, NFR-01 | server | integration |
| NFR-3 | US-4, FR-CHAT-25, EC-14 | server | integration |
| NFR-4 | US-1, FR-CHAT-06 | server | integration |
| NFR-5 | US-3, FR-PLAT-14 | server | integration |
| NFR-6 | US-3, NFR-07 | server, web | unit, e2e |
| NFR-7 | US-7, FR-PRIV-03, конституція VI | server | integration |
| NFR-8 | US-5, конституція VIII | server | integration |
| NFR-9 | US-5, конституція V | web | e2e |
| NFR-10 | US-5, В2 | web | unit |

## Зміни після планування

Ще немає.

## Open questions

Маркерів немає; питання нижче не блокують.

1. **Власнику ([Q1], [Q2], [Q3])** — відповіді отримано 2026-11-27: Q1 — лічильник лише в тихому режимі з пасом (AC-30, AC-31, AC-31a); Q2, Q3 — типові (AC-50, AC-13).
2. **SPEC-16:** заміна `review` → «утримано», зріз повільного режиму, проводка `authorPath`, `report`, `translate` на http; сталі [А7] стають налаштуваннями адмінки.
3. **SPEC-23:** масштаб 30 000 підключень, шторм перепідключень «Світу» (FR-RT-09), метрики `presence.rooms` і `presence.realtimeConnections`.
4. **Хвиля приватності:** очищення повідомлень і реакцій через 30 днів після свята (FR-PRIV-06) за декларативним рядком AC-39.
5. **Застарілі документи:** FR-MOD-06 (`spec.md:855`) і конституція VII досі згадують DeepSeek і тости — поза SPEC-15, для оркестратора.
