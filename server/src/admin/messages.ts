/** Ukrainian texts of the refusal reasons the first-screen slices show (pure, no React). */
const REASONS: Record<string, string> = {
  'changed-since': 'Запис уже змінили після того, як ви його відкрили. Оновіть сторінку й повторіть.',
  'not-revertible': 'Цю зміну не можна скасувати.',
  'correction-out-of-range': 'Момент поза допустимим діапазоном (±60 хв від базового).',
  'main-required': 'У парі має лишитися головне святкування.',
  'warnings-not-confirmed': 'Попередження потрібно підтвердити.',
  'unknown-event': 'Такої події немає в каталозі.',
  'invalid-input': 'Дані не прийнято: перевірте поля.',
  'end-not-after-start': 'Кінець вікна має бути після початку.',
  overlaps: 'Вікно перетинається з іншим вікном.',
  'invalid-kyiv-time': 'Час має бути у форматі РРРР-ММ-ДДTГГ:ХХ (Київ).',
  'pair-without-main': 'У парі країна × пояс не лишиться видимої події: головне святкування буде сховано.',
  forbidden: 'Недостатньо прав.',
  not_found: 'Запис не знайдено.',
};

/** Texts of the «Стан сайту» slice (SPEC-08 AC-17). */
export const SITE_TEXT = {
  title: 'Стан сайту',
  version: 'Версія',
  reason: 'Причина (обов’язкова, до 200 символів)',
  reasonRequired: 'Вкажіть причину зміни.',
  on: 'увімкнено',
  off: 'вимкнено',
  turnOn: 'Увімкнути',
  turnOff: 'Вимкнути',
  noProducts: 'Товарів ще немає — запустіть імпорт товарів Creem (import products), і ціни з’являться тут',
  products: 'Ціни',
  loading: 'Завантаження…',
  unavailable: 'Стан сайту недоступний.',
  saved: 'Збережено.',
  rooms: 'Кімнати чату',
  roomName: 'Кімната',
  roomsAllOpen: 'усі відкриті',
  pause: 'Пауза платежів',
  pauseNone: 'немає',
  pauseManual: 'вручну',
  pauseAuto: 'автоматично',
  choose: 'Оберіть товар',
  reasonPlaceholder: 'Наприклад: перевірка перед запуском',
  closed: 'Закриті',
  roomPlaceholder: 'Назва кімнати',
  pauseHint: 'Ставиться сама, коли платежі збоять, або вручну.',
  pauseOn: 'на паузі',
  pauseOff: 'працюють',
} as const;

/** Texts of the «Ефір» slice (SPEC-12 AC-50). */
export const LIVE_TEXT = {
  title: 'Ефір',
  loading: 'Завантаження…',
  unavailable: 'Ефір недоступний.',
  saved: 'Збережено.',
  reason: 'Причина (обов’язкова, до 200 символів)',
  reasonRequired: 'Вкажіть причину зміни.',
  videoId: 'Ідентифікатор відео для заміни',
  videoIdRequired: 'Вкажіть ідентифікатор відео.',
  current: 'Поточний слот',
  next: 'Наступний слот',
  noEvents: 'У слоті немає подій.',
  noSources: 'Джерел немає.',
  zone: 'Пояс',
  zoneLiveUntil: 'наживо до',
  hide: 'Сховати',
  unhide: 'Показати',
  main: 'Основне',
  override: 'Примусово наживо',
  zoneLive: 'Пояс наживо',
  zoneLiveOff: 'Зняти «пояс наживо»',
  replace: 'Замінити відео',
  hidden: 'сховано',
  dead: 'мертве',
  served: 'віддається',
  notServed: 'не віддається',
  quota: 'Квота YouTube',
  used: 'використано',
  resetAt: 'скидання',
  bucket: { queries: 'Запити', search: 'Пошук', batchGetStats: 'Статистика пакетом' } as Record<string, string>,
} as const;

