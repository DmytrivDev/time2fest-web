/**
 * Реєстр «тривоги й метрики» (SPEC-13b AC-24, AC-25, AC-29, AC-35): рядок на домен, відсортований за
 * `domain`. Кожен вид тривоги — `source` / `code` точно як у коді (стилі змішані: `live` і `site` пишуть
 * домен і в `code`, нові коди 13b — `домен/kebab`), рівень, значення й дія українською, білий список
 * ключів деталей. Зарезервовані рядки — домени наступних хвиль: метрики «немає даних» із хвилею-власником.
 * Лише дані: жодного імпорту адаптерів.
 */
import { assertRegistry } from '../platform/registry';

export type OpsAlarmLevel = 'info' | 'log' | 'page';

export interface OpsAlarmRow {
  source: string;
  code: string;
  level: OpsAlarmLevel;
  /** Коли рівень залежить від обставин (`live/statuses-stale`: `page` у вікні, `log` поза ним). */
  levelNote?: string;
  /** Що сталося — українською. */
  meaning: string;
  /** Що робити — українською. */
  action: string;
  /** Ключі деталей, що можуть піти в Telegram і в `alarms.details` (AC-11). */
  detailKeys: readonly string[];
}

export interface OpsMetricRow {
  key: string;
  title: string;
  /** Метрики ще немає в коді (AC-35): хвиля, що її додасть; моніторинг показує «немає даних». */
  pendingNote?: string;
}

export interface OpsDomainRow {
  domain: string;
  title: string;
  /** Хвиля, що володіє доменом. */
  ownerWave: string;
  /** Домен наступної хвилі: тривог ще немає, метрики — «немає даних». */
  reserved?: true;
  alarms: readonly OpsAlarmRow[];
  metrics: readonly OpsMetricRow[];
}

const CHECK_LOG = 'Подивитися журнал сервера біля часу тривоги; якщо повторюється — розібратися з причиною.';

