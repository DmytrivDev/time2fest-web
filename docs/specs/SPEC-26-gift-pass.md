# Spec: Пас у подарунок — вибір «Собі / У подарунок» у картці паса, оплата Creem тим самим товаром з позначкою подарунка, одноразове посилання для друга з активацією після входу, PDF-сертифікат, лист покупцю, «Як купити пас у подарунок»
Spec ID: SPEC-26
Status: approved (рішення сесії `gift-pass` за дорученням власника, 2026-12-18; вигляд затверджує власник 19.12)
Supersedes: none (доповнює SPEC-17 і SPEC-19)

## Джерела

- Рішення власника: `docs/decision.md`, запис «2026-12-18 - Пас у подарунок» (корінь Time2Fest).
- Чинна оплата: `docs/specs/SPEC-17-creem-pass.md` (замовлення, вебхук, повернення, фейк Creem, дверцята), `docs/specs/SPEC-19-rating-notif.md` AC-21…AC-27 (купівля лише після входу в картці), `docs/specs/SPEC-11-rights-profile.md` (паси, `grantPass`/`revokePass`), `docs/specs/SPEC-20-privacy.md` (дані суб'єкта).
- Сайт: `docs/site/pass.md`, `docs/site/windows.md` (менеджер вікон: панель на місці картки на десктопі, шторка на телефоні), `docs/site/design-system.md`.
- Код: `server/src/payments/*`, `server/src/endpoints/checkout.ts`, `components/pass/PassBuy.tsx`, `stores/pass.ts`, `components/prelaunch/PassPage.tsx`, `server/src/mail/templates/*` (рамка C «Аркуш»).

## Рішення власника (18.12)

- **В1.** У картці паса - два варіанти: «Собі» і «У подарунок». → AC-20
- **В2.** «У подарунок» відкриває поля: ім'я отримувача (необов'язкове), підпис дарувальника (показується на сертифікаті), пошта покупця. Реєстрації немає, але пошту підтверджують Google або email + код; хто вже увійшов - пошта з акаунта без коду. → AC-1, AC-21
- **В3.** Оплата Creem $7, повернення на сторінку паса. → AC-2, AC-3
- **В4.** Після оплати на сторінці паса: десктоп - відкрита бічна панель; телефон - панель не відкривається, над пасом сповіщення, що не зникає, стан у `localStorage`. У панелі/сповіщенні - «Скопіювати посилання для друга» і «Завантажити сертифікат (PDF)». → AC-23, AC-24
- **В5.** Копія листом покупцю: посилання + сертифікат (у вкладенні або за посиланням), рамка C. Другові не пишемо. → AC-12
- **В6.** Посилання веде на сторінку, схожу на вхід (Google або email + код); після входу пас активний. Посилання спрацьовує лише раз; повторне відкриття - «Подарунок уже активовано». Якщо в людини вже є пас - посилання не згорає: «У тебе вже є пас - перешли подарунок комусь іншому». Захист від перебору - довгий випадковий токен і ліміти частоти. → AC-6…AC-10, AC-26
- **В7.** PDF-сертифікат у стилі сайту: звертання на ім'я (або без нього), «Цей пас - тобі в подарунок», зображення паса, що дає пас (з чинних текстів), побажання, підпис дарувальника, клікабельне посилання (анотація Link) і QR-код, справжній текст. Мова - мова покупця на сайті (uk, en, es, fr). → AC-25
- **В8.** Окреме вікно (десктоп) / шторка (телефон) «Як купити пас у подарунок» - кроки; відкривається з посилання біля вибору «У подарунок». → AC-22
- **В9.** Повернення - лише до активації: повернення в Creem вимикає посилання; після активації - як звичайний пас за чинними правилами (повернення вимикає пас). → AC-11
- **В10.** У Creem той самий товар паса ($7) з позначкою «подарунок» у метаданих; у кабінеті Creem нічого не змінювати. → AC-2
- **В11.** Живих покупок немає; міграція на робочий сервер і публікація на time2fest.com - лише після «так» власника. → Non-goals

## Рішення сесії

Кожне - рішення сесії `[Г]` (власник спить, дав право вирішувати); перевіряється в AC.