export const SITE_SWITCH_LABELS: Record<string, string> = {
  chat: 'Чат',
  pass: 'Новорічний пас',
  'pass:streamer': 'Пас для стрімера',
  passGift: 'Пас у подарунок',
  payments: 'Платежі',
  viewersMap: 'Мапа глядачів',
  viewersCount: 'Число людей біля плеєра',
  passOffer: 'Пропозиція паса',
  chatRooms: 'Кімнати чату',
};

/** One-line hints under the switches of «Стан сайту». */
export const SITE_SWITCH_HINTS: Record<string, string> = {
  chat: 'Чат у кімнатах країн для всіх відвідувачів.',
  viewersMap: 'Мапа, звідки дивляться люди.',
  viewersCount: 'Скільки людей зараз біля плеєра.',
  pass: 'Продаж Новорічного паса.',
  passGift: 'Купівля паса в подарунок іншій людині.',
  passOffer: 'Пропозиція купити пас на сторінках сайту.',
  payments: 'Усі оплати через Creem.',
};

export const SITE_PRODUCT_LABELS: Record<string, string> = {
  pass: 'Новорічний пас',
};

/** The Ukrainian text of a reason code; an unknown code gives a generic text (never the raw payload). */
export function reasonText(code: unknown): string {
  return typeof code === 'string' && REASONS[code] ? (REASONS[code] as string) : 'Не вдалося виконати дію.';
}

interface AnswerBody {
  error?: { reason?: unknown; code?: unknown };
  errors?: Array<{ message?: unknown; data?: { errors?: Array<{ message?: unknown }> } }>;
}

/** The reason code of an API answer: `error.reason`, else a Payload validation message, else `error.code`. */
export function reasonOf(body: unknown): string | null {
  const b = body as AnswerBody | null;
  if (typeof b?.error?.reason === 'string') return b.error.reason;
  const nested = b?.errors?.[0]?.data?.errors?.[0]?.message;
  if (typeof nested === 'string') return nested;
  const top = b?.errors?.[0]?.message;
  if (typeof top === 'string') return top;
  return typeof b?.error?.code === 'string' ? b.error.code : null;
}

/** Texts of the «Моніторинг» slice (SPEC-13b AC-37): every Ukrainian string of `OpsView` / `OpsSlice` lives here. */
export const OPS_TEXT = {
  title: 'Моніторинг',
  loading: 'Завантаження…',
  unavailable: 'Моніторинг недоступний.',
  blockUnavailable: 'Блок недоступний.',
  noData: 'немає даних',
  notMeasured: 'ще не заміряно',
  never: 'ще не було',
  yes: 'так',
  no: 'ні',
  on: 'увімкнено',
  off: 'вимкнено',
  acknowledge: 'Підтвердити',
  acknowledgeFailed: 'Не вдалося підтвердити тривогу.',
  action: 'Що робити',
  unknownDomain: 'невідомо',
  blocks: {
    alarms: 'Відкриті тривоги',
    logAlarms: 'Тривоги журналу за 24 години',
    time: 'Час краю й сервера',
    scheduler: 'Планувальник',
    catalog: 'Каталог',
    site: 'Стан сайту',
    live: 'Ефір',
    moderation: 'Модерація й AI',
    backups: 'Копії',
    telegram: 'Telegram',
    edge: 'Зовнішня перевірка сервера',
    realtime: 'Реальний час',
    spend: 'Витрати',
    pending: 'Метрики наступних хвиль',
  },
  realtimeUnknown: 'ще не перевірявся',
  realtimeOk: 'доставка працює',
  realtimeDown: 'доставка не працює',
  realtimeLastCheck: 'остання перевірка',
  realtimeFailStreak: 'невдалих поспіль',
  realtimeDownSince: 'недоступний з',
  edgeNoData: 'немає даних від краю',
  edgeOk: 'сервер відповідає',
  edgeFail: 'сервер не відповідає',
  edgeLastCheck: 'остання перевірка',
  edgeFailStreak: 'невдалих поспіль',
  edgeOkStreak: 'вдалих поспіль',
  edgeDownSince: 'недоступний з',
  edgePaged: 'тривогу краю надіслано',
  alarmsEmpty: 'Відкритих тривог немає.',
  alarmsTotal: 'Усього відкритих',
  logEmpty: 'За останні 24 години тривог журналу немає.',
  count: 'разів',
  last: 'остання',
  skew: 'Розбіжність',
  threshold: 'поріг',
  over: 'вище порогу',
  clockVirtual: 'годинник віртуальний',
  holder: 'Власник оренди',
  epoch: 'Епоха',
  lag: 'Затримка',
  renewedAge: 'Оренду поновлено тому',
  missed: 'Пропущено за добу',
  lagUnknown: 'затримку знає лише власник оренди',
  season: 'Сезон',
  generatedAt: 'Зібрано',
  r2Ok: 'Остання вдала копія в R2',
  r2Failed: 'Остання невдала копія в R2',
  version: 'Версія',
  outage: 'Технічна пауза',
  paymentsPause: 'Пауза платежів',
  quota: 'Квота',
  sources: 'Джерела',
  sourcesDead: 'мертві',
  sourcesHidden: 'сховані',
  nightSpend: 'AI за ніч',
  monthSpend: 'AI за місяць',
  chatQueue: 'Черга модерації чату',
  chatHeld: 'утримані',
  chatOldest: 'найстаріше',
  tasks: 'Задачі',
  providers: 'Постачальники',
  lastBackup: 'Остання копія',
  lastOkBackup: 'Остання вдала копія',
  age: 'вік',
  lastRestore: 'Останнє відновлення',
  duration: 'тривалість',
  loss: 'вікно втрат',
  ok: 'вдало',
  failed: 'невдало',
  stage: 'етап',
  notConfigured: 'не налаштовано',
  configured: 'налаштовано',
  lastHeartbeat: 'Останнє контрольне повідомлення',
  silentFor: 'Тиша',
  inWindow: 'у вікні свята',
  outOfWindow: 'поза вікном свята',
  spendOf: 'з',
  cloudflareFloor: 'нижня межа: без читань краю',
  noProvider: 'немає провайдера',
  unknown: 'невідомо',
  pendingWave: 'хвиля',
  minutes: 'хв',
  seconds: 'с',
  ms: 'мс',
  settingsTitle: 'Параметри моніторингу',
  settingsSaved: 'Збережено.',
} as const;

