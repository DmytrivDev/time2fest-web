# Spec: Оплати й пас — Новорічний пас $7 через Creem (MoR): замовлення з ідемпотентним стартом і версією ціни, згоди 18+ і «негайна видача», підписаний вебхук як єдине джерело видачі, повернення й чарджбеки, автопауза, захист від перебору карток, звірка, `checkout` на http, покупка на передстартовому сайті
Spec ID: SPEC-17
Status: approved
Supersedes: none

## Джерела

- Хвиля: `D:/Work/Pets/Time2Fest/specs/002-backend/waves.md:354-364` (картка, написана під PayPro, — тут переписано під Creem), ШВ-11 `:735`, ШВ-16 `:740`; передачі в SPEC-17: SPEC-05 `:143` (маршрут вебхука), SPEC-08 `:181-183,1158` (товари, `import products`, перемикач `payments`), SPEC-10 `:217` (пошта), SPEC-11 `:239` (паси), SPEC-20 (реєстр даних суб'єкта, К5).
- Вимоги: FR-PAY-01…08, 11, 13, 15…21 (`specs/002-backend/spec.md:772-804`), NFR-09 (`:878`), FR-SITE-07 (`:626`), FR-ID-08 (`:637`), FR-PLAT-13 (`:497`), FR-PRIV-05 (`:906`), FR-MAIL-06 (`:601`), SC-007 (`:1015`), A-7 (`:1149`), A-23 (`:1165`), §8.3 пп. 12-13 (`:1082-1083`), §10.1 (`:1180-1185`).
- Нотатки досліджень (2026-11-30): `spec-17/research-docs.md` (документи й рішення), `spec-17/research-code.md` (код `master`), `docs/research_notes/payments-mor/2026-11-30-creem-api-spec17.md` (звірені факти API Creem; далі — «нотатка Creem»).
- Юридичні чернетки: `docs/legal/drafts/terms.{en,uk}.md` (3.2 — вік, 5.4a — відмова від відкликання, 6.1-6.6 — пас), `refunds.{en,uk}.md`, `open-questions.md` #16; тексти передстартового сайту `web/content/prelaunch/legal/*.md` (`edition.json`).
- Сайт: `docs/site/pass.md` (стани покупки, `ReturnNotice`, пакет станів 26.11 №9 «Оплату повернено»), макети `pdz-09-refunded.d1520`, `pdz-09-refunded.p390`.
- Сервіси: `docs/services/creem.md`, `docs/research_notes/payments-mor/2026-11-26-creem-review-deep.md`.

## Рішення власника

- **В1.** Єдиний платний продукт — Новорічний пас **$7** разово на поточний Новий рік; тостів, реклами й підписки немає (`docs/decision.md`, 2026-11-26). → Non-goals, AC-1, AC-41
- **В2.** Merchant of record — **Creem** (PayPro відмовив 25-26.11); ціни з податком усередині, Creem утримує податок із суми (`docs/decision.md`, 2026-11-26). → AC-7, AC-41
- **В3.** Одразу після покупки (на передсвятковому сайті): налаштування сповіщень, створення свого графіка святкування, перегляд свого плану на карті; з 31.12 — функції чату (тихий режим, переклад тощо). Сторінка паса чесно ділить «доступно одразу» і «з 31.12» (`docs/decision.md`, 2026-11-30). → AC-53, AC-54
- **В4.** Перед оплатою — дві обов'язкові галочки: «Мені 18 або більше» і згода на негайну видачу з втратою 14-денного права відкликання в ЄС; галочка правомірна, бо частина функцій видається одразу; формулювання звірити з юридичними текстами (`docs/decision.md`, 2026-11-26, 2026-11-30). → AC-6, AC-50, AC-54
- **В5.** Повернення — 30 днів; повернення чи чарджбек вимикає пас; автоматичне повернення: другий пас на ту саму пошту чи акаунт, оплата не збігається із замовленням, оплата після видалення акаунта (`docs/decision.md`, 2026-11-26; `refunds.en.md`). → AC-20…AC-23, AC-31, AC-32
- **В6.** Після свята пас не продається; лише поточний Новий рік (`docs/decision.md`, 2026-11-26). → AC-11
- **В7.** Перевірка Creem — на передсвятковому сайті `time2fest.com` з графіком і **повною** покупкою паса; демо святкового сайту — доповненням (`docs/decision.md`, 2026-11-30). → AC-55…AC-58, AC-60, OQ-1, OQ-4
- **В8.** Стан №9 «Оплату повернено, пас вимкнено» затверджено (пакет станів 26.11). → AC-52
- **В9.** DNS і записи робочого домену, платне, робочі ключі, викладання робочого середовища — лише після «так» власника; ключі — лише назвами змінних (`CLAUDE.md`, `docs/services/README.md`). → AC-43, AC-57, AC-58, AC-60
- **В10.** Передстартовий сайт — лише наявні компоненти й дизайни сайту (`web/CLAUDE.md`). → AC-55
- **В11.** Підтримка — `support@time2fest.com`, відповідь ≤3 робочих днів (`docs/decision.md`, 2026-11-26). → AC-48, AC-54
- **В12.** (OQ-1, 2026-11-30) Робочий сервер — окремий Compose `t2f-production` на наявному `t2f-main` за тунелем `o.time2fest.com`; назовні лише `time2fest.com/api/*` через Worker `t2f-prelaunch`; вебхук `https://time2fest.com/api/webhooks/creem`. Кожен крок DNS, правил Cloudflare і викладання — окремим «так» власника через оркестратора. → AC-56…AC-58, AC-60
- **В13.** (OQ-2, 2026-11-30) Повернення — будь-яке протягом 30 днів за листом на `support@time2fest.com`, без перевірки використання; повертає власник у кабінеті Creem, пас вимикає вебхук. → AC-31, AC-54
- **В14.** (OQ-3, 2026-11-30) Товари в Creem (test і live): пас $7 і запасний $5, USD, разові, податок у ціні. → AC-41
- **В15.** (OQ-4, 2026-11-30) Графік, сповіщення й карта на передстартовому сайті — окреме коротке завдання одразу після SPEC-17; подання в Creem — після нього. → AC-55, Non-goals
- **В16.** (2026-11-30) Після кожної покупки ми самі надсилаємо лист-підтвердження з текстом згод (копія згоди на негайну видачу й 18+ на носії, що зберігається); картка «Мої Нові роки» лишається в групі «З 31.12»; юридичні тексти G1 затверджено, редакція 2026-12-03 (`docs-patch.md`, Умови 5.4a і 5.1). → AC-6, AC-54, AC-63

## Рішення сесії

Кожне — рішення сесії `[А]`; ведучий хвилі може змінити; кожне перевіряється в AC або NFR.

- **[А1] Клієнт Creem — власний, без SDK:** `fetch` + `node:crypto`, заголовок `x-api-key`, база за `CREEM_MODE` (`test` → `https://test-api.creem.io/v1`, `live` → `https://api.creem.io/v1`), ізольоване перевизначення `CREEM_API_BASE` лише для фейку в класі `test`; тайм-аут виклику 5 с. Поза класом `production` режим примусово `test`. → AC-43, AC-44
- **[А2] Замовлення — власна таблиця `orders`** (сирий SQL, як таблиці чату SPEC-15) і вхідна скринька подій `payment_events` (унікальний id події Creem). Стани в дроті: `open → pending → paid | cancelled | expired`, з `paid` → `refunded`; `declined` лишається в типі для сумісності, але сервер його не ставить — Creem не надсилає подій про відмову (нотатка Creem §5). Внутрішній стан повернення `refundDue` у дроті показується як `paid` (гроші ще не повернено). → AC-1, AC-47, DR-3
- **[А3] `open` → `pending`:** `open` — замовлення записано, сесію Creem ще не створено; `pending` — сесію створено, `checkoutUrl` видано, `pendingSince` = мить створення сесії. → AC-7, AC-13
- **[А4] Зв'язок із Creem:** `request_id` = id нашого замовлення, `metadata = {orderId}`, `customer.email` = пошта з нашої форми, `success_url` = `<returnPath>?order=<id>` на власному домені; параметри редиректу Creem (`checkout_id`, `signature` тощо) для видачі ігноруються — лише UX. → AC-7, AC-8, AC-17
- **[А5] `grantRef` = `creem:<orderId>`** — один пас на замовлення; повтор видачі й відкликання ідемпотентні через `passes.grantPass/revokePass` (SPEC-11). `issuedAt` = мить оплати з події Creem, щоб пізній вебхук видав пас поточного сезону. → AC-17, AC-31, EC-9
- **[А6] Порядок станів:** пізніший стан не перетирається ранішим: `refunded` > `paid` > `cancelled | expired | pending | open`. Перевірений `checkout.completed` переводить `cancelled`/`expired` у `paid` (гроші взято — пас видається); `checkout.completed` після `refunded` пас не видає. Виняток — замовлення, скасовані стиранням даних (`internal='erased'`): `checkout.completed` не переводить їх у видачу, а запускає автоповернення [А24]. → AC-18, AC-22, EC-3, EC-4
- **[А7] Дублікати:** спершу за id події (`evt_…`, автоматичні повтори його зберігають), потім за діловим ключем — id сесії для `checkout.completed`, id транзакції для `refund.created` і `dispute.created` (ручне повторне надсилання з кабінету Creem має новий id події). → AC-16
- **[А8] Сирий вебхук:** новий параметр рядка маршруту `rawBody: true` дає обробнику точні байти тіла до розбору JSON; маршрут `POST /api/webhooks/creem` — `public`, `sameOriginExempt`, `maxBodyBytes` 64 КіБ, власний ліміт за IP; підпис — HMAC-SHA256 hex від сирого тіла з `CREEM_WEBHOOK_SECRET[_TEST]`, порівняння за сталий час. Спершу запис у скриньку в одній транзакції, потім обробка; відповідь 200 лише після запису. → AC-14…AC-16, AC-24
- **[А9] Строк незавершеного замовлення — 60 хв** (налаштування): строк сесії Creem не задокументовано; перед `expired` сервер питає `GET /v1/checkouts`; якщо Creem недоступний — замовлення лишається `pending` до наступної спроби. → AC-29
- **[А10] Автоповернення** — `POST /v1/refunds {transaction_id}` (лише повне); збій чи `429` → внутрішній стан `refundDue`, тривога `page`, повтор задачею кожні 15 хв до 24 год, далі — власник у кабінеті Creem; стан `refunded` ставить лише подія `refund.created`. → AC-20…AC-23
- **[А11] Будь-яке повернення з Creem** (наше автоматичне, з кабінету власника, з ініціативи Creem у межах 60 днів) і `dispute.created` → пас відкликано; людські запити на повернення — листом на підтримку, повертає власник у кабінеті Creem; кнопки «Повернути» на сайті в цій хвилі немає. → AC-31, AC-32, OQ-2
- **[А12] Чарджбек** у дроті — той самий `refunded` (затверджений стан №9), внутрішня причина `dispute`, тривога `page`. → AC-32
- **[А13] Закриття продажу:** після межі продажу (типово `2027-01-01T14:00:00Z` = умови 6.2; змінна середовища `T2F_PASS_SALE_END` поруч із `T2F_SEASON_END`) старт відповідає наявним `unavailable/payments-off` — нового видимого стану немає; замовлення, почате до межі, з пізнім вебхуком видається. → AC-11, EC-9
- **[А14] Згоди на старті:** тіло старту має `consent {age18: true, immediateSupply: true, textVersion}` і `locale` (мова сайту: uk/en/es/fr; інше значення або відсутнє → `en`); сервер пише в замовлення обидві згоди, `textVersion`, `locale` і мить із годинника сервера; без обох — `validation/invalid-input` без виклику Creem. `textVersion` — ідентифікатор редакції юридичних текстів (`edition.json`), сервер приймає лише чинні редакції зі свого списку. → AC-6, AC-54
- **[А15] Пошта:** пошта паса — з нашої форми (FR-PAY-03); пошту з події Creem (`customer.email`) записуємо окремо як `providerEmail`; квитанцію (чек) надсилає Creem; наші власні листи — про автоповернення (FR-PAY-19, AC-48) і лист-підтвердження згод після покупки (В16, AC-63), шаблони в `server/src/mail/templates/`, клас `other`, id листа детермінований з id замовлення. → AC-7, AC-48, AC-63
- **[А16] Тримач паса:** увійшов — `{account}`; гість — `{device, paymentEmail}` (FR-ID-08); приєднання — наявний `attachOnSignIn` (SPEC-11). → AC-17
- **[А17] Сигнал збою Creem:** тайм-аут, мережа, 5xx, `429`, `401/403` (ключ), нерозбірна відповідь наших викликів і провал перевірки справності — `GET /v1/products/<pass product>` кожні 60 с; `400/404` на дані з запиту не рахуються. → AC-34
- **[А18] Перебір карток:** Creem не повідомляє про відмови карток, тож сигнал FR-PAY-20 — сплеск стартів від нових суб'єктів (типово 200 за 10 хв; до 2026-12-26 - 20) або сплеск замовлень, що спливли без оплати (типово 10 за 10 хв). → AC-39
- **[А19] Статус для акаунта — через особистий канал** з префіксом від сервера (SPEC-16 [А15]), подія `order`; гість і передстартовий сайт — лише опитування 1 → 2 → 5 с до 2 хв (`useOrderReturn`). → AC-27
- **[А20] Контракт `checkout` переїжджає в `packages/contracts`** (`checkout.ts`, `checkout.schemas.ts`, `checkoutGuard.ts`) без гілки тосту: `Product = {kind:'pass'}`, без `Order.gift`, `Order.toast`, причин `banned`, `toasts-closed`, `tier-off`, `countries`; додано `consent` у старт. Це навмисна недодавальна зміна (В1). → AC-1
- **[А21] Товари:** `import products` читає файл відповідності `ключ → id товару Creem` (лише ключ `pass` і запасні під ним), перевіряє кожен товар `GET /v1/products/{id}` (USD, `onetime`, `tax_mode: inclusive`, `active`) і пише в каталог; справжній адаптер `ProductCatalog` читає каталог, а не Creem на кожен запит. → AC-41, AC-42
- **[А22] Передстартовий сайт досягає сервера через той самий домен:** Worker `t2f-prelaunch` отримує маршрут `time2fest.com/api/*` → `ORIGIN_URL` робочого середовища (тіло й відповідь без змін, як `workers/edge/src/proxy.ts`), тож cookie першої сторони, без CORS; `/api/webhooks/creem` проходить із сирим тілом і без перевірки ботів (Creem не має фіксованих IP; Bot Fight Mode пропуском не обходиться — нотатка Creem §8). Без `ORIGIN_URL` Worker відповідає на `/api/*` `503` у форматі `ApiError` `unavailable`. Викладання, DNS, Cloudflare й робочі ключі — оркестратор після «так» власника. → AC-55…AC-58, OQ-1
- **[А23] Покупка на передстартовому сайті** — гостем за пристроєм (без входу), з наявних компонентів `PassBuy`/`ReturnNotice` і наявного примітиву галочки форм сайту; графік, сповіщення й план на карті на передстартовому сайті — поза хвилею (OQ-4). → AC-55, Non-goals
- **[А24] Стирання проти [А6]:** замовлення, скасоване стиранням даних суб'єкта (AC-46), позначається внутрішнім `internal='erased'`; пізній `checkout.completed` для нього не переводить у видачу паса, а запускає автоповернення (причина `account-deleted`), бо [А6] інакше видав би пас стертому суб'єкту всупереч AC-22. → AC-22, AC-46
- **[А25] «Новий суб'єкт» для [А18]:** суб'єкт без жодного замовлення, створеного понад 10 хв тому, і без активного паса; наявні покупці під посилене обмеження не потрапляють. → AC-38
- **[А26] `dispute.created` після повернення:** якщо замовлення вже `refunded` (Creem повертає кошти при чарджбеку), стан лишається `refunded`; причину `dispute` ставимо лише коли причини ще немає; тривога `payments/dispute` піднімається в будь-якому разі. → AC-32
- **[А27] Ескалація тривог — окремими кодами:** один код у реєстрі SPEC-13b має один рівень, тож: `payments/webhook-signature` (`log`) і `payments/webhook-signature-burst` (`page`, ≥10 за 10 хв); `payments/autoresume` (`info`) і `payments/autopause-long` (`page`); `payments/refund-overdue` (`page`, після 24 год); `payments/inbox-stuck` (`page`). → AC-15, AC-23, AC-24, AC-36, AC-40

- **[А28] Рішення за підсумками рецензії й реалізації (30.11):**
  - **Автовідновлення = `page`** (AC-36): `payments/autoresume` піднімається лише коли перемикач справді змінився, один раз за цикл автопаузи.
  - **Ліміти старту за IP (S17-01):** рядки `checkout-start-ip` (10/хв) і `checkout-start-ip-day` (50/добу), fail-closed, лічаться на кожен старт і кожен повтор clientId. Відповідь Creem `429` не є збоєм провайдера й не вмикає автопаузу; 10 × `429` за 60 с → `payments/creem-rate-limited` (`log`, раз на 10 хв).
  - **`pass-owned` лише власнику (S17-02):** лише власний пристрій/акаунт чи власна пошта акаунта, що увійшов; пошта з форми не перевіряється (AC-9, EC-8).
  - **Версія згоди:** прийнято найновішу з `LEGAL_TEXT_VERSIONS`; попередню (`2026-11-26`) — лише до дати новішої редакції + 24 год, тобто з 2026-12-04 `2026-11-26` відхиляється (S17-07). Усе, що шле стару версію на справжній сервер (тести, k6), мусить слати найновішу.
  - **A17-01 відкладено:** повна інверсія залежності rights↔payments (порт rights із підставним пошуком повернення, `passes.isActiveByGrantRef`) — велика міжмодульна зміна, не помилка коректності; зроблено лише єдиний `domain/payments/grantRef.ts`. Окреме завдання після хвилі.
  - **`CREEM_MODE` без типового значення**, обов'язковий у production (S17-08); подія іншого режиму → `200 ignored` + `payments/mode-mismatch` (`page`).

## Problem and user

Сайт продає пас лише в імітації (`lib/api/sim/checkout.ts`): на сервері немає замовлень, вебхука, повернень, а контракт оплати живе лише у `web` і досі несе тости й PayPro (`research-code.md` §2-3). PayPro відмовив, тепер MoR — Creem зі своїм підписом вебхука, без подій про відмови й без фіксованих IP (нотатка Creem). Галочок 18+ і «негайна видача», яких вимагають рішення власника й умови 5.4a, немає (`PassBuy.tsx:134-160`). Для перевірки Creem власник показує передстартовий `time2fest.com`, але той Worker лише віддає статику й не має `/api` (`research-code.md` §7). Без цієї хвилі людина не може купити пас, а власник — подати магазин на перевірку.

## Goals / Non-goals

**Goals:** контракт `checkout` у пакеті контрактів і на http; замовлення з ідемпотентним стартом, версією ціни, згодами й `returnPath`; сесія Creem; підписаний вебхук як єдине джерело видачі; правила «оплачено, а видати не можна»; повернення й чарджбеки з відкликанням паса; строк і скасування; автопауза й автовідновлення; захист від перебору карток; звірка; `import products` і справжній каталог; фейк Creem, дверцята, ops-реєстр, обробник FR-PLAT-13; стан «повернено», чесна сторінка паса й юридичні тексти в сайті; покупка на передстартовому сайті через `time2fest.com/api/*`; повний цикл у Test Mode Creem.

**Non-goals:**
- Тости, подарунок паса за тост, перевірка країн і банів на старті тосту, FR-PAY-09/10/12/14/22 і рядки тостів FR-PAY-19 — В1.
- Підписка, реклама, часткові повернення через API (Creem їх не має), кнопка «Повернути» на сайті — В1, [А11].
- Інтерфейс графіка, налаштувань сповіщень і плану на карті на передстартовому сайті (сервер для них уже є, `endpoints/me.ts`) — OQ-4.
- Створення робочого сервера, DNS, правил Cloudflare, живих ключів і відкриття Payout Account — дії оркестратора й власника за В9; хвиля дає код, конфіги й ручні AC.
- Переклади нових рядків es/fr сторінки паса понад ключі в усіх 4 файлах — SPEC-25.
- Лист-квитанція від нас — квитанцію надсилає Creem [А15].
- Податки, валюти, країна покупця — справа MoR (В2).

## User stories

- **US-1** Як відвідувач, я купую пас за $7 на сторінці Creem і одразу бачу «Оплату підтверджено» й пас активним. → AC-4…AC-10, AC-17, AC-26, AC-27, AC-50
- **US-2** Як покупець з ЄС, я свідомо підтверджую вік 18+ і негайну видачу, а сайт чесно каже, що доступно одразу, а що з 31.12. → AC-6, AC-50, AC-53, AC-54
- **US-3** Як покупець, я отримую гроші назад, коли пас не можна видати, і бачу «Оплату повернено, пас вимкнено» після повернення. → AC-20…AC-23, AC-31, AC-32, AC-52
- **US-4** Як власник, я сплю спокійно: збій Creem ставить оплати на паузу й знімає її сам, перебір карток гальмується, звірка ловить розбіжності. → AC-34…AC-40
- **US-5** Як власник, я подаю магазин у Creem з `time2fest.com`, де покупка працює повністю. → AC-55…AC-60
- **US-6** Як розробник, я перевіряю оплату без Creem — на фейку з підписами, повторами й поверненнями. → AC-2, AC-3, AC-44, AC-45
- **US-7** Як суб'єкт даних, я отримую й стираю свої дані замовлень, а облік лишається знеособленим. → AC-46, AC-49

## Acceptance criteria (EARS)

**Пакети:** `server` (`server/`), `contracts` (`packages/contracts/`), `web` (`lib/`, `components/`, `app/`, `messages/`, `content/`, `tests/`), `fakes` (`fakes/creem/`), `infra` (`workers/prelaunch/`, `infra/cloudflare/`, `infra/ops/`), `docs-patch` (документи поза репозиторієм `web/`).

### Контракт і адаптер `checkout` (FR-PAY-01, 07, 18; ШВ-11)

**AC-1 [contracts, web]** The contracts shall містити домен `checkout` (`checkout.ts`, `checkout.schemas.ts`, `checkoutGuard.ts`) з `Product = {kind:'pass'}`, станами `open|pending|paid|declined|cancelled|expired|refunded`, `consent` у тілі старту й без гілок тосту [А20]; `web/lib/api/contracts/checkout.ts` реекспортує їх, а жоден виклик `checkout` з товаром тосту не лишається.
Verify: unit — schema and guard accept a pass order and reject `{kind:'toast'}`; contract-surface baseline regenerated, the diff shows the new domain and the removed toast arm only; static check finds no `kind: 'toast'` passed to `checkout.start` in `lib/`, `stores/`, `components/`.

**AC-2 [web]** The site shall мати `checkout` у `HTTP_DOMAINS` і адаптер `createHttpCheckout` за зразком `lib/api/http/chat.ts` (ін'єктований `fetch`, `credentials:'include'`, відповіді через охоронця з пакета контрактів, помилки через `errorOf`), а імітація `lib/api/sim/checkout.ts` — ті самі стани й причини без PayPro.
Verify: unit — adapter tests with an injected fetch cover start, status, cancel, open and error mapping; static check finds no `PayPro`/`PAYPRO` in `lib/api/`.

**AC-3 [web, server]** The wave shall додати набір `tests/contract/checkout.suite.ts`, який проходить і на `sim`, і на `http` (`checkout.http.test.ts` проти сервера з фейком Creem).
Verify: integration — the suite is green on both adapters.

**AC-61 [contracts, server, web]** The contracts shall явно змінити схему сесії `/api/me`: стан покупного паса отримує варіант `refunded` із датою `refundedAt` (AC-33), охоронець і базова лінія поверхні контрактів оновлюються разом із доменом `checkout` (AC-1), а адаптери `sim` і `http` віддають однакову форму.
Verify: unit — session schema and guard accept `{status:'refunded', refundedAt}` and reject a refunded pass without a date; contract-surface baseline diff lists this change next to the `checkout` domain; `checkout.suite` covers the refunded session on `sim` and `http`.

### Старт оплати (FR-PAY-01, 02, 03, 11, 15, 21)

**AC-4 [server]** WHEN `POST /api/checkout` приходить повторно з тим самим `clientId` від того ж суб'єкта, the server shall повернути те саме замовлення й `checkoutUrl` без другої сесії Creem (межі — FR-PLAT-15).
Verify: integration — two identical starts → one order row, one `POST /v1/checkouts` in the fake request log.

**AC-5 [server]** IF `priceVersion` у старті не дорівнює чинній версії паса в знімку `site`, THEN the server shall відповісти `conflict/price-changed` і не створити замовлення.
Verify: integration — owner picks another product between snapshot read and start → 409 `price-changed`, zero orders; repeated after a rollback where `priceVersion` restarts at 1 (SPEC-08 review note).

**AC-6 [server]** IF тіло старту не має `consent.age18 === true` і `consent.immediateSupply === true` або `consent.textVersion` не з переліку чинних редакцій, THEN the server shall відповісти `validation/invalid-input` без замовлення й без виклику Creem; інакше the server shall записати в замовлення обидві згоди, `textVersion`, мову сайту `locale` (uk/en/es/fr, інакше `en`) і мить із годинника сервера [А14].
Verify: integration — each missing or false flag and an unknown version → 400, fake log empty; a valid start stores `consent_age18_at`, `consent_supply_at`, `consent_text_version`.

**AC-7 [server]** WHEN старт прийнято, the server shall записати замовлення зі станом `open` (товар `pass`, id товару Creem, ціна в центах, `priceVersion`, пошта з форми, тримач), створити сесію `POST /v1/checkouts` з `product_id`, `request_id` = id замовлення, `metadata.orderId`, `customer.email` і `success_url` [А4], зберегти id сесії, перевести замовлення в `pending` і повернути `{order, checkoutUrl}` [А3].
Verify: integration — fake receives exactly these fields; order row holds the session id and `pending`; response validates with the contract guard.

**AC-8 [server]** IF `returnPath` не є шляхом на власному домені сайту (абсолютна адреса, `//`, схема, керівні символи), THEN the server shall замінити його на `/` у `success_url`.
Verify: unit — table of 10 hostile and 3 valid paths.

**AC-9 [server]** IF акаунт суб'єкта чи цей пристрій уже має активний пас, або пас є на власній пошті акаунта, що увійшов (`view`, `passOwnedByEmail` лише для своєї пошти), THEN the server shall відповісти `conflict/pass-owned` без замовлення й без виклику Creem; пошту, введену у формі, на наявність паса не перевіряємо (не оракул, S17-02) — оплачений дублікат повертається автоматично (AC-21).
Verify: integration — device/account with a pass → 409; signed-in account whose own email has a pass → 409; a typed email that has a pass → start proceeds (no oracle), fake log has the session; fake log empty on 409.

**AC-10 [server]** IF `switches.payments` чи `switches.pass` вимкнено або товар паса не вибрано в каталозі, THEN the server shall відповісти `unavailable/payments-off` без замовлення.
Verify: integration — each of the three conditions → 503 `payments-off`.

**AC-11 [server]** WHEN годинник сервера пройшов межу продажу паса `T2F_PASS_SALE_END` [А13], the server shall відповідати на старт `unavailable/payments-off`.
Verify: integration — test clock one second before the limit → start accepted; at the limit → 503 `payments-off`.

**AC-12 [server]** The server shall обмежувати старти рядком `checkout-start` (типово 5 за хвилину й 20 за добу на суб'єкта) і відповідати `rate_limited` з `retryAfterMs`.
Verify: integration — 6th start in a minute → 429; row present in `registries/rateLimits.ts` test.

**AC-13 [server]** IF виклик `POST /v1/checkouts` не вдався (тайм-аут, мережа, 5xx, `429`), THEN the server shall лишити замовлення `open` без `checkoutUrl`, відповісти `unavailable` і зарахувати збій у сигнал автопаузи; повтор старту з тим самим `clientId` пробує створити сесію знову.
Verify: integration — fake `down` → 503 and one failure counted; after `up` the same `clientId` → `pending` with a URL.

### Вебхук (FR-PAY-04, 05, 06, 19; NFR-09)

**AC-14 [server]** The server shall мати параметр рядка маршруту `rawBody: true`, з яким конвеєр не розбирає JSON до обробника й передає точні байти; маршрут `POST /api/webhooks/creem` має `public`, `sameOriginExempt`, `maxBodyBytes` 64 КіБ і ліміт `creem-webhook` за IP [А8]; заглушка `paypro-webhook` прибрана.
Verify: integration — a body with insignificant whitespace reaches the handler byte-identical; 65 KiB → 413; a cross-origin POST is not rejected by the Origin check; static check finds no `paypro` in `server/src`.

**AC-15 [server]** IF заголовок `creem-signature` відсутній або не дорівнює HMAC-SHA256 hex від сирого тіла з секретом поточного режиму, THEN the server shall відповісти 401, не змінювати замовлень і пасів і підняти тривогу `payments/webhook-signature` (`log`), а від 10 таких за 10 хв — окрему тривогу `payments/webhook-signature-burst` (`page`) [А27].
Verify: integration — missing, wrong-secret, one-byte-changed body and re-serialised JSON with the original signature → 401, zero writes; 10 bad in 10 min raise one `payments/webhook-signature-burst` `page`.

**AC-16 [server]** WHEN подія з тим самим id або той самий діловий ключ [А7] приходить удруге, the server shall відповісти 200 і нічого не змінювати.
Verify: integration — fake sends the same event 3 times and a manual resend with a new event id → one grant, one state change.

**AC-17 [server]** WHEN перевірений `checkout.completed` збігається із замовленням (`request_id`, id товару, сума `amount` і валюта USD), the server shall перевести замовлення в `paid` з `paidAt` і `providerEmail` і видати пас `grantPass({holder, source:'purchase', grantRef:'creem:<orderId>', issuedAt: paidAt})` [А5, А16].
Verify: integration — guest order → device pass with the form email; signed-in order → account pass; `hasPass` true; the second identical event does not create a second pass.

**AC-18 [server]** The server shall обробляти події незалежно від порядку за [А6].
Verify: integration — `refund.created` before `checkout.completed` → order `refunded`, no active pass; `checkout.completed` for `cancelled` and `expired` orders → `paid` and a pass; `checkout.completed` after `refunded` → no pass.

**AC-19 [server]** IF перевірена подія не знаходить замовлення за `request_id`/`metadata.orderId`, THEN the server shall відповісти 200, записати подію в скриньку з позначкою `unmatched` і підняти тривогу `payments/unknown-order` (`page`).
Verify: integration — signed event with a foreign `request_id` → 200, inbox row `unmatched`, one alarm.

**AC-20 [server]** IF у `checkout.completed` товар, сума чи валюта не збігаються із замовленням, THEN the server shall записати фактично оплачене, не видавати пас, запустити автоповернення [А10], надіслати лист про повернення (AC-48) і підняти тривогу `payments/mismatch` (`page`).
Verify: integration — event with another product and with 500 cents → no pass, one `POST /v1/refunds` with the event's transaction id, one mail, one alarm.

**AC-21 [server]** IF `grantPass` повертає `pass-owned` для оплаченого замовлення (дві вкладки, обидві оплачені), THEN the server shall лишити перший пас, запустити автоповернення другого замовлення й надіслати лист.
Verify: integration — two orders on one email both paid → one active pass, the second order goes to refund, one mail.

**AC-22 [server]** IF акаунт суб'єкта видалено до `checkout.completed`, THEN the server shall не видавати пас і запустити автоповернення (FR-PRIV-05).
Verify: integration — delete account between start and webhook → order marked `erased`, no pass (the `cancelled` → `paid` rule of [А6] does not apply), refund requested [А24].

**AC-23 [server]** IF `POST /v1/refunds` не вдався чи відповів `failed`/`requiresAction`, THEN the server shall позначити замовлення `refundDue`, підняти тривогу `payments/refund-due` (`page`), повторювати задачею кожні 15 хв до 24 год [А10], а після 24 год підняти `payments/refund-overdue` (`page`) і зупинити повтори [А27].
Verify: integration — fake refunds `down` → `refundDue` + alarm; after `up` the job refunds once; `refund.created` then sets `refunded`; test clock +24 h without success → one `refund-overdue` alarm, no more retries.

**AC-24 [server]** IF подію не вдалося записати в скриньку (база недоступна), THEN the server shall відповісти 503, щоб Creem повторив; IF запис є, а обробка впала, THEN задача повторює обробку зі скриньки ≤1 хв без нової доставки, а після 10 невдалих спроб піднімає тривогу `payments/inbox-stuck` (`page`) [А27].
Verify: integration — DB fault on insert → 503 and the fake's retry succeeds later; fault inside processing → 200, the job completes the grant within 60 s; a permanent fault → one `inbox-stuck` alarm after 10 attempts.

**AC-25 [server]** WHEN приходить перевірена подія іншого типу (`subscription.*`, `credits.*` тощо), the server shall відповісти 200 і записати її в скриньку як `ignored` без змін.
Verify: integration — `subscription.active` → 200, no order or pass change.

### Статус, скасування, строк (FR-PAY-07, 08, 18)

**AC-26 [server]** The server shall віддавати `GET /api/orders/:id` лише суб'єкту замовлення (творцю, його акаунту після злиття, пристрою, де почато), а чуже чи невідоме замовлення — однаковим `not_found` без пошти й ознак існування.
Verify: integration — owner device, merged account → 200; other device, other account, random id → byte-identical 404 bodies.

**AC-27 [server]** WHEN стан замовлення змінюється, the server shall публікувати подію `order` в особистий канал суб'єкта-акаунта (ім'я з префікса сервера, [А19]) і давати новий стан опитуванню ≤3 с p95 від вебхука.
Verify: integration — 50 webhooks: p95 from webhook receipt to visible status ≤3 s on poll and on the channel.

**AC-28 [server]** WHEN суб'єкт скасовує `open` чи `pending` замовлення, the server shall перевести його в `cancelled`; IF замовлення вже `paid` чи `refunded`, THEN — `conflict/already-paid`.
Verify: integration — cancel pending → `cancelled`; cancel paid → 409 `already-paid`.

**AC-29 [server]** WHEN `pending` замовлення старше 60 хв і `GET /v1/checkouts` каже не `completed`, the server shall перевести його в `expired` [А9]; IF Creem недоступний, THEN замовлення лишається `pending`.
Verify: integration — test clock +61 min with fake `pending` → `expired`; with fake `completed` and no webhook → stays `pending` and reconciliation alarm (AC-39); with fake `down` → stays `pending`.

**AC-30 [server]** The server shall віддавати `GET /api/me/orders?open=1` — незавершені замовлення суб'єкта після перезавантаження сторінки.
Verify: integration — start, new request with the same device cookie → the order listed; after `paid` → empty.

### Повернення й чарджбеки (FR-PAY-17)

**AC-31 [server]** WHEN перевірений `refund.created` належить оплаченому замовленню, the server shall перевести його в `refunded` і викликати `revokePass('creem:<orderId>')` — також для паса, вже приєднаного до акаунта.
Verify: integration — refund on a guest pass and on an attached pass → `revoked_at` set, `hasPass` false, schedule write → `forbidden` (`rights/schedule.ts`).

**AC-32 [server]** WHEN перевірений `dispute.created` належить замовленню, the server shall відкликати пас, перевести замовлення в `refunded` з причиною `dispute` і підняти тривогу `payments/dispute` (`page`) [А12]; IF замовлення вже `refunded`, THEN стан лишається `refunded`, причина `dispute` ставиться лише коли причини ще немає, а тривога все одно піднімається [А26].
Verify: integration — dispute event → pass revoked, order `refunded`, one alarm; `dispute.created` on an order already `refunded` with reason `merchant` → status and reason unchanged, one alarm; on `refunded` with no reason → reason `dispute`.

**AC-33 [server]** The server shall давати в `/api/me` стан відкликаного покупного паса — `refunded` із датою, щоб сайт показав стан №9, доки суб'єкт не купить новий пас.
Verify: integration — after refund `/api/me` reports the refunded pass; after a new purchase it reports the active pass; the wire change is the one named in AC-61.

### Автопауза й захист від перебору (FR-PAY-13, 20; FR-SITE-07)

**AC-34 [server]** The server shall перевіряти справність Creem кожні 60 с запитом `GET /v1/products/<id товару паса>` і рахувати сигнал збою лише за [А17].
Verify: integration — fake `400` on a start with bad client data ×10 → zero failures counted; fake `500`, timeout, `429`, `403` → counted.

**AC-35 [server]** WHEN за 60 с набралося 3 збої, the server shall поставити паузу `toggle({key:'payments', value:false, reason}, 'auto')` і підняти тривогу `payments/autopause` (`page`).
Verify: integration — 3 failures in 60 s → switch off with `pause:'auto'`, journal row with the CAP-PAY actor, one alarm; snapshot reflects `payments:false`.

**AC-36 [server]** WHILE пауза `auto`, the server shall зняти її після 5 хв поспіль справних перевірок з тривогою `payments/autoresume` (`page`, повідомлення в Telegram; рішення диригента 30.11: один код має один рівень, `info` у Telegram не доходить; раз на цикл автопаузи — лише коли перемикач справді змінився), а якщо за 30 хв не знято — піднімати `payments/autopause-long` (`page`) кожні 30 хв [А27].
Verify: integration — test clock: healthy 5 min → `payments:true`, one `autoresume` info message; unhealthy 30 min → one `autopause-long` `page`, repeated every further 30 min.

**AC-37 [server]** WHILE пауза `manual`, the server shall не знімати її автоматикою.
Verify: integration — owner pause, then 10 min healthy → still `payments:false`.

**AC-38 [server]** WHEN сигнал перебору карток [А18] перевищено (новий суб'єкт — за [А25]), the server shall підняти тривогу `payments/card-testing` (`page`) і на 1 год посилити `checkout-start` для нових суб'єктів і за добовим відбитком IP (типово 5 за 10 хв; до 2026-12-26 - 1).
Verify: integration — 200 starts from new subjects in 10 min → alarm, the next new subject's sixth start in 10 min → 429; after 1 h of test clock the normal limit returns; an existing buyer is not throttled.

### Звірка (FR-PAY-16)

**AC-39 [server]** The server shall щодня (з 31.12 18:00 до 01.01 14:00 UTC — щогодини) звіряти замовлення з `GET /v1/transactions/search` за вікно `created_after/created_before` і піднімати тривогу `payments/reconcile` на: оплачено в Creem без видачі, видано без оплати, повернено чи `chargeback` у Creem при активному пасі; сама звірка пасів не видає й не відкликає.
Verify: integration — fake with one paid transaction without a webhook, one refunded transaction with an active pass → one alarm listing two order ids; pagination over 3 pages covered.

**AC-40 [server]** The server shall мати метрики `payments.checkouts`, `payments.webhooks`, `payments.autopause`, `payments.cardTesting`, `payments.refunds`, `payments.creem` і тривоги `payments/*` з AC-15 (`webhook-signature`, `webhook-signature-burst`), 19, 20, 23 (`refund-due`, `refund-overdue`), 24 (`inbox-stuck`), 32, 35, 36 (`autoresume`, `autopause-long`), 38, 39 рядком `payments` у реєстрі SPEC-13b замість заглушки PayPro (`registries/ops.ts:515-531`).
Verify: unit — registry test: row not `reserved`, no `pendingNote`, every alarm code raised in tests is registered, no `PayPro` in titles.

### Товари (SPEC-08 перенесене, A-23)

**AC-41 [server]** The server shall мати рядок `products` у `registries/imports.ts`: читає файл відповідності `ключ → id товару Creem`, перевіряє кожен товар у Creem [А21], пише каталог ідемпотентно, має сухий прогін і відкидає ключі тостів та товари не в USD, не `onetime` чи не `inclusive`.
Verify: integration — dry run writes nothing; two runs → same catalog; a EUR product and a `toast:5` key → rejected with a reason; registry stays sorted.

**AC-42 [server]** WHERE клас `rehearsal` чи `production`, the server shall підключати справжній адаптер `ProductCatalog` над каталогом із AC-41 замість `emptyProducts`; у класі `test` лишається `createFakeProducts()`.
Verify: integration — container test per class picks the expected adapter; `chooseProduct` lists the imported pass product.

### Платформа: середовище, фейк, дверцята, приватність, міграція, пошта

**AC-43 [server, infra]** The server shall оголошувати `CREEM_MODE` (`test|live`, поза `production` примусово `test`), `CREEM_API_KEY_TEST`, `CREEM_WEBHOOK_SECRET_TEST`, `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET` (секрети), `CREEM_PRODUCT_PASS_ID`, ізольований `CREEM_API_BASE` і `T2F_PASS_SALE_END` (типово `2027-01-01T14:00:00Z`, поруч із `T2F_SEASON_END`); `PAYPRO_MODE` прибрано з `registries/env.ts`, `platform/env.ts`, `server.env.example` і тестів.
Verify: unit — env parity test green; class `rehearsal` with `CREEM_MODE=live` → startup error; `T2F_PASS_SALE_END` is declared, has the default and is read by AC-11; static check finds no `PAYPRO` in `server/src` and `infra/ops`.

**AC-44 [fakes]** The wave shall створити `fakes/creem/` (`server.mjs` на `node:http`, README) за нотаткою Creem: `x-api-key` (401/403), `POST /v1/checkouts`, `GET /v1/checkouts`, `GET /v1/products/{id}`, `GET /v1/transactions`, `/transactions/search` з пагінацією, `POST /v1/refunds`; сторінку оплати з тестовими картками; вебхуки з підписом HMAC за сирим тілом; повтори за розкладом Creem у стиснутому часі, дублікати, зворотний порядок, ручне повторне надсилання з новим id, `dispute.created`, `down`/`slow`/`429`; керування `/_control/*`; справжній зразок вебхука Test Mode (сире тіло й заголовки) — фікстура `fakes/creem/fixtures/real-*.json`, знята через `creem listen --forward-to` із власним тимчасовим секретом цього CLI (секрет робочого вебхука не потрапляє в репозиторій); покупка — на одноразову пошту покупця.
Verify: unit — fake self-test: a webhook signed by the fake verifies with `crypto.createHmac('sha256', secret).update(raw)`; retry schedule, resend-new-id and reorder knobs observable in `/_control/requests`; static check finds no working webhook secret and no real buyer email under `fakes/creem/fixtures/`.

**AC-45 [server]** WHERE клас `test`, the server shall мати дверцята `creem` (налаштування фейку, примусова перевірка справності, запуск звірки й задачі строку) замість заглушки `paypro-webhook`, а поза класом `test` відповідати на них 404.
Verify: integration — doors work in `test`; doors-gating test and `doors-404` e2e cover the rows; door count updated.

**AC-46 [server]** WHEN CAP-PRIV просить «віддати» дані суб'єкта, the orders handler shall віддати його замовлення (`id`, стан, товар, ціна, `createdAt`, `paidAt`, згоди); WHEN «стерти», the handler shall скасувати незавершені замовлення й знеособити решту (пошта, `providerEmail`, пристрій, суб'єкт, id клієнта Creem), лишивши суми, дати, стани й id Creem на 3 роки для обліку; рядок `orders` — у `registries/subjectData.ts` (К5).
Verify: integration — export lists the subject's orders only; after erase no column links an order to the subject, amounts remain; registry test sees the row with the 3-year retention.

**AC-47 [server]** The wave shall додати таблиці `orders` і `payment_events` міграцією сирим SQL (`CHECK` станів, унікальні `(subject, client_id)` і `provider_event_id`, індекс за id сесії Creem) з робочим `down`; це назване відхилення від migration-safety, як у SPEC-15.
Verify: integration — migration applies on a clean and on a SPEC-16 database; `down` drops both tables cleanly.

**AC-48 [server]** WHEN сервер ініціює автоповернення (AC-20…AC-22), the server shall надіслати один лист `passRefundAuto` класу `other` на пошту замовлення з причиною й адресою `support@time2fest.com`, з id листа з id замовлення, тож повтори не дублюють лист; оцінку обсягу (FR-MAIL-06) записати в план.
Примітка (прийнято оркестратором-власником 30.11): після стирання даних суб'єкта (AC-46) пошту замовлення стерто, тож власного листа про автоповернення немає; повернення робиться, квитанцію надсилає Creem.
Verify: integration — two retries of the same auto-refund → one mail in the fake SMTP; template snapshot contains no amount of other orders.

**AC-63 [server]** WHEN замовлення стає `paid` і пас видано, the server shall надіслати один раз лист `passPurchaseConsent` на пошту оплати замовлення мовою сайту із замовлення (`locale`: uk/en/es/fr, запасна `en`), із: товаром, ціною, id замовлення, датою, точними текстами обох галочок, які покупець прийняв, і версією редакції (`textVersion`), що збережені в замовленні, посиланнями на Умови й Повернення та `support@time2fest.com`; id листа детермінований з id замовлення (повтори вебхука не дублюють лист); збій пошти не блокує видачу паса (лист повторює задача, тривога при здачі).
Verify: integration — fake SMTP: один лист на оплачене замовлення за трьох однакових вебхуків; вміст має збережений текст згод і версію для кожної мови; template snapshot (4 мови).

**AC-49 [server]** The server shall не писати в журнали пошту, повне тіло вебхука, підпис, ключі й `customer` Creem; тривоги несуть лише id замовлень і короткі коди.
Verify: integration — log capture over AC-4…AC-39 cases contains no email, no `creem_`/`whsec_` string and no signature value.

### Сайт: покупка, «повернено», сторінка паса, юридичні тексти (ШВ-11, ШВ-16)

**AC-50 [web]** The site shall показувати у формі `PassBuy` дві обов'язкові галочки — «Мені 18 або більше» і згоду на негайну видачу з втратою права на відкликання (текст і версія — з юридичних текстів, AC-54) — з посиланнями на Умови й Політику повернень; кнопка «Оплатити — $7» неактивна, доки обидві не відмічено; старт передає `consent`; рядок «Оплата на сторінці PayPro Global» замінено на Creem у 4 мовах.
Verify: unit — button disabled until both checked; start payload carries `consent`; e2e — keyboard-only purchase on the integrated build; i18n parity; no `PayPro` in `messages/*.json`.

**AC-51 [web]** WHEN старт повертає `price-changed`, the site shall перечитати знімок `site` і показати нову ціну наявним станом форми без автоматичного повтору оплати.
Verify: unit — store test: `price-changed` → snapshot refetch, button shows the new price, no second `start`.

**AC-52 [web]** WHILE покупний пас суб'єкта `refunded`, the site shall показувати стан №9 за `pdz-09-refunded`: плашку паса в кабінеті «неактивний», рядок «Оплату повернено, пас вимкнено», чип під ніком, без кільця PASS в шапці, всі замки — як без паса, кнопка «Отримати — $7» лишається.
Verify: e2e — after a fake refund the cabinet and header match the boards at 1520 and 390 (screenshot compared with `pdz-09-refunded.d1520`/`.p390`).

**AC-53 [web]** The site shall на сторінці паса (повний і передстартовий сайт) ділити переваги на «Доступно одразу» (налаштування сповіщень, свій графік святкування, свій план на карті) і «З 31.12» (тихий режим, переклад повідомлень та інші функції чату), а FAQ про повернення — 30 днів; тексти — з `docs/site/pass.md` після патчу документів.
Verify: e2e — both builds show the two groups with these items; FAQ says 30 days; manual — owner accepts the wording on the result (taste, В3).

**AC-54 [web, docs-patch]** The wave shall внести погоджені власником юридичні тексти в сайт: `lib/legal/docs.ts` (повний сайт) і `content/prelaunch/legal/{terms,refunds,privacy}.{uk,en,es,fr}.md` з новою редакцією `edition.json`; умови 5.4/6.3 і повернення відбивають поділ В3; прапорець `[ПЕРЕВІРИТИ: хто показує згоду]` (terms 5.4a, refunds, `open-questions.md` #16) закрито словами «на нашому сайті перед переходом до оплати»; Умови 5.4a (4 мови) містять речення, що після покупки ми надсилаємо копію згоди на пошту (В16, AC-63); Умови 5.1 називають Creem — Armitage Labs OÜ і посилаються на https://creem.io/buyer-terms; тексти галочок AC-50 дослівно збігаються з умовами; `textVersion` = ідентифікатор редакції.
Verify: unit — test compares checkbox strings with the clause text per locale and the server version list with `edition.json`; manual — owner approval of the texts recorded in `docs/decision.md` (deadline 3.12).

### Передстартовий сайт і робоче середовище (В7)

**AC-55 [web]** The prelaunch build shall купувати пас гостем через адаптер `checkout` на http і показувати стан паса пристрою з `GET /api/me` (замість `useHasPass() === false` у `lib/prelaunch/noApi`), лише наявними компонентами `PassBuy`, `ReturnNotice` і примітивом галочки [А23]; гостьову сесію пристрою (cookie) створює ліниво, у мить наміру купити, бо передстартовий сайт не має входу й досі її не створює; `scripts/prelaunch/check.mjs` дозволяє `/api/checkout` і `/api/orders`, але й далі забороняє `paypro`.
Verify: e2e — prelaunch build against the server with the fake: buy → return → «Оплату підтверджено» → pass shown active after reload; no guest session cookie before the buy intent and one after it; check script green; demo build unchanged (bundle diff of `pnpm build` = none in prelaunch paths).

**AC-56 [infra]** The Worker `t2f-prelaunch` shall проксувати `time2fest.com/api/*` на `ORIGIN_URL` без змін тіла, заголовків підпису й відповіді (спільний модуль з `workers/edge/src/proxy.ts`), а без `ORIGIN_URL` — відповідати `503` з тілом `ApiError` `unavailable` [А22].
Verify: unit — Worker test with a stub origin: a webhook body passes byte-identical with `creem-signature`; streamed response untouched; no `ORIGIN_URL` → 503 JSON.

**AC-62 [infra]** The Worker `t2f-prelaunch` shall автентифікуватися перед сервером тим самим секретом краю, що й `workers/edge` (`T2F_EDGE_SECRET`), і ставити `x-t2f-edge-now`, щоб сервер довіряв IP клієнта (`ipDay` для AC-12 і AC-38); секрет задає як зв'язування Worker-а оркестратор після «так» власника (В9, [А22]).
Verify: unit — Worker test: the proxied request carries the edge-secret header and `x-t2f-edge-now`, a client-supplied copy of either is overwritten; integration — a request without the secret does not get its `ipDay` from the forwarded address; manual — after the owner's «так», a purchase through `time2fest.com` is rate-limited per real client IP.

**AC-57 [infra]** The wave shall замінити в `infra/cloudflare/lib/config.mjs` рядок `/api/webhooks/paypro` і `PAYPRO_IPN_SOURCES` на рядок `/api/webhooks/creem` без списку IP (усі середовища й головний домен), з пропуском перевірки ботів, і описати в `workers/edge/README.md`; застосування на Cloudflare й вимкнення Bot Fight Mode на зоні — оркестратор після «так» власника.
Verify: unit — config test sees the row and no PayPro; manual — after the owner's «так», a signed test event from the Creem dashboard reaches `https://time2fest.com/api/webhooks/creem` with 200 (a Cloudflare zone setting cannot be tested in the repo).

**AC-58 [docs-patch]** WHEN власник сказав «так» на OQ-1, the orchestrator shall викласти робоче середовище сервера з `CREEM_MODE=test`, задати `ORIGIN_URL` Worker-у `t2f-prelaunch`, зареєструвати вебхук Test Mode `https://time2fest.com/api/webhooks/creem` у кабінеті Creem і записати кожну дію в `docs/services/creem.md` і `docs/services/cloudflare.md` того ж дня.
Verify: manual — journal rows dated; `GET https://time2fest.com/api/site/state` → 200 (external actions, not testable in the repo).

### Готовність

**AC-59 [server, web]** The wave shall пройти повний цикл у Test Mode Creem через тестовий піддомен краю (репетиція): старт → сторінка Creem (картка `4111 1111 1111 1111`) → підписаний вебхук через край → пас видано → повернення `POST /v1/refunds` через серверну команду `pnpm --dir server payments refund --order <id>` (відмовляє, якщо `CREEM_MODE` не `test`) → `refund.created` → пас відкликано; сире тіло й заголовки першого справжнього вебхука збережено як фікстуру фейку (AC-44), а AC-15…AC-18 повторено на ній.
Verify: unit — the refund command refuses with `CREEM_MODE=live`; manual — run log with order id, event ids and final states in the wave notes (needs the owner's Test Mode webhook secret and test product; a real provider cannot run in CI).

**AC-60 [docs-patch]** WHEN AC-58 виконано, the orchestrator shall повторити цикл AC-59 на `time2fest.com` (передстартова збірка, Test Mode) на телефоні й десктопі до подання магазину в Creem.
Verify: manual — screenshots of the prelaunch pass page before payment, the Creem page and the paid state on 1440 and 390, plus the refunded state, attached to the wave report.

## Edge cases

- **EC-1** Людина закриває сторінку Creem і повертається з `?order=` без оплати — `pending` до строку, потім `expired`; `ReturnNotice` показує наявний стан «Час на оплату минув». → AC-29
- **EC-2** Вебхук прийшов раніше за повернення людини — повернення одразу бачить `paid` (`open()` відновлює після перезавантаження). → AC-17, AC-30
- **EC-3** Людина скасувала, але встигла оплатити в іншій вкладці — `checkout.completed` переводить `cancelled` у `paid`, пас видано [А6]. → AC-18
- **EC-4** `refund.created` прийшов раніше за `checkout.completed` — `refunded`, паса немає. → AC-18
- **EC-5** Ручне повторне надсилання події з кабінету Creem з новим id — дубль за діловим ключем. → AC-16
- **EC-6** Повтор Creem після нашого 503 — та сама подія, обробка один раз. → AC-16, AC-24
- **EC-7** Гість купив пас, потім увійшов в акаунт без паса — `attachOnSignIn`; повернення відкликає приєднаний пас за `grantRef`. → AC-31
- **EC-8** Гість купив пас на пошту, а акаунт на тій самій пошті вже має пас — старт проходить (пошту з форми на наявність паса не перевіряємо, S17-02), друга оплата — автоповернення. `pass-owned` на старті лише для власного пристрою/акаунта. → AC-9, AC-21
- **EC-9** Старт за хвилину до межі продажу, вебхук після неї — пас видано з `issuedAt` = мить оплати, сезон поточний. → AC-11, AC-17
- **EC-10** Ціну змінено, поки людина на сторінці Creem — замовлення зберігає ціну старту; вебхук із сумою замовлення видає пас. → AC-5, AC-20
- **EC-11** Creem недоступний на старті — `unavailable`, грошей не взято, збій рахується; повтор із тим самим `clientId` після відновлення. → AC-13, AC-35
- **EC-12** Власник поставив паузу вручну під час автопаузи — ручна має перевагу, автоматика не знімає. → AC-37
- **EC-13** API повернень Creem недоступне — `refundDue`, тривога, повтор, власник у кабінеті. → AC-23
- **EC-14** Creem сам повернув гроші (60-денне право) чи покупець відкрив спір — пас відкликано. → AC-31, AC-32
- **EC-15** Передстартовий Worker без `ORIGIN_URL` — форма показує наявний стан «Оплата тимчасово недоступна». → AC-56
- **EC-16** Суб'єкт стирає дані з незавершеним замовленням — скасовано; оплата після стирання → автоповернення. → AC-22, AC-46
- **EC-17** Демо на Vercel — лишається `sim` без мережі. → AC-2, AC-55

## Non-functional requirements

**NFR-1 [server]** The server shall відповідати на вебхук ≤2 с p99 і ніколи не довше 10 с (межа Creem — 15 с).
Verify: integration — 200 webhooks with the fake at 20/s; p99 ≤2 s, max ≤10 s.

**NFR-2 [server]** The system shall показувати `paid` ≤3 с p95 від отримання вебхука (SC-007).
Verify: integration — the AC-27 measurement.

**NFR-3 [server]** The server shall відповідати на старт ≤1,5 с p95 при затримці фейку Creem 500 мс.
Verify: integration — load script 5 starts/s for 60 s.

**NFR-4 [server]** The server shall порівнювати підпис за сталий час і ніколи не довіряти полям тіла до перевірки підпису.
Verify: unit — static test finds `timingSafeEqual` in the verifier and no `JSON.parse` before it in the webhook handler.

**NFR-5 [server]** The server shall ніколи не отримувати й не зберігати дані карток; ціна береться лише з каталогу й замовлення, ніколи з клієнта (`custom_price` не надсилається).
Verify: unit — static check finds no `custom_price` in `server/src`; start schema has no price field.

**NFR-6 [server]** The server shall брати строки, вікна сигналів, межу продажу й час згод лише з годинника сервера.
Verify: unit — static payments test finds no `Date.now()` in new payments code; time cases run on the test clock.

**NFR-7 [server]** The server shall брати ключі й секрет вебхука лише з середовища й не віддавати їх у відповіді, тривоги чи журнали.
Verify: integration — AC-49 log capture; env registry marks them `secret`.

**NFR-8 [web]** The site shall мати галочки з підписами, з'єднаними з полем, фокусом з клавіатури й повідомленням про обов'язковість, без нових порушень axe на формі паса й стані №9.
Verify: e2e — axe on the form and the refunded state, no violations.

**NFR-9 [web]** The site shall мати кожен новий рядок у всіх 4 файлах `messages/*.json`.
Verify: unit — i18n key-parity test green.

## Module interactions

```mermaid
stateDiagram-v2
  [*] --> open: start accepted
  open --> pending: Creem session created
  open --> cancelled: subject cancels
  pending --> cancelled: subject cancels
  pending --> expired: 60 min and Creem not completed
  pending --> paid: signed checkout.completed
  cancelled --> paid: signed checkout.completed
  expired --> paid: signed checkout.completed
  paid --> refundDue: auto refund failed
  refundDue --> refunded: refund.created
  paid --> refunded: refund.created or dispute.created
```

```mermaid
sequenceDiagram
  participant C as Site
  participant W as Worker prelaunch or edge
  participant S as Server
  participant K as Creem
  participant P as Passes SPEC-11
  C->>W: POST api checkout with consent
  W->>S: proxy unchanged
  S->>K: POST v1 checkouts request_id orderId
  K-->>S: checkout_url
  S-->>C: order pending and checkoutUrl
  C->>K: pay on hosted page
  K->>W: POST api webhooks creem signed raw body
  W->>S: proxy raw body unchanged
  S->>S: verify HMAC then inbox then process
  S->>P: grantPass grantRef creem orderId
  S-->>K: 200
  K-->>C: redirect to returnPath with order
  C->>S: poll GET api orders id
```

- **Сайт → сервер:** маршрути нижче; помилки — `ApiError`; на передстартовому сайті — через `time2fest.com/api/*` [А22].
- **Сервер → Creem:** `POST /v1/checkouts`, `GET /v1/checkouts`, `GET /v1/products/{id}`, `GET /v1/transactions/search`, `POST /v1/refunds`; збої — сигнал автопаузи [А17].
- **Creem → сервер:** `checkout.completed`, `refund.created`, `dispute.created` на `POST /api/webhooks/creem`.
- **Сервер → права (SPEC-11):** `grantPass`, `revokePass`, `passOwnedByEmail`, `view`, `hasPass`.
- **Сервер → CAP-SITE (SPEC-08):** знімок `site.products`/`priceVersion`, `toggle(..., 'auto')`.
- **Сервер → пошта (SPEC-10):** `mailOf(deps).send(passRefundAuto(...))`.
- **Сервер → тривоги й метрики (SPEC-13b):** рядок `payments`.
- **CAP-PRIV → сервер:** обробник `orders` (AC-46).
- **Сервер → Centrifugo:** подія `order` в особистому каналі акаунта.

**Контракти (proposed):**
- `POST /api/checkout` — `{product:{kind:'pass'}, email?: string, returnPath: string, clientId: string, priceVersion: number, consent:{age18: true, immediateSupply: true, textVersion: string}}` → `{order: Order, checkoutUrl: string}`; помилки `conflict/pass-owned`, `conflict/price-changed`, `unavailable/payments-off`, `unavailable`, `validation/invalid-input`, `rate_limited` (`retryAfterMs`).
- `Order` — `{id, clientId, product:{kind:'pass'}, status, price: Money, priceVersion, pendingSince?, createdAt, updatedAt, email?}`; `status` — `open|pending|paid|declined|cancelled|expired|refunded`; `isFinalOrder` — `paid|declined|cancelled|expired|refunded`.
- `GET /api/orders/:id` → `Order` | `not_found`; `POST /api/orders/:id/cancel` → `Order` | `conflict/already-paid` | `not_found`; `GET /api/me/orders?open=1` → `Order[]`.
- `POST /api/webhooks/creem` — сире тіло, заголовок `creem-signature` → 200 | 401 | 413 | 503.
- `/api/me` — стан паса доповнено `refunded` із датою (AC-33).
- Особистий канал акаунта: подія `order {order: Order}`.

## Inputs and provenance

| Input | Source | Producer | Freshness | Trusted |
|---|---|---|---|---|
| Тіло старту (`email`, `returnPath`, `clientId`, `priceVersion`, `consent`) | запит | сайт відвідувача (підробний) | на запит | ні |
| Ціна, товар, `priceVersion` | знімок `site`, каталог | CAP-SITE, `import products` | на зміну | так |
| Тіло й заголовок вебхука | `POST /api/webhooks/creem` | Creem або будь-хто | на подію | ні — до перевірки підпису |
| Подія після перевірки підпису | скринька `payment_events` | Creem | на подію | так як факт оплати; поля звіряються із замовленням |
| Параметри редиректу Creem (`checkout_id`, `signature`) | адреса повернення | Creem або будь-хто | на повернення | ні — лише UX |
| Сесії, транзакції, товари Creem | API Creem | Creem | на запит | так |
| Стан паса | права | SPEC-11 | на запит | так |
| Годинник, межа продажу | CAP-CLK | сервер | на запит | так |
| Редакції юридичних текстів | `edition.json` | власник через хвилю | на випуск | так |
| Ключі й секрети | середовище | оркестратор | на старт | так |

## Untrusted inputs

- `returnPath` → лише власний шлях, інакше `/` (AC-8).
- `email` → схема пошти, нижній регістр; ніколи в журналах (AC-49); пошта Creem не заміняє пошту форми (FR-PAY-03).
- `consent` → лише точні `true` і чинна редакція (AC-6).
- Ціна → ніколи з клієнта (NFR-5).
- Вебхук → спершу підпис над сирими байтами, потім розбір (AC-14, AC-15, NFR-4); `request_id`, товар, сума, валюта звіряються із замовленням (AC-17, AC-20); невідоме — тривога, без видачі (AC-19); розмір обмежено (AC-14).
- Параметри редиректу → нічого не видають (FR-PAY-04, [А4]).
- `orderId` у статусі й скасуванні → лише суб'єкту, інакше `not_found` (AC-26).

## Design review

- DR-1 Конвеєр розбирає JSON до обробника (`endpoints/pipeline.ts:219`), підпис Creem — над сирим тілом — accepted [А8] → AC-14.
- DR-2 Контракт `checkout` лише у `web` і з гілкою тосту — accepted [А20] → AC-1, AC-2.
- DR-3 Creem не надсилає подій про відмову й не документує строк сесії — accepted [А2], [А9], [А18] → AC-29, AC-38.
- DR-4 Ручне повторне надсилання має новий id події — accepted [А7] → AC-16.
- DR-5 У `passes` немає id замовлення чи стану повернення — accepted (нова таблиця, `grantRef` з id замовлення) [А2], [А5] → AC-17, AC-31, AC-47.
- DR-6 Немає часової мітки в підписі Creem (захисту від повтору) — accepted: дедуплікація за id і діловим ключем, видача ідемпотентна [А7] → AC-16.
- DR-7 Передстартовий Worker без `/api`, `prelaunch` env краю без `ORIGIN_URL` — accepted [А22] → AC-55…AC-58.
- DR-8 Немає фіксованих IP Creem; Bot Fight Mode не обходиться пропуском — accepted → AC-57.
- DR-9 Галочок 18+ і негайної видачі немає (`PassBuy.tsx:134-160`) — accepted (В4) → AC-50, AC-54.
- DR-10 Видача за звіркою (без вебхука) — declined: FR-PAY-04, лише тривога; власник повторно надсилає подію з кабінету Creem → AC-39.
- DR-11 Новий видимий стан для закриття продажу — declined [А13] → AC-11.
- DR-12 Передстартовий графік, сповіщення й карта — deferred → OQ-4.
- DR-13 Застарілі PayPro, тости й $5 у документах — accepted → Docs patch.

## Traceability

| AC / NFR | From | Packages | Verify |
|---|---|---|---|
| AC-1 | US-6, В1, А20, DR-2, ШВ-11 | contracts, web | unit |
| AC-2 | US-6, ШВ-11, DR-2 | web | unit |
| AC-3 | US-6, FR-PAY-01, FR-PAY-18 | web, server | integration |
| AC-61 | US-3, В8, А20, ШВ-11 | contracts, server, web | unit, integration |
| AC-4 | US-1, FR-PAY-01 | server | integration |
| AC-5 | US-1, FR-PAY-02, EC-10 | server | integration |
| AC-6 | US-2, В4, А14 | server | integration |
| AC-7 | US-1, FR-PAY-03, А3, А4, А15 | server | integration |
| AC-8 | US-1, FR-PAY-21, А4 | server | unit |
| AC-9 | US-1, FR-PAY-11, EC-8 | server | integration |
| AC-10 | US-1, FR-PAY-13, FR-SITE-07 | server | integration |
| AC-11 | US-1, В6, А13, EC-9, DR-11 | server | integration |
| AC-12 | US-4, FR-PAY-15 | server | integration |
| AC-13 | US-4, FR-PAY-13, А3, EC-11 | server | integration |
| AC-14 | US-1, NFR-09, А8, DR-1 | server | integration |
| AC-15 | US-4, FR-PAY-04, NFR-09 | server | integration |
| AC-16 | US-4, FR-PAY-05, А7, DR-4, DR-6, EC-5, EC-6 | server | integration |
| AC-17 | US-1, FR-PAY-04, FR-ID-08, А5, А16 | server | integration |
| AC-18 | US-1, FR-PAY-05, А6, EC-3, EC-4 | server | integration |
| AC-19 | US-4, FR-PAY-05 | server | integration |
| AC-20 | US-3, FR-PAY-06, FR-PAY-19, В5 | server | integration |
| AC-21 | US-3, FR-PAY-11, FR-PAY-19, В5, EC-8 | server | integration |
| AC-22 | US-3, FR-PAY-19, FR-PRIV-05, EC-16 | server | integration |
| AC-23 | US-3, FR-PAY-19, А10, EC-13 | server | integration |
| AC-24 | US-4, FR-PAY-05, А8, EC-6 | server | integration |
| AC-25 | US-4, FR-PAY-05 | server | integration |
| AC-26 | US-1, FR-PAY-07 | server | integration |
| AC-27 | US-1, FR-PAY-07, SC-007, А19 | server | integration |
| AC-28 | US-1, FR-PAY-08 | server | integration |
| AC-29 | US-1, FR-PAY-08, А9, DR-3, EC-1 | server | integration |
| AC-30 | US-1, FR-PAY-18, EC-2 | server | integration |
| AC-31 | US-3, FR-PAY-17, В5, А11, EC-7, EC-14 | server | integration |
| AC-32 | US-3, FR-PAY-17, А12, EC-14 | server | integration |
| AC-33 | US-3, В8, ШВ-11 | server | integration |
| AC-34 | US-4, FR-PAY-13, А17 | server | integration |
| AC-35 | US-4, FR-PAY-13, FR-SITE-07, A-7 | server | integration |
| AC-36 | US-4, FR-PAY-13 | server | integration |
| AC-37 | US-4, FR-PAY-13, FR-SITE-07, EC-12 | server | integration |
| AC-38 | US-4, FR-PAY-20, А18, DR-3 | server | integration |
| AC-39 | US-4, FR-PAY-16, DR-10 | server | integration |
| AC-40 | US-4, SPEC-13b, ops.ts:515 | server | unit |
| AC-41 | US-4, В1, В2, А21, A-23, SPEC-08 | server | integration |
| AC-42 | US-1, А21, SPEC-08 | server | integration |
| AC-43 | US-6, В9, А1 | server, infra | unit |
| AC-44 | US-6, А1 | fakes | unit |
| AC-45 | US-6 | server | integration |
| AC-46 | US-7, FR-PLAT-13, FR-PRIV-05, К5, EC-16 | server | integration |
| AC-47 | US-6, А2, DR-5 | server | integration |
| AC-48 | US-3, FR-PAY-19, FR-MAIL-06, А15, В11 | server | integration |
| AC-63 | US-2, В4, В16, А14, А15, FR-MAIL-06 | server | integration, template snapshot |
| AC-49 | US-7, NFR-09 | server | integration |
| AC-50 | US-2, В4, DR-9 | web | unit, e2e |
| AC-51 | US-1, FR-PAY-02, ШВ-11 | web | unit |
| AC-52 | US-3, В8, ШВ-11 | web | e2e |
| AC-53 | US-2, В3 | web | e2e, manual |
| AC-54 | US-2, В3, В4, В11, ШВ-16 | web, docs-patch | unit, manual |
| AC-55 | US-5, В7, В10, А23, EC-15, EC-17 | web | e2e |
| AC-56 | US-5, В7, А22, DR-7, EC-15 | infra | unit |
| AC-57 | US-5, В9, А22, DR-8 | infra | unit, manual |
| AC-58 | US-5, В7, В9, OQ-1 | docs-patch | manual |
| AC-59 | US-1, US-3, waves.md:359 | server, web | manual |
| AC-60 | US-5, В7 | docs-patch | manual |
| AC-62 | US-5, В9, А22, DR-7 | infra | unit, integration, manual |
| NFR-1 | US-4, А8 | server | integration |
| NFR-2 | US-1, SC-007 | server | integration |
| NFR-3 | US-1 | server | integration |
| NFR-4 | US-4, NFR-09 | server | unit |
| NFR-5 | US-1, SC-007 | server | unit |
| NFR-6 | US-4 | server | unit |
| NFR-7 | US-7, FR-PLAT-09 | server | integration |
| NFR-8 | US-2 | web | e2e |
| NFR-9 | US-2 | web | unit |

## Docs patch

Робить оркестратор (не AC коду):
- `specs/002-backend/spec.md` — FR-PAY-01…08, 13, 16, 17, 19 (PayPro → Creem; 14 → 30 днів; рядки тостів позначити скасованими за В1), CAP-PAY (`:364-369`), сценарії історії 5 (`:116-127`), крайовий випадок `:240`, NFR-09 (сире тіло, `creem-signature`), §10.1 (відповіді з нотатки Creem), A-23 закрито, FR-PRIV-05 («MoR — Creem»).
- `specs/002-backend/waves.md` — картка SPEC-17 (`:354-364`) за цією специфікацією, ШВ-11/ШВ-16, ризики R7, R17, К4, В5, календар.
- `docs/backend/frontend-seam.md` §3.5, §3.11 і чек-лист — Creem, без тостів, `consent`, `refunded`, вебхук `/api/webhooks/creem`, базова адреса `time2fest.com/api` для передстартового сайту.
- `docs/site/pass.md` — $7, Creem, поділ «одразу / з 31.12», галочки, стан №9 «на сайті», FAQ 30 днів; `docs/site/prelaunch-*.md` — покупка на передстартовому сайті.
- `docs/legal/drafts/` — terms 5.4/6.3, refunds (поділ В3, хто показує згоду), `claims.md` (3 згадки PayPro), `open-questions.md` #16 закрито.
- `docs/services/creem.md` — назви змінних (`CREEM_*`), адреса вебхука, тестові товари, кожна дія того ж дня; `docs/services/paypro.md` — позначити застарілим.
- `docs/decision.md` — відповіді власника на OQ-1…OQ-4 і погодження юридичних текстів (AC-54).
- Панель: задача власника «секрет вебхука Test Mode і тестовий товар паса $7 (+ запасний)» до пт 4.12; «так» на OQ-1 до викладання.

## Open questions

Відповіді власника 2026-11-30 на OQ-1…OQ-4 збіглися з типовими й записані як В12…В15. Відкритих питань немає.