- **[Г1] Підтвердження пошти = наявний вхід у картці.** Сервер приймає оплату лише від акаунта з підтвердженою поштою (SPEC-19 AC-22), тож «підтвердити пошту» - це ті самі кроки Google / код у картці. Технічно створюється сесія акаунта (так само, як для «Собі»); у тексті картки для подарунка - «Підтверди пошту», а не «Увійди». Окремого механізму «пошта без акаунта» не робимо: він дублював би вхід і SPEC-19. → AC-1, AC-21
- **[Г2] Замовлення подарунка - те саме замовлення `orders`** (товар `pass`, ціна, згоди, Creem), плюс рядок нової таблиці `gifts` з `order_id`. У Creem - `metadata = {orderId, gift: '1'}`. Пас покупцю не видається; перевірки `pass-owned` покупця на старті й при оплаті немає (людина з пасом може дарувати; подарунків - скільки завгодно в межах лімітів старту). → AC-1, AC-2, AC-4
- **[Г3] Поля:** `recipientName` - необов'язкове, 0-40 символів; `signature` - необов'язковий, 0-40 символів (власник 19.12; було «обов'язковий»). Сервер прибирає керівні символи, стискає пробіли, обрізає; порожнє після цього - `null` (без імені - звертання без імені, без підпису - блоку «Від» немає ніде). Модерації тексту немає: текст бачить лише покупець (сертифікат) і отримувач посилання. → AC-1
- **[Г4] Токен посилання** - 32 випадкові байти (`crypto.randomBytes`), base64url (43 символи), створюється разом із замовленням і діє лише після оплати. Зберігається в `gifts.token` (унікальний індекс), бо покупець має бачити посилання знову (сторінка, лист); перебір 256 біт неможливий. → AC-5, AC-9
- **[Г5] Адреса посилання** - `<origin сторінки старту><префікс мови>/gift/#<токен>` (токен у фрагменті: не йде в журнали CDN, аналітику й заголовок Referer; сторінка одразу прибирає його з адресного рядка й тримає в `sessionStorage` до кінця входу, зокрема через Google). Префікс мови - як у адресах сайту (en без префікса, інші `/uk`, `/es`, `/fr`). → AC-5, AC-26
- **[Г6] Стани подарунка:** `pending` (не оплачено) → `ready` (оплачено, посилання діє) → `activated` (пас видано отримувачу) | `revoked` (повернення чи чарджбек до активації). Після активації повернення відкликає пас отримувача наявним механізмом SPEC-17 (`grantRef = creem:<orderId>`), подарунок лишається `activated` з ознакою `refunded`. Неоплачене замовлення, що спливло чи скасоване, - подарунок `pending` назавжди (посилання не діє). → AC-3, AC-11
- **[Г7] Активація** - лише акаунт із підтвердженою поштою (Google або код). Одна умовна зміна рядка (`activated_at IS NULL AND revoked_at IS NULL`) - переможець гонки один; той самий акаунт повторно - ідемпотентно (повторна видача паса ідемпотентна за `grantRef`). Пас - `grantPass({holder:{account}, source:'gift', grantRef:'creem:<orderId>', issuedAt: paidAt})`. Пас уже є (акаунт, пристрій чи підтверджена пошта акаунта) - відповідь `conflict/pass-owned`, подарунок не витрачено. Видача відмовила `pass-owned` після захоплення (гонка з іншою покупкою) - захоплення знімається, посилання живе. Покупець може активувати свій подарунок сам (це звичайна покупка паса). → AC-6…AC-8
- **[Г8] Строк активації** - до кінця сезону `T2F_SEASON_END`; пізніше - стан `expired` («Подарунок більше не діє»), пас не видається. Продаж подарунків закривається разом із пасом (`T2F_PASS_SALE_END`). → AC-10
- **[Г9] Ліміти:** `gift-lookup` (перегляд стану за токеном) - 20/хв і 200/добу на клієнта (`ipDay`); `gift-claim` - 10/хв на суб'єкта і 30/добу на клієнта; `gift-list` - як `orders-read`. Невідомий, неоплачений і чужий токен дають однакову відповідь `not_found`. → AC-9
- **[Г10] Лист покупцю - один** `passGift` замість `passPurchaseConsent` для подарунка: посилання для друга (кнопка й текстом), посилання на сертифікат (сторінка паса `?gift=<id>`, де PDF будується в браузері), і той самий блок згод (тексти галочок, версія редакції), що й у листі згоди. Повтори, черга й тривога - наявний механізм листа згоди (`consent_mail_at`, `consent-mail-retry`). PDF у вкладенні не робимо: генератор живе в браузері (працює й у демо без сервера), а лист з посиланням власник дозволив. → AC-12
- **[Г11] PDF будує браузер** (`pdf-lib` + `@pdf-lib/fontkit` + генератор QR `qrcode-generator`): шрифт сайту Manrope (статичні 500 і 800, кирилиця + латиниця, OFL, `public/brand/fonts/`), А4 альбомний, темне тло сайту, квиток паса як на сторінці, анотація Link на посилання, QR. Мова - мова сайту в мить завантаження (покупець на сайті своєю мовою). → AC-25
- **[Г12] Після оплати:** повернення з Creem `?order=<id>`; коли замовлення `paid` і це подарунок - десктоп (≥ 1024, картка оформлення стоїть правою колонкою) показує «Подарунок готовий» у самій картці (вона й є бічна панель; окреме вікно не потрібне - так само на `/pass/` повного сайту, де менеджера вікон немає; реалізація 2026-12-18 замість вікна `O-GIFT-READY`); телефон - картка повертається до оформлення, а над пасом стоїть плашка `GiftNotices` для кожного готового неактивованого подарунка покупця, доки її не сховали («Сховати», id - `localStorage` `t2f:gift-notice:v1`). Сертифікат з листа `/pass/?gift=<id>` відкриває цей подарунок. → AC-23, AC-24
- **[Г13] «Як купити пас у подарунок»** - вікно `O-GIFT-HOWTO` (`kind:'form'`, `chrome:'board'`): десктоп - панель на місці картки, телефон - шторка. 4 кроки: пошта; ім'я друга (необов'язково) і підпис; оплата $7 → посилання й сертифікат; друг відкриває посилання, входить - пас активний (посилання спрацьовує раз). → AC-22
- **[Г14] Звертання на «ти»**, як на всьому сайті й у листах («Цей пас - тобі в подарунок»). → AC-25, NFR-3
- **[Г15] Сторінка активації** `/gift/` (повний сайт, демо й мовне дерево передстартового сайту, `noindex`, поза `sitemap`) - картка як вхід: заголовок, підпис дарувальника й ім'я, квиток паса, Google / пошта + код, далі «Активувати пас». Стани: перевіряємо, готовий, активовано (успіх), уже активовано, у тебе вже є пас, не діє (повернено / невідомий / строк минув). → AC-26
- **[Г16] Дані суб'єкта (SPEC-20):** рядок `gifts` у реєстрі. Експорт покупця - куплені подарунки (ім'я, підпис, стан, дати, без токена); експорт отримувача - активовані ним (підпис, ім'я, дата). Стирання покупця - `buyer_account_id`, ім'я й підпис → `null`, токен лишається (оплачений подарунок ще можна активувати; замовлення знеособлює рядок `orders`); стирання отримувача - `activated_by` → `null`. Строк - як у замовлень (3 роки, бо прив'язано до обліку). → AC-14
- **[Г17] Демо (Vercel, `sim`)** - увесь шлях в імітації: старт подарунка, оплата імітацією, готовий подарунок, перегляд і активація за токеном у сховищі імітації браузера. → AC-27

## Problem and user

Маркетинг планує рекламу «пас у подарунок», а сайт уміє продати пас лише собі: немає вибору, полів для друга, посилання й сертифіката. Покупець хоче подарувати свято другові, який сам купувати не буде; друг має отримати пас одним посиланням без оплати.

## Goals / Non-goals

**Goals:** вибір «Собі / У подарунок» і поля в картці паса; старт оплати подарунка тим самим товаром Creem; вебхук робить подарунок готовим без паса покупцю; одноразове посилання з активацією після входу; «пас уже є» не палить посилання; повернення до активації вимикає посилання; ліміти; лист покупцю; PDF-сертифікат 4 мовами; вікно «Як купити»; після оплати - панель (десктоп) і смуга (телефон); сторінка активації; дані суб'єкта; імітація для демо; тести.

**Non-goals:**
- Лист другові, вибір дати надсилання, кілька пасів одним замовленням, промокоди.
- Зміни в кабінеті Creem, нові товари.
- Міграція робочої бази й публікація на time2fest.com - після «так» власника через оркестратора (В11).
- PDF у вкладенні листа (див. [Г10]).
- Переклад листа іншими мовами, ніж 4 мови сайту.

## User stories

- **US-1** Як покупець, я обираю «У подарунок», підтверджую пошту, вписую ім'я друга й підпис, плачу $7 і одразу отримую посилання й сертифікат. → AC-1…AC-5, AC-20…AC-25
- **US-2** Як друг, я відкриваю посилання, входжу Google чи кодом - і пас мій. → AC-6, AC-26
- **US-3** Як друг, у якого вже є пас, я бачу пораду переслати подарунок, а посилання не згорає. → AC-7
- **US-4** Як власник, я певен, що одним посиланням не активують два паси, а повернений подарунок не працює. → AC-6, AC-8, AC-11
- **US-5** Як суб'єкт даних, я отримую й стираю дані своїх подарунків. → AC-14

## Acceptance criteria (EARS)

**Пакети:** `contracts`, `server`, `web`, `docs-patch`.

### Старт і оплата

**AC-1 [contracts, server]** The checkout start body shall мати необов'язкове `gift: {recipientName?: string, signature?: string}` [Г3]; WHEN старт має `gift`, the server shall після тих самих перевірок SPEC-17/19 (вхід із підтвердженою поштою, згоди, ідемпотентність, продаж, ціна, перебір карток) створити замовлення й рядок `gifts` (`pending`, токен [Г4], мова, origin) в одній транзакції, без перевірки `pass-owned` покупця [Г2]; IF текст довший за сирову межу схеми, THEN `validation/invalid-input` без замовлення; порожні ім'я й підпис після очищення - `null` (власник 19.12).
Verify: integration — a signed-in buyer who already has a pass starts a gift → 200 with `order.gift.id`; a guest → `unauthorized/sign-in-required`; empty signature → 200, `signature` is null; unit — sanitiser table.

**AC-2 [server]** WHEN сесія Creem створюється для замовлення-подарунка, the server shall передати `metadata = {orderId, gift:'1'}` і той самий товар паса й ціну [Г2, В10].
Verify: integration — the fake request log holds the pass product id and `metadata.gift === '1'`.

**AC-3 [server]** WHEN перевірений `checkout.completed` збігається із замовленням-подарунком, the server shall перевести замовлення в `paid`, подарунок - у `ready` і НЕ видавати пас покупцю; невідповідність суми чи товару - автоповернення SPEC-17, подарунок лишається `pending`.
Verify: integration — paid gift → gift `ready`, no `passes` row for `creem:<orderId>`, buyer `hasPass` unchanged; mismatch → refund requested, gift `pending`.

**AC-4 [server]** WHEN покупець уже має пас, the gift start and the gift payment shall пройти без `pass-owned` і без автоповернення [Г2].
Verify: integration — buyer with a pass pays a gift → order `paid`, internal empty, gift `ready`.

**AC-5 [contracts, server]** The server shall віддавати покупцю `GET /api/me/gifts` - його подарунки `{id, orderId, status, recipientName?, signature, locale, createdAt, paidAt?, activatedAt?, refunded, link?}`, де `link` [Г5] є лише для `ready`; іншим суб'єктам - порожній список.
Verify: integration — buyer sees the link once paid; another account sees `[]`; guest → `[]`.

### Активація

**AC-6 [server]** WHEN акаунт із підтвердженою поштою надсилає `POST /api/gifts/claim {token}` для `ready` подарунка й не має паса, the server shall однією умовною зміною позначити подарунок `activated` (хто, коли) і видати пас `source:'gift'`, `grantRef:'creem:<orderId>'`, `issuedAt = paidAt` [Г7]; повтор тим самим акаунтом - той самий успіх без другого паса; іншим акаунтом - `conflict/gift-used`.
Verify: integration — claim → `hasPass` true, gift `activated`; second claim same account → 200, one pass; other account → 409 `gift-used`; race of 2 accounts × 5 parallel claims → exactly one pass, one `activated_by`.

**AC-7 [server]** IF акаунт уже має активний пас (акаунт, пристрій, своя підтверджена пошта), THEN the server shall відповісти `conflict/pass-owned` і лишити подарунок `ready` [В6].
Verify: integration — account with a pass → 409 `pass-owned`, gift still `ready`, another account claims it next → 200.

**AC-8 [server]** IF видача паса відмовила `pass-owned` після захоплення подарунка (гонка), THEN the server shall зняти захоплення й відповісти `conflict/pass-owned`.
Verify: unit — claim service with a grant port returning `pass-owned` → gift row released; integration covered by AC-7.

**AC-9 [server]** The server shall відповідати на `POST /api/gifts/lookup {token}` станом `{status: 'ready'|'activated'|'revoked'|'expired', recipientName?, signature}` лише для оплаченого подарунка; невідомий, неоплачений чи кривий токен - однаковий `not_found`; ліміти `gift-lookup` і `gift-claim` [Г9] - `rate_limited`.
Verify: integration — unknown and pending tokens → byte-identical 404; 21st lookup a minute from one client → 429; 11th claim a minute → 429; registry test sees the rows.

**AC-10 [server]** WHILE годинник сервера пройшов `T2F_SEASON_END`, the server shall давати подарунку `expired` і відмовляти в активації `conflict/gift-expired` [Г8].
Verify: integration — test clock after the season end → lookup `expired`, claim 409 `gift-expired`, no pass.

**AC-11 [server]** WHEN `refund.created` чи `dispute.created` приходить для замовлення-подарунка, the server shall позначити подарунок `revoked`, якщо його ще не активовано (посилання не діє: lookup `revoked`, claim `conflict/gift-revoked`); IF активовано, THEN наявний механізм відкликає пас отримувача, а подарунок лишається `activated` з `refunded: true` [В9, Г6].
Verify: integration — refund before claim → lookup `revoked`, claim 409, no pass; refund after claim → recipient `hasPass` false, gift `activated` + `refunded`.

### Лист, дані, платформа

**AC-12 [server]** WHEN замовлення-подарунок стає `paid`, the server shall надіслати один лист `passGift` мовою замовлення на пошту покупця з посиланням для друга, посиланням на сертифікат, ім'ям і підписом, текстами згод і версією редакції; повтори вебхука не дублюють лист; збій пошти не блокує подарунок (черга `consent-mail-retry`) [Г10].
Verify: integration — three identical webhooks → one mail with the link and the consent texts; template snapshot in 4 languages has no other order's data.

**AC-13 [server]** The server shall додати таблицю `gifts` міграцією сирим SQL (унікальні `order_id` і `token`, `CHECK` довжин, індекси за покупцем і отримувачем) з робочим `down` і назвою, що йде після міграцій `master` і `route-share`.
Verify: integration — schema test sees the table and indexes; `down` drops it.

**AC-14 [server]** WHEN CAP-PRIV просить «віддати» дані суб'єкта, the `gifts` handler shall віддати куплені й активовані ним подарунки без токена; WHEN «стерти», the handler shall стерти ім'я, підпис і зв'язок із покупцем, а для отримувача - зв'язок `activated_by` [Г16]; рядок `gifts` - у `registries/subjectData.ts`.
Verify: integration — export of buyer and of recipient; after erase of each no column links the gift to them; the token still claims for the buyer erase case.

**AC-15 [server]** The server shall не писати в журнали токен, ім'я, підпис і пошту; тривоги й журнали несуть лише id подарунка й замовлення.
Verify: integration — log capture over AC-1…AC-11 has no token, name or signature value.

### Сайт

**AC-20 [web]** The pass checkout card shall показувати перемикач «Собі / У подарунок» (наявний `SegmentedControl`) над формою на сторінці паса (повний і передстартовий сайт) і у вікні паса; людина з пасом бачить у своїй картці «Купити пас у подарунок», що відкриває той самий шлях подарунка.
Verify: unit — the switch renders both options, the gift mode shows the gift fields; a person with a pass sees the gift action.

**AC-21 [web]** WHILE обрано «У подарунок», the card shall показувати поля «Ім'я друга (необов'язково)» і «Твій підпис» з лічильником межі, кроки підтвердження пошти для того, хто не увійшов (ті самі Google / код, заголовок «Підтверди пошту»), а для того, хто увійшов - «Квитанція й посилання прийдуть на <пошта>»; дві галочки згоди й «Оплатити подарунок - $7»; старт передає `gift`.
Verify: unit — start payload carries `gift` with trimmed values, empty fields left out; button disabled without the consents.

**AC-22 [web]** The link «Як купити пас у подарунок» біля перемикача shall відкривати вікно `O-GIFT-HOWTO` з 4 кроками (десктоп - панель на місці картки, телефон - шторка) [Г13].
Verify: e2e/manual — screenshots at 1440 and 375.

**AC-23 [web]** WHEN оплату подарунка підтверджено (подія замовлення чи повернення з Creem), the site shall на десктопі показати в картці оформлення «Подарунок готовий!» (для кого / від кого, поле з посиланням, «Скопіювати посилання для друга», «Завантажити сертифікат (PDF)», «Подарувати ще один пас»), а на телефоні - плашку над пасом з тими самими двома діями [Г12].
Verify: unit — paid gift order → desktop opens the window id, phone renders the notice; manual — screenshots.

**AC-24 [web]** The `GiftNotice` shall лишатися після перезавантаження, доки подарунок готовий і людина його не закрила ×; закриття пам'ятає `localStorage` [Г12].
Verify: unit — notice shown, dismissed id stored, not shown after re-mount.

**AC-25 [web]** The certificate shall бути PDF A4 з текстом, який можна виділити: звертання на ім'я (або без імені), «Цей пас - тобі в подарунок», квиток паса, 3 рядки «що дає пас» з чинних текстів сторінки паса, побажання, підпис, посилання з анотацією Link і QR-код того ж посилання; 4 мови [Г11, Г14].
Verify: unit — generated PDF parses, has a `/Link` annotation with the gift URL, extracted text contains the name, signature and the localized headline (uk and en); manual — PDFs in 2 languages attached to the report.

**AC-26 [web]** The page `/gift/` shall читати токен із фрагмента, прибирати його з адреси, показувати стан подарунка й, для `ready`, вхід (Google / пошта + код, як у картці паса) і «Активувати пас»; результати: «Пас активний» (успіх), «Подарунок уже активовано», «У тебе вже є пас - перешли подарунок комусь іншому», «Подарунок більше не діє» [Г15].
Verify: unit — each state renders its title; the token leaves `location.hash`; manual — screenshots at 1440 and 375.

**AC-27 [web]** The `sim` adapter shall проходити весь шлях подарунка (старт, оплата імітацією, `gifts()`, `giftLookup`, `giftClaim` з «уже активовано» й «пас уже є») [Г17]; адаптер `http` - ті самі запити з охоронцями контракту.
Verify: unit — sim and http adapter tests over the gift calls.

## Edge cases

- **EC-1** Покупець закрив сторінку Creem - подарунок `pending`, посилання немає; замовлення спливає за SPEC-17. → AC-3
- **EC-2** Друг відкрив посилання до оплати (переслали з картки, якої не мало бути) - `not_found` «Подарунок не знайдено». → AC-9
- **EC-3** Друг відкрив посилання, увійшов через Google - токен береться з `sessionStorage` після повернення. → AC-26
- **EC-4** Два друзі одночасно - один отримує пас, другий «Подарунок уже активовано». → AC-6
- **EC-5** Отримувач має пас на пристрої (гість, SPEC-17) і входить - пас пристрою приєднується при вході, далі `pass-owned`. → AC-7
- **EC-6** Повернення після активації - пас друга вимикається (стан №9 у нього). → AC-11
- **EC-7** Покупець стер акаунт після оплати - подарунок активується, зв'язок із покупцем стерто. → AC-14
- **EC-8** Сезон скінчився - «Подарунок більше не діє». → AC-10
- **EC-9** Ціна змінилась під час оформлення - наявний `price-changed`. → AC-1

## Non-functional requirements

**NFR-1 [server]** The server shall порівнювати токен лише через пошук за унікальним індексом після перевірки формату (`^[A-Za-z0-9_-]{43}$`); кривий токен не йде в базу.
Verify: unit — format check table.

**NFR-2 [web]** The new UI shall мати підписи полів, фокус з клавіатури, `aria-live` для «Скопійовано», без нових порушень axe.
Verify: manual axe on the gift card, how-to and the gift page.

**NFR-3 [web]** The site shall мати кожен новий рядок у всіх 4 файлах `messages/*.json`; лише короткі тире «-»; українську перевірено скілом `humanize-text-check`.
Verify: unit — i18n key-parity test green.

## Module interactions

```mermaid
stateDiagram-v2
  [*] --> pending: gift start (order open)
  pending --> ready: checkout.completed matches
  ready --> activated: claim by an account without a pass
  ready --> revoked: refund or dispute
  activated --> activated: refund (recipient pass revoked, refunded=true)
```

- Сайт → сервер: `POST /api/checkout` (+`gift`), `GET /api/me/gifts`, `POST /api/gifts/lookup`, `POST /api/gifts/claim`.
- Оплати → подарунки: `checkout.completed` → `markReady`; `refund/dispute` → `revoke`.
- Подарунки → права (SPEC-11): `view`, `passOwnedByEmail`, `grantPass` (`source:'gift'`).
- Пошта: `passGift` через механізм листа згоди.

**Контракти (proposed, додавальні):**
- `CheckoutStartRequest.gift?: {recipientName?: string; signature?: string}`; `Order.gift?: {id: string}`.
- `Gift` = `{id, orderId, status: 'pending'|'ready'|'activated'|'revoked', recipientName?, signature?, locale, createdAt, paidAt?, activatedAt?, refunded, link?}`.
- `GiftPublic` = `{status: 'ready'|'activated'|'revoked'|'expired', recipientName?, signature?, locale}`.
- `GiftClaimResult` = `{status: 'activated'}`; помилки `conflict/pass-owned|gift-used|gift-revoked|gift-expired`, `unauthorized/sign-in-required`, `not_found`, `rate_limited`.

## Untrusted inputs

- `gift.recipientName`, `gift.signature` → очищення й межі [Г3]; на сайті - як текст (React), у PDF - як текст, у листі - `esc`.
- `token` → формат (NFR-1), ліміти [Г9], однаковий `not_found`.

## Traceability

| AC / NFR | From | Packages | Verify |
|---|---|---|---|
| AC-1 | В1, В2, Г1, Г2, Г3 | contracts, server | integration, unit |
| AC-2 | В10, Г2 | server | integration |
| AC-3 | В3, Г6 | server | integration |
| AC-4 | Г2 | server | integration |
| AC-5 | В4, Г5 | contracts, server | integration |
| AC-6 | В6, Г7 | server | integration |
| AC-7 | В6 | server | integration |
| AC-8 | Г7 | server | unit |
| AC-9 | В6, Г9 | server | integration |
| AC-10 | Г8 | server | integration |
| AC-11 | В9, Г6 | server | integration |
| AC-12 | В5, Г10 | server | integration |
| AC-13 | Г2 | server | integration |
| AC-14 | Г16 | server | integration |
| AC-15 | - | server | integration |
| AC-20 | В1 | web | unit |
| AC-21 | В2, Г1 | web | unit |
| AC-22 | В8, Г13 | web | manual |
| AC-23 | В4, Г12 | web | unit, manual |
| AC-24 | В4, Г12 | web | unit |
| AC-25 | В7, Г11, Г14 | web | unit, manual |
| AC-26 | В6, Г5, Г15 | web | unit, manual |
| AC-27 | Г17 | web | unit |
| NFR-1 | В6 | server | unit |
| NFR-2 | - | web | manual |
| NFR-3 | - | web | unit |

## Docs patch

- `docs/site/pass.md` - розділ «Пас у подарунок» (вибір, поля, вікна, після оплати, сторінка `/gift/`, сертифікат).
- `docs/decision.md` - статус запису 2026-12-18 після злиття.
- `docs/services/creem.md` - позначка `metadata.gift` (без змін у кабінеті).

## Open questions

Немає: питання власника закрито відповідями 18.12, решту вирішено як [Г1]-[Г17]; власник затверджує вигляд 19.12.


## Примітки реалізації (2026-12-18)

- Контрактна поверхня: необов’язкове поле `gift` у суворих `orderSchema` / `checkoutStartRequest` скрипт `contract-surface` рахує ламною зміною (змінився текст схеми); базу оновлено свідомо (`--update --breaking`): `gift` є лише в замовленнях-подарунках, які старий клієнт створити не може.
- Вікно «Як купити» на `/pass/` повного сайту (без OverlayManager) відкривається шторкою `Sheet`.

## На затвердження власника 19.12: підтвердження пошти замість «купівлі без авторизації»

Власник сказав: «це не авторизація, просто купівля без авторизації». Технічно покупець подарунка проходить наявний вхід (Google або код з листа), і на його пошту створюється акаунт: без нього немає чека, повернення до посилання й PDF з листа, ліміту «один пас на акаунт» і повернення грошей до активації. Це відхилення від слів власника, тож воно чекає його «так».

Як це виглядає для людини (уточнення оркестратора 19.12):
- у картці в режимі «У подарунок» немає слів «Увійти / Зареєструватися»: заголовок «Підтверди пошту, щоб подарувати пас», рядок «Без реєстрації: Google або код з листа. Пошту збережемо лише для чека й посилання на подарунок.», внизу «Підтверджуючи пошту, ти погоджуєшся з Умовами і Політикою конфіденційності» (замість рядка про вік акаунта; вік 18+ — галочка перед оплатою);
- після підтвердження — рядок «Чек і посилання надішлемо на <пошта>» замість «Пас буде на акаунті»;
- після купівлі покупцю нічого не вмикається (пасу в нього немає) і онбординг профілю не показується;
- посилання з листа `/pass/?gift=<id>` без входу показує «Підтверди пошту, щоб відкрити подарунок» (та сама пошта, якою платив); після коду — «Подарунок готовий» з посиланням і PDF. Вхід Google повертає на ту саму адресу з `?gift=`.
- PDF збирає браузер лише після кнопки «Завантажити сертифікат» (динамічний `import`: pdf-lib, fontkit і шрифти не входять у загальний пакет сторінок).

## Правки власника 19.12 (після перегляду сертифіката)

- **Тло сертифіката:** приглушений розмитий салют із затверджених сцен ШІ по краях, центр темний - техніка картки маршруту v4 (`route-share`). Скрипт `scripts/gift/cert-bg.py` → `public/gift/cert-bg.jpg` (900×1273, ~43 КБ, JPEG, бо pdf-lib не вбудовує WebP); у PDF - растр під векторним шаром у межах картки. PDF ~85 КБ. Не завантажилось тло - сертифікат суцільний.
- **Тексти:** звертання й заголовок неформально, по-людськи, для кожної мови окремо (не переклад): uk «Таня, лови подарунок!» / «Новорічний пас - твій», en «Hey Tanya!» / «This one's for you», es «¡Hola, Tanya!» / «Este pase es para ti», fr «Coucou Tanya !» / «Ce pass est pour toi». «Що дає пас» на сертифікаті - «Що ти отримаєш» (en «What you get», es «Lo que te espera», fr «Ce qui t'attend»); кнопка на сторінці друга - «Що в пасі». Ті самі тексти на сторінці друга.
- **Порожні поля:** ім'я й підпис необов'язкові. Без імені - звертання без імені («Лови подарунок!», «Hey there!», «¡Hola!», «Coucou !»); без підпису - блоку «Від» немає в PDF, на сторінці друга, у панелі «Подарунок готовий» і в листі. Тест - `tests/unit/gift/gift-empty-fields.test.tsx` (4 випадки × PDF, сторінка друга, панель).
- Українське звертання - у називному відмінку («Таня, …»): кличний з довільного імені не утворити надійно, а в розмовній мові називний у звертанні звичний.