/** Texts of the «Джерела» slice (SPEC-21a AC-20): every Ukrainian string of `StreamsView` / `StreamsSlice` lives here. */
export const STREAMS_TEXT = {
  title: 'Джерела',
  loading: 'Завантаження…',
  unavailable: 'Джерела недоступні.',
  saved: 'Збережено.',
  failed: 'Не вдалося виконати дію.',
  mode: 'Режим пошуку трансляцій',
  modes: { auto: 'Авто', review: 'Ручний', off: 'Стоп' } as Record<string, string>,
  modeHint: {
    auto: 'Знайдене з каналів нашого списку, що пройшло всі перевірки, публікується саме. Решта чекає вашого «так».',
    review: 'Пошук працює, але все знайдене чекає вашого «так».',
    off: 'Нічого нового не шукається й не публікується. Уже опубліковане працює далі.',
  } as Record<string, string>,
  auto: 'опубліковано автоматично',
  undo: 'Зняти з сайту',
  channels: 'Канали',
  noChannels: 'Каналів немає.',
  candidates: 'Черга кандидатів',
  noCandidates: 'Кандидатів немає.',
  quota: 'Витрата квоти за добу',
  resetAt: 'скидання',
  col: {
    name: 'Назва',
    channelId: 'channelId',
    kind: 'Тип',
    zones: 'Пояси',
    priority: 'Пріоритет',
    state: 'Стан',
    blacklist: 'Чорний список',
    actions: 'Дії',
    video: 'Відео',
    channel: 'Канал',
    foundBy: 'Звідки',
    reason: 'Причина',
    event: 'Подія',
    scheduled: 'Початок',
    checked: 'Перевірено',
    note: 'Нотатка агента',
  },
  filterState: 'Стан',
  filterEvent: 'Подія',
  any: 'усі',
  nextPage: 'Далі',
  firstPage: 'На початок',
  addChannel: 'Додати канал',
  addCandidate: 'Додати за videoId чи channelId',
  idLabel: 'videoId або channelId',
  eventOptional: 'Подія (необов’язково)',
  noEvent: 'без події',
  zonesHint: 'Пояси через кому',
  add: 'Додати',
  edit: 'Змінити',
  save: 'Зберегти',
  blacklistDo: 'У чорний список',
  unblacklistDo: 'Зняти з чорного списку',
  reasonLabel: 'Причина (обов’язкова, до 200 символів)',
  reasonOptional: 'Причина (необов’язково)',
  reasonRequired: 'Вкажіть причину.',
  idRequired: 'Вкажіть videoId (11 символів) або channelId (UC…, 24 символи).',
  approveChannel: 'Погодити канал',
  approveFor: 'Погодити для події',
  pickEvent: 'Оберіть подію.',
  reject: 'Відхилити',
  requeue: 'Повернути в чергу',
  blacklisted: 'у чорному списку',
  fromBlacklisted: 'погоджено з каналу, що тепер у чорному списку',
  evidence: 'доказ',
  defaultEvent: 'за замовчуванням',
  noValue: '—',
  state: {
    new: 'нове',
    proposed: 'запропоновано',
    approved: 'погоджено',
    rejected: 'відхилено',
    active: 'в ефірі',
    dead: 'мертве',
    archive: 'архів',
    watched: 'стежимо',
    off: 'вимкнено',
  } as Record<string, string>,
  kind: { address: 'звернення', celebration: 'святкування', irl: 'стрімер', tv: 'ТБ', webcam: 'вебкамера' } as Record<string, string>,
  reason: {
    blacklisted: 'чорний список',
    private: 'приватне',
    'not-embeddable': 'не вбудовується',
    'not-live': 'не трансляція',
    'not-found': 'не знайдено',
    owner: 'власник',
  } as Record<string, string>,
  foundBy: { owner: 'власник', agent: 'агент', playlist: 'плейлист', search: 'пошук', import: 'імпорт' } as Record<string, string>,
  cls: { candidates: 'Перевірка кандидатів', playlists: 'Канали й плейлисти', search: 'Пошук' } as Record<string, string>,
  codes: {
    invalid: 'Дані не прийнято: перевірте поля.',
    forbidden: 'Недостатньо прав.',
    'not-found': 'Не знайдено (відео, канал чи подію).',
    'invalid-state': 'Ця дія недоступна в поточному стані.',
    'chain-full': 'Ланцюжок події вже повний.',
    limit: 'Досягнуто ліміту (каналів під наглядом чи квоти).',
    unavailable: 'Сервіс зараз недоступний, спробуйте пізніше.',
  } as Record<string, string>,
  agentKey: {
    title: 'Ключ агента пошуку',
    none: 'Запису агента пошуку ще немає. Створіть його в «Адміністратори»: «Створити», роль «stream-agent» (без входу паролем), потім поверніться сюди й видайте ключ.',
    active: 'Ключ активний',
    inactive: 'Ключа немає',
    issuedAt: 'видано',
    issue: 'Видати новий ключ',
    revoke: 'Відкликати ключ',
    confirmIssue: 'Видати ключ? Його буде показано лише один раз.',
    confirmReplace: 'Новий ключ замінить чинний: агент зі старим ключем більше не зможе працювати. Видати?',
    confirmRevoke: 'Відкликати ключ? Агент утратить доступ з наступного запиту.',
    confirm: 'Так',
    cancel: 'Скасувати',
    shownOnce: 'Скопіюйте ключ зараз і передайте агентові: його показано лише один раз — після оновлення сторінки чи закриття він зникне.',
    hide: 'Сховати ключ',
    issued: 'Ключ видано.',
    revoked: 'Ключ відкликано.',
    failed: 'Не вдалося змінити ключ.',
  },
} as const;