export const opsRegistry: readonly OpsDomainRow[] = [
  {
    domain: 'auth',
    title: 'Вхід',
    ownerWave: 'SPEC-10',
    alarms: [
      {
        source: 'auth',
        code: 'auth/link-retry',
        level: 'log',
        meaning: 'Перенесення даних гостя на акаунт після входу не вдалося — вхід відбувся, задачу повтору записано.',
        action: 'Подивитися журнал сервера й таблицю повторів злиття; якщо повторюється — розібратися з обробником.',
        detailKeys: ['handler'],
      },
      {
        source: 'bans',
        code: 'bans/fast-store-down',
        level: 'log',
        meaning: 'Redis недоступний для позначок банів: перевірка банів іде лише за базою, тимчасовий блок за відбитком IP не діє.',
        action: 'Перевірити Redis; поки він лежить, нові гості з адреси забаненого не блокуються до відновлення.',
        detailKeys: [],
      },
    ],
    metrics: [],
  },
  {
    domain: 'catalog',
    title: 'Каталог',
    ownerWave: 'SPEC-04',
    alarms: [
      {
        source: 'catalog',
        code: 'catalog-r2-copy-failed',
        level: 'page',
        meaning: 'Копія каталогу в R2 не записалася після всіх спроб — край віддає стару версію.',
        action: 'Перевірити доступ до R2 і ключі; повторити публікацію каталогу.',
        detailKeys: ['attempts'],
      },
    ],
    metrics: [
      { key: 'catalog.version', title: 'Версія каталогу' },
      { key: 'catalog.r2LastCopy', title: 'Остання копія в R2' },
    ],
  },
  {
    domain: 'chat',
    title: 'Чат',
    ownerWave: 'SPEC-15',
    alarms: [
      {
        source: 'chat',
        code: 'chat/publish-failed',
        level: 'log',
        meaning: 'Не вдалося опублікувати подію чату в realtime: повідомлення збережене, але учасники кімнати побачать його лише з історії.',
        action: 'Перевірити Centrifugo і канал кімнати; невдала публікація не повторюється, історія віддає повідомлення.',
        detailKeys: ['room', 'class'],
      },
      {
        source: 'chat',
        code: 'chat/hold-overdue',
        level: 'log',
        meaning: 'Утримане повідомлення нового автора не дістало рішення ШІ за 5 секунд, його вирішив запасний фільтр (або після перезапуску).',
        action: 'Перевірити стан ШІ-модерації на панелі; якщо таке повторюється — запасний фільтр працює замість ШІ.',
        detailKeys: ['id', 'ageMs'],
      },
      {
        source: 'chat',
        code: 'chat/system-refused',
        level: 'log',
        meaning: 'Службове повідомлення чату пропущено: його вид не дозволений цього сезону або кімната недоступна.',
        action: 'Перевірити, хто викликав службове повідомлення; цього сезону дозволені лише шість видів.',
        detailKeys: ['kind', 'room'],
      },
      {
        source: 'chat',
        code: 'chat/unavailable',
        level: 'page',
        meaning: 'Понад 5 % надсилань у чат за останню хвилину завершилися відповіддю «чат недоступний».',
        action: 'Перевірити базу, Redis і Centrifugo; за потреби закрити чат перемикачем і повідомити в кімнатах.',
        detailKeys: ['share', 'window'],
      },
    ],
    metrics: [
      { key: 'chat.messages', title: 'Повідомлення чату' },
      { key: 'chat.deliveryP95', title: 'Доставка повідомлень, p95' },
      { key: 'chat.sendErrors', title: 'Помилки надсилання' },
      { key: 'chat.reactions', title: 'Реакції' },
      { key: 'chat.moderationQueue', title: 'Черга модерації' },
      { key: 'chat.held', title: 'Утримані повідомлення (кількість і найстаріше)' },
    ],
  },
  {
    domain: 'clock',
    title: 'Час',
    ownerWave: 'SPEC-07',
    alarms: [
      {
        source: 'clock',
        code: 'edge-divergence',
        level: 'page',
        meaning: 'Час краю й сервера розходиться понад поріг кілька вікон поспіль.',
        action: 'Перевірити синхронізацію часу на вузлі й відповідь краю; відлік на сайті може зсунутися.',
        detailKeys: ['ms', 'windows'],
      },
      {
        source: 'clock',
        code: 'edge-divergence-warn',
        level: 'log',
        meaning: 'Розбіжність часу краю й сервера близька до порогу.',
        action: 'Стежити; якщо зростає — перевірити синхронізацію часу.',
        detailKeys: ['ms', 'windows'],
      },
      {
        source: 'clock',
        code: 'refresh_failed',
        level: 'log',
        meaning: 'Не вдалося оновити спільний годинник із бази.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
    ],
    metrics: [{ key: 'clock.edgeDivergenceMs', title: 'Розбіжність часу краю й сервера' }],
  },
  {
    domain: 'edge',
    title: 'Край',
    ownerWave: 'SPEC-22a',
    alarms: [
      {
        // Піднімає й шле в Telegram cron Worker'а краю (`workers/edge/src/originCheck.ts`), не сервер: сервер про свою
        // смерть сказати не може. Ті самі слова — у `ORIGIN_DOWN_MEANING` / `ORIGIN_DOWN_ACTION` Worker'а.
        source: 'edge',
        code: 'origin-down',
        level: 'page',
        meaning: 'Зовнішня перевірка краю не дістає сервер 3 рази поспіль.',
        action: 'Перевірити вузол, тунель і стан сервера.',
        detailKeys: ['status'],
      },
    ],
    metrics: [{ key: 'edge.originCheck', title: 'Зовнішня перевірка сервера' }],
  },
  {
    domain: 'live',
    title: 'Ефір',
    ownerWave: 'SPEC-12',
    alarms: [
      {
        source: 'live',
        code: 'cities_missing',
        level: 'log',
        meaning: 'Сервер не знайшов файлу з містами світу - трансляції інших міст країни не розрізняються.',
        action: 'Перевірити, що data/cities-world.json є в образі сервера, і викласти його знову.',
        detailKeys: [],
      },
      {
        source: 'live',
        code: 'live/override-kept',
        level: 'log',
        meaning: 'Ручне перемикання джерела збережено, хоча опитування бачить інший стан.',
        action: 'Переконатися, що ручне перемикання ще потрібне; зняти його в зрізі «Ефір».',
        detailKeys: ['override'],
      },
      {
        source: 'live',
        code: 'live/publish-failed',
        level: 'log',
        meaning: 'Зміна ефіру не опублікувалася в Centrifugo; зміна в базі лишилася.',
        action: 'Перевірити Centrifugo; клієнти отримають стан за опитуванням.',
        detailKeys: ['version'],
      },
      {
        source: 'live',
        code: 'live/purge-failed',
        level: 'log',
        meaning: 'Очищення кешу краю після зміни ефіру не вдалося.',
        action: 'Перевірити токен очищення Cloudflare; кеш оновиться за часом життя.',
        detailKeys: ['attempts', 'version'],
      },
      {
        source: 'live',
        code: 'live/purge-skipped',
        level: 'info',
        meaning: 'Очищення кешу краю пропущено: не налаштовано токен, зону чи адресу сайту.',
        action: 'Нічого, якщо так задумано для цього середовища.',
        detailKeys: ['version'],
      },
      {
        source: 'live',
        code: 'live/quota-80',
        level: 'page',
        meaning: 'Використано 80 % добової квоти YouTube.',
        action: 'Зменшити частоту позачергових перевірок; стежити за квотою до 00:00 за тихоокеанським часом.',
        detailKeys: ['bucket'],
      },
      {
        source: 'live',
        code: 'live/quota-exceeded',
        level: 'log',
        meaning: 'Квоту YouTube вичерпано — опитування призупинено до скидання.',
        action: 'Чекати скидання квоти; статуси візьмуться з розкладу.',
        detailKeys: ['bucket'],
      },
      {
        source: 'live',
        code: 'live/r2-copy-failed',
        level: 'page',
        meaning: 'Копія стану ефіру в R2 не записалася після всіх спроб.',
        action: 'Перевірити доступ до R2; повторити зміну ефіру.',
        detailKeys: ['attempts', 'version'],
      },
      {
        source: 'live',
        code: 'live/r2-copy-skipped',
        level: 'info',
        meaning: 'Копію ефіру в R2 пропущено: не налаштовано бакет чи префікс.',
        action: 'Нічого, якщо так задумано для цього середовища.',
        detailKeys: ['version'],
      },
      {
        source: 'live',
        code: 'live/review-calls-spent',
        level: 'log',
        meaning: 'Добову стелю перевірок відео через Claude API вичерпано - далі вирішує власник.',
        action: 'Дивитися чергу «Чекають твого рішення»; за потреби підняти T2F_CLAUDE_REVIEW_DAILY.',
        detailKeys: ['limit'],
      },
      {
        source: 'live',
        code: 'live/review-fire-failed',
        level: 'log',
        meaning: 'Хмарний агент перевірки відео не запустився; відео йдуть власнику.',
        action: 'Нічого, якщо разово: сервер спробує знову.',
        detailKeys: ['status'],
      },
      {
        source: 'live',
        code: 'live/review-judge-down',
        level: 'page',
        meaning: 'Хмарний агент перевірки відео не запускається кілька разів поспіль - усе чекає рішення власника.',
        action: 'Відкрити чергу в адмінці; перевірити завдання агента на claude.ai і T2F_STREAM_REVIEW_FIRE_TOKEN.',
        detailKeys: ['status'],
      },
      {
        source: 'live',
        code: 'live/review-taps-conflict',
        level: 'page',
        meaning: 'Інша програма читає того самого бота Telegram - кнопки можуть не спрацьовувати.',
        action: 'Вирішувати в адмінці; дати репетиції й бойовому сайту різних ботів.',
        detailKeys: [],
      },
      {
        source: 'live',
        code: 'live/statuses-stale',
        level: 'page',
        levelNote: 'page — у вікні ночі (scope: window), log — поза ним (scope: off-window).',
        meaning: 'Статуси трансляцій давно не оновлювалися.',
        action: 'Перевірити опитувач і квоту YouTube; за потреби позначити пояс наживо вручну.',
        detailKeys: ['scope'],
      },
      {
        source: 'live',
        code: 'poller_tick_failed',
        level: 'log',
        meaning: 'Такт опитувача ефіру впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
      {
        source: 'live',
        code: 'review_tick_failed',
        level: 'log',
        meaning: 'Такт перевірки знайдених трансляцій (Claude, Telegram) впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
      {
        source: 'live',
        code: 'viewers_tick_failed',
        level: 'log',
        meaning: 'Такт підрахунку глядачів впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
      {
        source: 'live',
        code: 'watch_tick_failed',
        level: 'log',
        meaning: 'Такт стеження за джерелами трансляцій (плейлисти, пошук, зберігання кандидатів) впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
    ],
    metrics: [
      { key: 'live.quotaPercent', title: 'Квота YouTube, %' },
      { key: 'live.statusesAge', title: 'Застарілість статусів' },
      { key: 'live.playerErrorsByCity', title: 'Помилки плеєрів за містами', pendingNote: 'SPEC-20' },
      { key: 'live.autoSwitches', title: 'Автоперемикання джерел', pendingNote: 'SPEC-20' },
    ],
  },
  {
    domain: 'mail',
    title: 'Листи',
    ownerWave: 'SPEC-10',
    alarms: [
      {
        source: 'mail',
        code: 'mail/all-providers-down',
        level: 'page',
        meaning: 'Обидва постачальники пошти відмовили — коди входу не доходять, люди бачать «спробуйте пізніше».',
        action: 'Перевірити стан Resend і Cloudflare Email, ключі SMTP і журнал сервера; повідомити, якщо збій довгий.',
        detailKeys: [],
      },
      {
        source: 'mail',
        code: 'mail/ceiling-80',
        level: 'page',
        meaning: 'Постачальник пошти надіслав 80 % своєї добової стелі (доба UTC); листи «інше» на основному вже не йдуть.',
        action: 'Перевірити, чи це справжній наплив; за потреби підняти стелю або план постачальника.',
        detailKeys: ['provider'],
      },
      {
        source: 'mail',
        code: 'mail/daily-70',
        level: 'page',
        meaning: 'Основний постачальник надіслав 70 листів за добу UTC — ліміт безплатного плану Resend близько.',
        action: 'Перевести Resend на Pro або стежити, щоб коди йшли через запасного.',
        detailKeys: [],
      },
      {
        source: 'mail',
        code: 'mail/plan-free',
        level: 'page',
        meaning: 'Новорічна ніч близько, а Resend ще на безплатному плані.',
        action: 'Перевести Resend на Pro і змінити T2F_MAIL_PLAN на pro.',
        detailKeys: [],
      },
      {
        source: 'mail',
        code: 'mail/provider-failover',
        level: 'page',
        meaning: 'Основний постачальник відмовив — листи йдуть через запасного (квота — до 00:00 UTC, інше — 5 хвилин).',
        action: 'Перевірити стан і квоту Resend; коди тим часом доходять через запасного.',
        detailKeys: ['provider'],
      },
      {
        source: 'mail',
        code: 'mail/reminder-capacity',
        level: 'log',
        meaning: 'Лист-нагадування відмовлено: основний постачальник пошти вже надіслав 80 % добової стелі; нагадування не повторюється.',
        action: 'Нічого не робити: коди входу йдуть далі; за потреби підняти стелю або план постачальника.',
        detailKeys: [],
      },
    ],
    metrics: [{ key: 'mail.sent', title: 'Надіслані листи за добу UTC (за постачальниками)' }],
  },
  {
    domain: 'moderation',
    title: 'Модерація й AI',
    ownerWave: 'SPEC-09',
    alarms: [
      {
        source: 'mod',
        code: 'moderation_degraded',
        level: 'log',
        meaning: 'Постачальник AI відповідає з помилками — модерація на запасному.',
        action: 'Стежити; перевірити стан постачальника.',
        detailKeys: ['reason'],
      },
      {
        source: 'mod',
        code: 'moderation_fallback',
        level: 'page',
        meaning: 'Обидва постачальники AI недоступні — працює лише запасний фільтр.',
        action: 'Перевірити ключі й стан постачальників AI; запасний фільтр суворіший.',
        detailKeys: ['reason'],
      },
      {
        source: 'mod',
        code: 'moderation_recovered',
        level: 'log',
        meaning: 'Модерація повернулася до основного постачальника.',
        action: 'Нічого.',
        detailKeys: [],
      },
      {
        source: 'mod',
        code: 'moderation_rejected_requests',
        level: 'log',
        meaning: 'Помітна частка запитів до AI відхилена постачальником.',
        action: 'Перевірити ліміти облікового запису постачальника.',
        detailKeys: ['provider', 'share', 'task'],
      },
      {
        source: 'mod',
        code: 'moderation_saturated',
        level: 'page',
        meaning: 'Постачальник AI перевантажений — запити відкладаються.',
        action: 'Перевірити ліміти постачальника; за потреби зменшити навантаження.',
        detailKeys: ['backoffMs', 'provider'],
      },
      {
        source: 'mod',
        code: 'moderation_throttled',
        level: 'page',
        meaning: 'Запити до AI впираються в ліміт частоти.',
        action: 'Перевірити ліміт хвилини постачальника й налаштування частки.',
        detailKeys: ['provider', 'share', 'task'],
      },
      {
        source: 'mod',
        code: 'provider_not_configured',
        level: 'page',
        meaning: 'Постачальник AI не налаштований — немає ключа.',
        action: 'Додати ключ постачальника в змінні середовища.',
        detailKeys: ['provider'],
      },
      {
        source: 'mod',
        code: 'spend_100',
        level: 'page',
        meaning: 'Витрати на AI досягли стелі періоду — AI вимкнено до кінця періоду.',
        action: 'Вирішити, чи піднімати стелю; модерація на запасному фільтрі.',
        detailKeys: ['ceilingUsd', 'period', 'spentUsd'],
      },
      {
        source: 'mod',
        code: 'spend_50',
        level: 'log',
        meaning: 'Витрати на AI — половина стелі періоду.',
        action: 'Стежити за витратами.',
        detailKeys: ['ceilingUsd', 'period', 'spentUsd'],
      },
      {
        source: 'mod',
        code: 'spend_80',
        level: 'page',
        meaning: 'Витрати на AI — 80 % стелі періоду.',
        action: 'Перевірити, звідки витрати; вирішити, чи піднімати стелю.',
        detailKeys: ['ceilingUsd', 'period', 'spentUsd'],
      },
      {
        source: 'mod',
        code: 'spend_store_down',
        level: 'page',
        meaning: 'Сховище витрат AI недоступне — витрати не рахуються.',
        action: 'Перевірити базу; до відновлення AI працює під обмеженням.',
        detailKeys: ['seconds'],
      },
      {
        source: 'mod',
        code: 'spend_store_recovered',
        level: 'log',
        meaning: 'Сховище витрат AI знову доступне.',
        action: 'Нічого.',
        detailKeys: [],
      },
      {
        source: 'mod',
        code: 'toasts_spend_100',
        level: 'page',
        meaning: 'Окрема частка витрат AI (поза чатом) вичерпана; цього сезону вона не мала б витрачатися.',
        action: 'Перевірити, що її витрачає.',
        detailKeys: ['ceilingUsd', 'period', 'spentUsd'],
      },
      {
        source: 'mod',
        code: 'toasts_spend_50',
        level: 'log',
        meaning: 'Половину окремої частки витрат AI (поза чатом) використано.',
        action: 'Стежити за витратами.',
        detailKeys: ['ceilingUsd', 'period', 'spentUsd'],
      },
      {
        source: 'mod',
        code: 'toasts_spend_80',
        level: 'page',
        meaning: '80 % окремої частки витрат AI (поза чатом) використано.',
        action: 'Перевірити, що її витрачає.',
        detailKeys: ['ceilingUsd', 'period', 'spentUsd'],
      },
    ],
    metrics: [
      { key: 'moderation.providers', title: 'Стан постачальників AI' },
      { key: 'moderation.spendNight', title: 'Витрати AI за ніч' },
      { key: 'moderation.spendMonth', title: 'Витрати AI за місяць' },
    ],
  },
  {
    domain: 'notifications',
    title: 'Сповіщення',
    ownerWave: 'SPEC-19',
    alarms: [
      {
        source: 'notifications',
        code: 'notif/pay-undelivered',
        level: 'log',
        meaning: 'Сповіщення про оплату не вдалося створити після всіх повторів.',
        action: 'Знайти замовлення в журналі сервера; сповіщення створиться при наступній події замовлення, а пас і платіж не постраждали.',
        detailKeys: ['orderId'],
      },
    ],
    metrics: [],
  },
  {
    domain: 'ops',
    title: 'Копії й моніторинг',
    ownerWave: 'SPEC-13b',
    alarms: [
      {
        source: 'ops',
        code: 'backup-failed',
        level: 'page',
        meaning: 'Копія бази не вдалася; етап — у деталях.',
        action: 'Подивитися рядок журналу копій; запустити копію вручну після виправлення.',
        detailKeys: ['stage'],
      },
      {
        source: 'ops',
        code: 'backup-not-configured',
        level: 'page',
        meaning: 'Копія бази не стартує: немає ключа шифрування.',
        action: 'Задати T2F_BACKUP_KEY у змінних вузла.',
        detailKeys: [],
      },
      {
        source: 'ops',
        code: 'backup-stale',
        level: 'page',
        meaning: 'Останній вдалий знімок бази застарий.',
        action: 'Перевірити розклад копій і R2; запустити копію вручну.',
        detailKeys: ['ageMinutes'],
      },
      {
        source: 'ops',
        code: 'heartbeat-fallback-window',
        level: 'log',
        meaning: 'У каталозі немає поясів — вікно ночі взято за замовчуванням.',
        action: 'Перевірити імпорт каталогу.',
        detailKeys: [],
      },
      {
        source: 'ops',
        code: 'unregistered-alarm',
        level: 'log',
        meaning: 'Піднято тривогу, якої немає в реєстрі.',
        action: 'Додати вид у реєстр «тривоги й метрики».',
        detailKeys: [],
      },
    ],
    metrics: [
      { key: 'ops.lastBackup', title: 'Остання копія бази' },
      { key: 'ops.lastRestore', title: 'Останнє відновлення' },
    ],
  },
  {
    domain: 'payments',
    title: 'Оплати',
    ownerWave: 'SPEC-17',
    alarms: [
      {
        source: 'payments',
        code: 'payments/autopause',
        level: 'page',
        meaning: 'Продаж паса автоматично призупинено: Creem відповідає з помилками.',
        action: 'Перевірити стан Creem і журнал; продаж відновиться сам після 5 хвилин здорових перевірок.',
        detailKeys: ['failures'],
      },
      {
        source: 'payments',
        code: 'payments/autopause-long',
        level: 'page',
        meaning: 'Автопауза продажу триває понад 30 хвилин.',
        action: 'Перевірити Creem і доступ сервера до нього; за потреби відновити продаж вручну в панелі.',
        detailKeys: ['minutes'],
      },
      {
        source: 'payments',
        code: 'payments/autoresume',
        // AC-36 wants a Telegram notice; only `page` reaches Telegram (conductor's decision, SPEC-17 P9). Once per autopause cycle.
        level: 'page',
        meaning: 'Продаж паса відновлено автоматично: Creem знову здоровий.',
        action: 'Дій не потрібно.',
        detailKeys: [],
      },
      {
        source: 'payments',
        code: 'payments/card-testing',
        level: 'page',
        meaning: 'Схоже на перебір карток: багато стартів нових покупців або прострочених замовлень.',
        action: 'Подивитися замовлення за останню годину; ліміти старту вже посилено на годину.',
        detailKeys: ['starts', 'expired'],
      },
      {
        source: 'payments',
        code: 'payments/checkout-fail',
        level: 'log',
        meaning: 'Creem не створив сесію оплати для замовлення.',
        action: 'Подивитися код відповіді Creem у журналі; якщо повторюється — перевірити ключ і товар.',
        detailKeys: ['orderId', 'status'],
      },
      {
        source: 'payments',
        code: 'payments/consent-mail-failed',
        level: 'page',
        meaning: 'Лист-підтвердження згод покупцеві не вдалося надіслати за 24 години.',
        action: 'Надіслати лист вручну або повідомити покупця; перевірити пошту й ліміти.',
        detailKeys: ['orderId'],
      },
      {
        source: 'payments',
        code: 'payments/creem-rate-limited',
        // S17-01: a 429 is our own request rate (client starts), so it never pauses payments; a run of them is logged.
        level: 'log',
        meaning: 'Creem часто відповідає 429 (забагато запитів від нас).',
        action: 'Перевірити, чи немає сплеску стартів оплати з одних адрес; за потреби посилити ліміти старту.',
        detailKeys: ['count'],
      },
      {
        source: 'payments',
        code: 'payments/dispute',
        level: 'page',
        meaning: 'Покупець відкрив суперечку (dispute) щодо платежу.',
        action: 'Відкрити платіж у панелі Creem і надати докази в строк; пас відкликано.',
        detailKeys: ['orderId'],
      },
      {
        source: 'payments',
        code: 'payments/inbox-stuck',
        level: 'page',
        meaning: 'Подія Creem у черзі не обробилася за 10 спроб.',
        action: 'Подивитися подію й причину в журналі; обробити вручну, пас видати за замовленням.',
        detailKeys: ['eventId', 'attempts'],
      },
      {
        source: 'payments',
        code: 'payments/mismatch',
        level: 'page',
        meaning: 'Сума, валюта або товар платежу не збігаються із замовленням.',
        action: 'Перевірити платіж у Creem; повернення коштів запущено автоматично.',
        detailKeys: ['orderId'],
      },
      {
        source: 'payments',
        code: 'payments/mode-mismatch',
        // S17-08: a signed event of the other Creem mode (test vs live) is ignored, never processed.
        level: 'page',
        meaning: 'Вебхук Creem прийшов з іншого режиму (тест або бойовий), ніж налаштовано на сервері.',
        action: 'Перевірити CREEM_MODE і адресу вебхука в панелі Creem для обох режимів; подію проігноровано.',
        detailKeys: ['eventId'],
      },
      {
        source: 'payments',
        code: 'payments/reconcile',
        level: 'page',
        meaning: 'Звірка з Creem знайшла розбіжність у замовленнях.',
        action: 'Подивитися перелік у журналі звірки та виправити за інструкцією.',
        detailKeys: ['orderId', 'kind'],
      },
      {
        source: 'payments',
        code: 'payments/refund-due',
        level: 'page',
        meaning: 'Автоматичне повернення коштів не вдалося — повторюємо кожні 15 хвилин.',
        action: 'Перевірити замовлення; якщо не минає — повернути кошти в панелі Creem.',
        detailKeys: ['orderId'],
      },
      {
        source: 'payments',
        code: 'payments/refund-overdue',
        level: 'page',
        meaning: 'Повернення коштів не виконано за 24 години.',
        action: 'Повернути кошти вручну в панелі Creem і закрити замовлення.',
        detailKeys: ['orderId'],
      },
      {
        source: 'payments',
        code: 'payments/unknown-order',
        level: 'page',
        meaning: 'Вебхук Creem стосується замовлення, якого немає.',
        action: 'Перевірити подію в панелі Creem; можливо, платіж не з нашого сайту.',
        detailKeys: ['eventId'],
      },
      {
        source: 'payments',
        code: 'payments/webhook-signature',
        level: 'log',
        meaning: 'Вебхук Creem із невірним підписом відхилено.',
        action: 'Дій не потрібно; якщо багато — див. сигнал про сплеск.',
        detailKeys: [],
      },
      {
        source: 'payments',
        code: 'payments/webhook-signature-burst',
        level: 'page',
        meaning: 'Багато вебхуків із невірним підписом за 10 хвилин.',
        action: 'Перевірити секрет вебхука в Creem і в середовищі; можлива підробка.',
        detailKeys: ['count'],
      },
    ],
    metrics: [
      { key: 'payments.checkouts', title: 'Оплати' },
      { key: 'payments.webhooks', title: 'Вебхуки Creem' },
      { key: 'payments.autopause', title: 'Автопауза продажу' },
      { key: 'payments.cardTesting', title: 'Перебір карток' },
      { key: 'payments.refunds', title: 'Повернення' },
      { key: 'payments.creem', title: 'Стан Creem' },
    ],
  },
  {
    domain: 'platform',
    title: 'Платформа',
    ownerWave: 'SPEC-02',
    alarms: [
      {
        source: 'access',
        code: 'access-jwks-unreachable',
        level: 'log',
        meaning: 'Ключі Cloudflare Access недоступні — вхід в адмінку може не працювати.',
        action: 'Перевірити адресу ключів Access і мережу вузла.',
        detailKeys: [],
      },
      {
        source: 'alarms',
        code: 'alarm_store_failed',
        level: 'log',
        meaning: 'Тривогу не вдалося зберегти в базі.',
        action: CHECK_LOG,
        detailKeys: [],
      },
      {
        source: 'events',
        code: 'background_start_failed',
        level: 'log',
        meaning: 'Фонові процеси сервера не стартували.',
        action: 'Перезапустити сервер; подивитися журнал запуску.',
        detailKeys: [],
      },
      {
        source: 'events',
        code: 'listener_error',
        level: 'log',
        meaning: 'Слухач подій бази впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
      {
        source: 'postgres',
        code: 'pool_client_error',
        level: 'log',
        meaning: 'Помилка з’єднання в пулі бази.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
      {
        source: 'unattended',
        code: 'tick_failed',
        level: 'log',
        meaning: 'Такт режиму без нагляду впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
    ],
    metrics: [{ key: 'platform.openPageAlarms', title: 'Відкриті тривоги' }],
  },
  {
    domain: 'presence',
    title: 'Присутність',
    ownerWave: 'SPEC-14',
    alarms: [
      {
        source: 'presence',
        code: 'presence/downtime',
        level: 'page',
        meaning: 'Зафіксовано простій прийому присутності біля півночі події: у цьому вікні штампи видаються без доказу.',
        action: 'Перевірити Redis, сервер і край за журналом справності; простій не прибирається, він лише видає штампи.',
        detailKeys: ['kind', 'event', 'events', 'signs'],
      },
      {
        source: 'presence',
        code: 'presence/fast-store-down',
        level: 'log',
        meaning: 'Redis недоступний для пульсів присутності: докази пишуться прямо в базу, вікна цього часу стануть простоєм за журналом справності.',
        action: 'Перевірити Redis; поки він лежить, штампи видаються за доказами в базі, а лічильники справності не ведуться.',
        detailKeys: ['node'],
      },
      {
        source: 'presence',
        code: 'presence/finalise-failed',
        level: 'log',
        meaning: 'Не вдалося записати зразок прийому чи підсумок вікна присутності: вікно без запису вважається простоєм.',
        action: 'Перевірити базу; вікна без запису після кінця + 2 хв видають штампи як простій.',
        detailKeys: ['stage', 'node'],
      },
    ],
    metrics: [
      { key: 'presence.beatsPerSecond', title: 'Пульси за секунду' },
      { key: 'presence.beatErrorShare', title: 'Частка помилок пульсів' },
      { key: 'presence.claims', title: 'Підтвердження штампів' },
      { key: 'presence.downtimeWindows', title: 'Вікна простою' },
      { key: 'presence.rooms', title: 'Присутність у кімнатах', pendingNote: 'SPEC-23' },
      { key: 'presence.realtimeConnections', title: 'Підключення realtime', pendingNote: 'SPEC-23' },
    ],
  },
  {
    domain: 'realtime',
    title: 'Realtime',
    ownerWave: 'SPEC-22a',
    alarms: [
      {
        source: 'realtime',
        code: 'realtime/unavailable',
        level: 'page',
        meaning: 'API Centrifugo не відповідає три перевірки поспіль: чат і живі оновлення не доходять до людей.',
        action: 'Перевірити контейнер Centrifugo і мережу вузла; перезапустити за нічною інструкцією.',
        detailKeys: ['fails'],
      },
      {
        source: 'realtime',
        code: 'realtime/recovered',
        level: 'log',
        meaning: 'Centrifugo знову відповідає; тривалість простою — в деталях.',
        action: 'Нічого; за потреби розібрати причину простою в журналі.',
        detailKeys: ['downtimeMs'],
      },
    ],
    metrics: [{ key: 'realtime.check', title: 'Перевірка realtime' }],
  },
  {
    domain: 'scheduler',
    title: 'Планувальник',
    ownerWave: 'SPEC-07',
    alarms: [
      {
        source: 'scheduler',
        code: 'action_failed',
        level: 'log',
        meaning: 'Дія моменту впала.',
        action: 'Подивитися журнал запусків планувальника.',
        detailKeys: ['action', 'reason'],
      },
      {
        source: 'scheduler',
        code: 'lag',
        level: 'page',
        meaning: 'Дія моменту виконалася із затримкою понад поріг.',
        action: 'Перевірити навантаження вузла й базу.',
        detailKeys: ['action', 'at', 'lagMs'],
      },
      {
        source: 'scheduler',
        code: 'lease_unreachable',
        level: 'page',
        meaning: 'Оренда планувальника недоступна — моменти можуть не спрацювати.',
        action: 'Перевірити базу; переконатися, що працює хоча б один сервер.',
        detailKeys: ['cause'],
      },
      {
        source: 'scheduler',
        code: 'moments_load_failed',
        level: 'log',
        meaning: 'Не вдалося завантажити моменти.',
        action: CHECK_LOG,
        detailKeys: ['cause'],
      },
    ],
    metrics: [
      { key: 'scheduler.lagMs', title: 'Затримка планувальника' },
      { key: 'scheduler.lease', title: 'Оренда планувальника' },
    ],
  },
  {
    domain: 'site',
    title: 'Стан сайту',
    ownerWave: 'SPEC-08',
    alarms: [
      {
        source: 'site',
        code: 'rebuild_tick_failed',
        level: 'log',
        meaning: 'Такт перезбирання сайту впав.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
      {
        source: 'site',
        code: 'site/publish-failed',
        level: 'log',
        meaning: 'Зміна стану сайту не опублікувалася в Centrifugo; зміна в базі лишилася.',
        action: 'Перевірити Centrifugo; клієнти отримають стан за опитуванням.',
        detailKeys: ['version'],
      },
      {
        source: 'site',
        code: 'site/purge-failed',
        level: 'log',
        meaning: 'Очищення кешу краю після зміни сайту не вдалося.',
        action: 'Перевірити токен очищення Cloudflare; кеш оновиться за часом життя.',
        detailKeys: ['attempts', 'version'],
      },
      {
        source: 'site',
        code: 'site/purge-skipped',
        level: 'info',
        meaning: 'Очищення кешу краю пропущено: не налаштовано токен, зону чи адресу сайту.',
        action: 'Нічого, якщо так задумано для цього середовища.',
        detailKeys: ['version'],
      },
      {
        source: 'site',
        code: 'site/r2-copy-failed',
        level: 'page',
        meaning: 'Копія стану сайту в R2 не записалася після всіх спроб.',
        action: 'Перевірити доступ до R2; повторити зміну.',
        detailKeys: ['attempts', 'version'],
      },
      {
        source: 'site',
        code: 'site/r2-copy-skipped',
        level: 'info',
        meaning: 'Копію стану сайту в R2 пропущено: не налаштовано бакет чи префікс.',
        action: 'Нічого, якщо так задумано для цього середовища.',
        detailKeys: ['version'],
      },
      {
        source: 'site',
        code: 'site/rebuild-disabled',
        level: 'info',
        meaning: 'Перезбирання в production вимкнене перемикачем.',
        action: 'Нічого, якщо так задумано.',
        detailKeys: ['catalogVersion'],
      },
      {
        source: 'site',
        code: 'site/rebuild-failed',
        level: 'page',
        meaning: 'Запуск перезбирання сайту не вдався після всіх спроб.',
        action: 'Перевірити токен GitHub і стан робочого процесу збирання.',
        detailKeys: ['attempts', 'catalogVersion'],
      },
      {
        source: 'site',
        code: 'site/rebuild-frozen',
        level: 'info',
        meaning: 'Перезбирання відкладено: вікно заморожування.',
        action: 'Нічого; запуск відбудеться після вікна.',
        detailKeys: ['catalogVersion'],
      },
      {
        source: 'site',
        code: 'site/rebuild-not-configured',
        level: 'info',
        meaning: 'Перезбирання пропущено: немає токена запуску.',
        action: 'Нічого, якщо так задумано для цього середовища.',
        detailKeys: ['catalogVersion'],
      },
    ],
    metrics: [
      { key: 'site.state', title: 'Стан сайту' },
      { key: 'site.switches', title: 'Вимикачі' },
    ],
  },
  {
    domain: 'spend',
    title: 'Витрати',
    ownerWave: 'SPEC-13b',
    alarms: [
      {
        source: 'spend',
        code: 'cloudflare-50',
        level: 'log',
        meaning: 'Витрати Cloudflare (нижня межа) — половина стелі місяця.',
        action: 'Стежити за витратами.',
        detailKeys: ['percent', 'period'],
      },
      {
        source: 'spend',
        code: 'cloudflare-80',
        level: 'page',
        meaning: 'Витрати Cloudflare (нижня межа) — 80 % стелі місяця.',
        action: 'Перевірити рахунок Cloudflare; вирішити, чи піднімати стелю.',
        detailKeys: ['percent', 'period'],
      },
      {
        source: 'spend',
        code: 'server-50',
        level: 'log',
        meaning: 'Витрати на сервер — половина стелі місяця.',
        action: 'Стежити за витратами.',
        detailKeys: ['percent', 'period'],
      },
      {
        source: 'spend',
        code: 'server-80',
        level: 'page',
        meaning: 'Витрати на сервер — 80 % стелі місяця.',
        action: 'Перевірити розмір вузла; повернути нічний розмір, якщо він зайвий.',
        detailKeys: ['percent', 'period'],
      },
    ],
    metrics: [{ key: 'spend.rows', title: 'Витрати платних служб' }],
  },
  {
    domain: 'streamers',
    title: 'Стримери',
    ownerWave: 'SPEC-27',
    alarms: [
      {
        source: 'streamers',
        code: 'streamers/application-mail-failed',
        level: 'page',
        meaning: 'Лист із пасом стримера не надіслано.',
        action: 'Відкрити заявку на панелі: там причина, готовий текст для ручного надсилання й кнопка повтору.',
        detailKeys: ['reason'],
      },
      {
        source: 'streamers',
        code: 'streamers/application-notice-lost',
        level: 'page',
        meaning: 'Telegram не відповів на повідомлення про заявку стримера - воно могло не дійти.',
        action: 'Переглянути нові заявки на панелі, вкладка «Стримери».',
        detailKeys: [],
      },
      {
        source: 'streamers',
        code: 'streamers/applications-tick-failed',
        level: 'log',
        meaning: 'Обробка заявок стримерів впала; сервер повторить її сам.',
        action: CHECK_LOG,
        detailKeys: ['pgCode'],
      },
    ],
    metrics: [],
  },
  {
    domain: 'telegram',
    title: 'Telegram',
    ownerWave: 'SPEC-13b',
    alarms: [
      {
        source: 'ops',
        code: 'telegram-delivery-failed',
        level: 'log',
        meaning: 'Повідомлення в Telegram не доставлено після всіх спроб.',
        action: 'Перевірити токен бота й id чату; подивитися тривогу в моніторингу.',
        detailKeys: ['status'],
      },
      {
        source: 'ops',
        code: 'telegram-not-configured',
        level: 'log',
        meaning: 'Telegram не налаштовано — тривоги лише в журнал і моніторинг.',
        action: 'Задати токен бота й id чату (справа власника).',
        detailKeys: ['reason'],
      },
    ],
    metrics: [
      { key: 'telegram.sink', title: 'Стан Telegram' },
      { key: 'telegram.lastHeartbeat', title: 'Останнє «усе гаразд»' },
    ],
  },
  {
    domain: 'toasts',
    title: 'Тости',
    ownerWave: 'SPEC-18',
    reserved: true,
    alarms: [],
    metrics: [{ key: 'toasts.sent', title: 'Тости', pendingNote: 'SPEC-18' }],
  },
];

const DETAIL_KEY = /^[a-zA-Z]{1,32}$/;
const CYRILLIC = /[Ѐ-ӿ]/;

/** `source/code` as an alarm kind; `live` and `site` already carry the domain in `code`. */
export function kindOf(a: { source: string; code: string }): string {
  return a.code.startsWith(`${a.source}/`) ? a.code : `${a.source}/${a.code}`;
}

/**
 * Static check (AC-24): sorted by domain, one row per domain, every kind once across the registry,
 * non-empty Ukrainian `meaning` / `action`, detail keys `[a-zA-Z]{1,32}`, reserved rows name their wave.
 */
export function assertOpsRegistry(rows: readonly OpsDomainRow[]): void {
  assertRegistry('ops', rows, (r) => r.domain);
  const kinds = new Set<string>();
  for (const row of rows) {
    if (row.ownerWave.trim() === '' || row.title.trim() === '') throw new Error(`registry ops: row ${row.domain} title or ownerWave empty`);
    for (const a of row.alarms) {
      const kind = `${a.source}\u0000${a.code}`;
      if (kinds.has(kind)) throw new Error(`registry ops: kind ${kindOf(a)} duplicate`);
      kinds.add(kind);
      for (const text of [a.meaning, a.action]) {
        if (text.trim() === '' || !CYRILLIC.test(text)) throw new Error(`registry ops: kind ${kindOf(a)} text empty or not Ukrainian`);
      }
      for (const k of a.detailKeys) if (!DETAIL_KEY.test(k)) throw new Error(`registry ops: kind ${kindOf(a)} detail key ${k} invalid`);
    }
    const metricKeys = new Set<string>();
    for (const m of row.metrics) {
      if (metricKeys.has(m.key)) throw new Error(`registry ops: metric ${m.key} duplicate`);
      metricKeys.add(m.key);
      if (row.reserved && !m.pendingNote) throw new Error(`registry ops: reserved row ${row.domain} metric ${m.key} has no pendingNote`);
    }
  }
}

assertOpsRegistry(opsRegistry);

/**
 * Тривоги `page`, що о нічній порі мають дійти до власника (SPEC-22a AC-12): повний перелік таблиці «що будить».
 * Сканер реєстру падає, якщо елемент відсутній у реєстрі чи не `page`. Тости сезону (`mod/toasts_spend_*`) не входять.
 */
export const NIGHT_PAGE_KINDS: readonly { source: string; code: string }[] = [
  { source: 'edge', code: 'origin-down' },
  { source: 'scheduler', code: 'lag' },
  { source: 'scheduler', code: 'lease_unreachable' },
  { source: 'clock', code: 'edge-divergence' },
  { source: 'payments', code: 'payments/autopause-long' },
  { source: 'payments', code: 'payments/refund-due' },
  { source: 'payments', code: 'payments/refund-overdue' },
  { source: 'payments', code: 'payments/webhook-signature-burst' },
  { source: 'payments', code: 'payments/unknown-order' },
  { source: 'payments', code: 'payments/card-testing' },
  { source: 'presence', code: 'presence/downtime' },
  { source: 'live', code: 'live/statuses-stale' },
  { source: 'live', code: 'live/quota-80' },
  { source: 'mod', code: 'spend_80' },
  { source: 'mail', code: 'mail/ceiling-80' },
  { source: 'chat', code: 'chat/unavailable' },
  { source: 'realtime', code: 'realtime/unavailable' },
];

const byKind = new Map<string, { domain: OpsDomainRow; alarm: OpsAlarmRow }>(
  opsRegistry.flatMap((domain) => domain.alarms.map((alarm) => [`${alarm.source}\u0000${alarm.code}`, { domain, alarm }] as const)),
);

/** The registry row of a raised kind; `undefined` → domain «невідомо» (AC-27). */
export function findKind(source: string, code: string): { domain: OpsDomainRow; alarm: OpsAlarmRow } | undefined {
  return byKind.get(`${source}\u0000${code}`);
}