/** The Ukrainian text of a refusal of `/cms-api/streams/*` (by `error.code`; never the raw payload). */
export function streamsReasonText(body: unknown): string {
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === 'string' && STREAMS_TEXT.codes[code] ? (STREAMS_TEXT.codes[code] as string) : STREAMS_TEXT.failed;
}

/** «Чат» slice (SPEC-15 W29, AC-35, AC-36): owner announcements in the World room. */
export const CHAT_TEXT = {
  loading: 'Завантаження оголошень…',
  unavailable: 'Оголошення недоступні.',
  intro: 'Оголошення з’являється в кімнаті «Світ» як системне повідомлення Time2Fest. Лише текст, до 500 символів.',
  textLabel: 'Текст оголошення',
  publish: 'Опублікувати',
  remove: 'Прибрати',
  empty: 'Оголошень ще не було.',
  removed: 'прибрано',
  published: 'Опубліковано.',
  removedDone: 'Прибрано.',
  failed: 'Не вдалося виконати дію.',
  invalid: 'Текст порожній або довший за 500 символів.',
  notFound: 'Такого оголошення немає або його вже прибрано.',
  counter: (n: number) => `${n} / 500`,
  queueTitle: 'Черга модерації',
  queueEmpty: 'Черга порожня.',
  queueIntro: 'Повідомлення, що чекають вашого рішення: на перевірці після скарг або від нових авторів. Особи тих, хто поскаржився, не показуються.',
  queueColumns: { when: 'Коли', room: 'Кімната', author: 'Автор', text: 'Текст', kind: 'Причина', reporters: 'Скарг', state: 'Стан', actions: 'Дія' },
  kinds: { report: 'скарги', held: 'утримано' } as Record<string, string>,
  states: { open: 'очікує', 'auto-hidden': 'сховано автоматично', closed: 'закрито' } as Record<string, string>,
  erased: '(видалено)',
  actions: { restore: 'Повернути', hide: 'Сховати', dismiss: 'Відхилити скаргу' },
  actionDone: { restore: 'Повернено.', hide: 'Сховано.', dismiss: 'Скаргу відхилено.' } as Record<string, string>,
  actionNoop: 'Вже оброблено — нічого не змінилось.',
  slowTitle: 'Повільний режим кімнати',
  slowRoom: 'Кімната (world або country:XX)',
  slowSeconds: 'Секунд між повідомленнями (0–300)',
  slowApply: 'Застосувати',
  slowDone: 'Повільний режим змінено.',
  settingsTitle: 'Налаштування модерації чату',
  settingsSave: 'Зберегти налаштування',
  settingsDone: 'Налаштування збережено.',
  settingsInvalid: 'Значення поза межами.',
  settingsRooms: 'Кімнати, де нові автори на перевірці (через кому)',
  settingsFields: {
    newAuthorMessages: 'Скільки повідомлень робить автора «новим» (1–20)',
    reviewHoldMinutes: 'Хвилин до автоприховування з черги (1–120)',
    fallbackSlowSeconds: 'Повільний режим запасного фільтра, с (0–300)',
    spikePerMinute: 'Поріг сплеску, повідомлень на хвилину (50–10000)',
    spikeSlowSeconds: 'Повільний режим при сплеску, с (0–300)',
    reportLimit: 'Скарг на людину за вікно (1–100)',
    reportWindowMinutes: 'Вікно скарг, хвилин (1–1440)',
    nightReportHide: 'Скарг для автоприховування вночі (1–20)',
    unattendedWorldSlowSeconds: 'Повільний режим «Світу» без нагляду, с (0–300)',
  } as Record<string, string>,
} as const;

/** Texts of the «Стан свята» slice. */
export const FESTIVAL_TEXT = {
  phase: 'Фаза',
  slots: 'Поточний пояс',
  nextSlot: 'наступний',
  clock: 'Годинник',
  clockReal: 'справжній',
  clockVirtual: 'віртуальний',
  now: 'зараз',
  epoch: 'епоха',
  scheduler: 'Планувальник',
  missed: 'Пропущено за добу',
  renewed: 'оренду оновлено',
  ago: 'тому',
  delay: 'запізнення',
  edge: 'Розбіжність із краєм',
  moments: 'Найближчі моменти',
  noMoments: 'Моментів немає.',
  nextMoment: 'Наступний',
  time: 'Час (Київ)',
  what: 'Що',
  where: 'Пояс / подія',
  showMore: 'Показати ще',
} as const;

const PHASES: Record<string, string> = { before: 'до свята', during: 'свято триває', after: 'свято скінчилось', unknown: 'невідомо' };

/** The festival phase in words; an unknown value is shown as is. */
export const phaseText = (phase: string): string => PHASES[phase] ?? phase;

const MOMENT_KINDS: Record<string, string> = {
  'celebration-start': 'Початок святкової ночі',
  'celebration-end': 'Кінець святкової ночі',
  'poll-start': 'Старт опитування в чаті',
  'poll-end': 'Кінець опитування',
  'pin-end': 'Знято закріп у чаті',
  'zone-midnight': 'Північ у поясі',
  'event-moment': 'Північ події',
  'event-reminder': 'Нагадування про подію',
  'event-stamp': 'Видача штампа паспорта',
  'event-handover': 'Передача ефіру наступній події',
};

/** A scheduler moment kind in words; an unknown kind is shown as is. */
export const momentKindText = (kind: string): string => MOMENT_KINDS[kind] ?? kind;

/** `utc+1400` → `UTC+14:00`; anything else (an event id) as is. */
export function zoneText(key: string): string {
  const m = /^utc([+-])(\d{2})(\d{2})$/i.exec(key);
  return m ? `UTC${m[1]}${m[2]}:${m[3]}` : key;
}

/** Texts of grouped alarms and of the journal. */
export const ALARM_GROUP_TEXT = {
  times: '×',
  last: 'остання',
  ackAll: 'Підтвердити всі',
  ackOne: 'Підтвердити',
  whatToDo: 'Що робити',
  code: 'код',
} as const;

export const JOURNAL_TEXT = {
  title: 'Журнал змін',
  empty: 'Записів ще немає.',
  time: 'Час (Київ)',
  who: 'Хто',
  action: 'Дія',
  what: 'Що',
  showMore: 'Показати ще',
} as const;

const ACTIONS: Record<string, string> = {
  'scheduler.takeover': 'Перехоплено планувальник',
  'collection.create': 'Створено запис',
  'collection.update': 'Змінено запис',
  'collection.delete': 'Видалено запис',
  'collection.revert': 'Відкочено зміну',
  revert: 'Відкочено зміну',
  'site.switch': 'Перемикач сайту',
  'site.product': 'Товар для ціни',
  'live.zone-live': 'Пояс наживо',
  'live.replace': 'Заміна відео',
  'live.override': 'Примусово наживо',
  'live.main': 'Основне відео',
  'live.hide': 'Сховано відео',
  'live.approve': 'Схвалено відео',
  'live.import': 'Імпорт ефіру',
  'streams.channel': 'Канал джерел',
  'streams.candidate': 'Кандидат у джерела',
  'streams.blacklist': 'Чорний список джерел',
  'streams.channels-import': 'Імпорт каналів',
  'unattended.set-manual': 'Режим без нагляду вручну',
  'unattended.transition': 'Зміна режиму без нагляду',
  'rights.ban': 'Бан',
  'rights.unban': 'Знято бан',
  'chat.room.slow': 'Повільний режим кімнати',
  'chat.reply': 'Відповідь у чаті',
  'chat.moderation-settings': 'Налаштування модерації',
  'chat.announcement.publish': 'Оголошення в чаті',
  'chat.announcement.remove': 'Знято оголошення',
  'correction.save': 'Поправка події',
  'catalog.import': 'Імпорт каталогу',
  'ops.settings': 'Налаштування моніторингу',
  'presence.downtime-add': 'Простій присутності',
  'payments.autopause': 'Автопауза платежів',
  'key.issue': 'Видано ключ',
};

/** A journal action in words; an unknown action is shown as is. */
export const actionText = (action: string): string => ACTIONS[action] ?? action;

/** Provider and task states of the «Моніторинг» slice in words; an unknown state is shown as is. */
export const OPS_STATUS: Record<string, string> = {
  available: 'доступно',
  ok: 'гаразд',
  degraded: 'з перебоями',
  unavailable: 'недоступно',
  down: 'не працює',
  paused: 'на паузі',
};
