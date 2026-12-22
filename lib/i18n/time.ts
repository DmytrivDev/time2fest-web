/**
 * Форматування часу для людини (EXPERIENCE «Час і відлік»): головне — місцевий час гостя
 * («03:00 за вашим часом»), дата лише якщо інший день, 12/24 год за мовою; UTC — тільки для підказки.
 * Усі функції чисті: «зараз» і пояс передаються аргументами.
 */
import type { ISO, Ms } from '@/lib/data/types';
import { IS_DEMO_BUILD } from '@/lib/env';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from './siteLocale';

export type Locale = 'uk' | (string & {});

const PHRASES: Record<string, { yourTime: string; midnightWas: string }> = {
  uk: { yourTime: 'за вашим часом', midnightWas: 'північ була' },
  en: { yourTime: 'your time', midnightWas: 'midnight was' },
  es: { yourTime: 'a tu hora', midnightWas: 'la medianoche fue' },
  fr: { yourTime: 'à ton heure', midnightWas: 'minuit a eu lieu' },
};
const phrase = (locale: Locale) => PHRASES[locale] ?? PHRASES.uk!;

/**
 * Мова, якою форматується час, коли її не передано аргументом. Сайт ефіру — українською; мовне дерево
 * (`app/[locale]`) ставить мову сторінки один раз, у своєму провайдері (у браузері сторінка має одну мову).
 */
let defaultLocale: Locale = SITE_LOCALE;
export function setDefaultTimeLocale(locale: Locale): void {
  defaultLocale = locale;
}
export function defaultTimeLocale(): Locale {
  return defaultLocale;
}

/**
 * Кеш `Intl.DateTimeFormat`: створення форматера дороге (сотні мікросекунд), а час на сторінці форматується
 * щосекунди в мапі, картках і чаті — без кешу це блокувало головний потік і «пригальмовувало» анімації (2026-10-31).
 */
const formatters = new Map<string, Intl.DateTimeFormat>();
function dtf(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, f);
  }
  return f;
}

let viewerZone: string | null = null;
/**
 * Передстартовий сайт: до гідратації час форматується за UTC — так само, як у статичному HTML (і на машині збирання, і
 * в браузері), щоб розмітка збіглася; після гідратації — за поясом відвідувача (`components/prelaunch/SiteProvider`).
 * Сайт свята вмикає те саме в `useNow` (`lib/time/TimeProvider`) — лише на час статичного рендеру й гідратації компонента
 * (помилка #418 на Vercel, де HTML збирається в UTC, 2026-12-07).
 */
let holdUtc = false;
export function holdViewerTimeZoneUtc(on: boolean): void {
  holdUtc = on;
}

/**
 * Сайт свята: поки пояс глядача невідомий (статичний HTML і гідратація — `holdUtc`), час «за твоїм часом» не показуємо
 * взагалі — замість нього заповнювач тієї ж ширини, без стрибка (дефект 2026-12-22: Японія на телефоні — «північ о 15:00
 * за твоїм часом» за UTC замість 17:00). Передстартовий сайт пише в ці миті «за UTC» (`lib/prelaunch/utcWording`), демо — як було.
 */
export const VIEWER_TIME_PLACEHOLDER = '––:––';
export function viewerTimePending(): boolean {
  return FULL_SITE_BUILD && holdUtc;
}
/**
 * Пояс, обраний людиною (кабінет → «Налаштування» → «Країна й часовий пояс»): над поясом пристрою, з назвою міста для
 * підпису «за твоїм часом (Варшава)». Ставить його провайдер сторінки (передстартовий сайт —
 * `components/prelaunch/SiteProvider`), як і формат годин; повний сайт — `lib/time/deviceSettings` у `TimeProvider`.
 */
export interface ViewerZoneChoice {
  /** Назва IANA (`Etc/GMT-1`, `Asia/Kathmandu`). */
  timeZone: string;
  /** Місто поясу мовою сторінки. */
  label: string;
}
let viewerChoice: ViewerZoneChoice | null = null;
export function setViewerZoneChoice(choice: ViewerZoneChoice | null): void {
  viewerChoice = choice;
}
export function viewerZoneChoice(): ViewerZoneChoice | null {
  return viewerChoice;
}

export function viewerTimeZone(): string {
  if (holdUtc) return 'UTC';
  if (viewerChoice) return viewerChoice.timeZone;
  if (viewerZone) return viewerZone;
  try {
    viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    viewerZone = 'UTC';
  }
  return viewerZone;
}

/** Застарілі назви поясів IANA, які ще повертають деякі системи (напр. `Europe/Kiev`), → сучасні (правка власника 2026-10-31). */
const ZONE_RENAMES: Record<string, string> = {
  Kiev: 'Kyiv',
  Calcutta: 'Kolkata',
  Saigon: 'Ho Chi Minh',
  Rangoon: 'Yangon',
  Katmandu: 'Kathmandu',
  Godthab: 'Nuuk',
};

/** Місто поясу гостя для підпису «за вашим часом (Kyiv)»: остання частина назви IANA, сучасне написання. */
export function viewerZoneLabel(zone: string = viewerTimeZone()): string {
  if (viewerChoice && zone === viewerChoice.timeZone) return viewerChoice.label;
  const city = zone.split('/').pop()?.replace(/_/g, ' ') ?? '';
  return ZONE_RENAMES[city] ?? city;
}

/** Зсув поясу `timeZone` від UTC (хв) у мить `ms`; невідомий пояс — зсув пристрою. */
export function zoneOffsetMinutes(ms: Ms, timeZone: string): number {
  try {
    const name = dtf('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(ms)
      .find((p) => p.type === 'timeZoneName')?.value;
    if (name === 'GMT') return 0;
    const m = name ? /GMT([+-])(\d{2}):(\d{2})/.exec(name) : null;
    if (m) {
      const v = Number(m[2]) * 60 + Number(m[3]);
      return m[1] === '-' ? -v : v;
    }
  } catch {
    // ігноруємо — нижче зсув пристрою
  }
  return -new Date(ms).getTimezoneOffset();
}

function toMs(v: ISO | Ms): Ms {
  return typeof v === 'number' ? v : Date.parse(v);
}

function dayKey(ms: Ms, timeZone: string): string {
  return dtf('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

/**
 * Формат годин, обраний людиною (кабінет → «Налаштування» → «Формат часу»): `true` — 12 год, `false` — 24 год, `null` —
 * за мовою. Ставить його один раз на рендер провайдер сторінки (передстартовий сайт — `components/prelaunch/SiteProvider`),
 * як і мову; повний сайт — `lib/time/deviceSettings` у `TimeProvider`; демо — не ставить.
 */
// Демо англійською — 24 год, як і досі: ширина часу в картках і мапі не змінюється. Повний сайт іншими мовами (SPEC-25) —
// так само 24 год за замовчуванням, як і передстартовий сайт (`stores/account.ts`: `hour12: false`); українська — за мовою (24 год).
const HOUR12_DEFAULT: boolean | null = IS_DEMO_BUILD || SITE_LOCALE !== 'uk' ? false : null;
let hour12Pref: boolean | null = HOUR12_DEFAULT;
export function setTimeHour12(on: boolean | null): void {
  hour12Pref = on;
}
/**
 * Чинний формат годин. Повний сайт ставить формат з кабінету (`lib/time/deviceSettings`), а сегменти сторінки гідратуються
 * окремо: поки компонент гідратується (`holdUtc`, як і пояс), — типовий формат, як у статичному HTML.
 */
export function timeHour12(): boolean | null {
  return holdUtc && FULL_SITE_BUILD ? HOUR12_DEFAULT : hour12Pref;
}

/** Годину й хвилини у форматі мови: «03:00» (uk, 24 год) або «3:00 AM» (en-US, 12 год); обраний формат — над мовою. */
export function formatClock(utc: ISO | Ms, opts: { locale?: Locale; timeZone?: string } = {}): string {
  // Час глядача (пояс не передано), а пояс ще невідомий — заповнювач; явний пояс (місцевий час, UTC) — як завжди.
  if (opts.timeZone === undefined && viewerTimePending()) return VIEWER_TIME_PLACEHOLDER;
  const locale = opts.locale ?? defaultLocale;
  const timeZone = opts.timeZone ?? viewerTimeZone();
  const pref = timeHour12();
  if (pref !== null) {
    // «22:00» навіть англійською; «10:00 PM» навіть українською.
    return dtf(locale, {
      hour: pref ? 'numeric' : '2-digit',
      minute: '2-digit',
      hourCycle: pref ? 'h12' : 'h23',
      timeZone,
    }).format(toMs(utc));
  }
  const probe = dtf(locale, { hour: 'numeric', timeZone }).resolvedOptions();
  const h12 = probe.hourCycle === 'h11' || probe.hourCycle === 'h12';
  return dtf(locale, {
    hour: h12 ? 'numeric' : '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(toMs(utc));
}

export interface ViewerTime {
  /** «03:00» / «3:00 AM». */
  time: string;
  /** «1 січня», якщо день півночі відрізняється від сьогоднішнього дня гостя; інакше `null`. */
  date: string | null;
  sameDay: boolean;
  /** «03:00 за вашим часом» або «1 січня, 03:00 за вашим часом». */
  text: string;
  /** Підказка: «00:00 UTC». */
  utcHint: string;
}

export function formatTimeForViewer(
  utc: ISO | Ms,
  opts: { now: Ms; locale?: Locale; timeZone?: string },
): ViewerTime {
  const locale = opts.locale ?? defaultLocale;
  const ms = toMs(utc);
  if (opts.timeZone === undefined && viewerTimePending()) {
    // День теж за поясом глядача — поки він невідомий, без дати.
    const time = VIEWER_TIME_PLACEHOLDER;
    return { time, date: null, sameDay: true, text: `${time} ${phrase(locale).yourTime}`, utcHint: formatUtcHint(ms) };
  }
  const timeZone = opts.timeZone ?? viewerTimeZone();
  const time = formatClock(ms, { locale, timeZone });
  const sameDay = dayKey(ms, timeZone) === dayKey(opts.now, timeZone);
  const date = sameDay
    ? null
    : dtf(locale, { day: 'numeric', month: 'long', timeZone }).format(ms);
  const p = phrase(locale);
  return {
    time,
    date,
    sameDay,
    text: date ? `${date}, ${time} ${p.yourTime}` : `${time} ${p.yourTime}`,
    utcHint: formatUtcHint(ms),
  };
}

/**
 * «31 грудня» за поясом глядача (дата півночі, кінець оцінювання). Сайт свята, поки пояс невідомий (`viewerTimePending`) і
 * пояс не передано, — не дата за UTC, а порожнє місце тієї самої ширини (цифрові пропуски на місці знаків), щоб нічого не
 * стрибало, коли з’явиться справжня дата.
 */
export function formatViewerDate(
  utc: ISO | Ms,
  opts: { locale?: string; timeZone?: string; format?: Intl.DateTimeFormatOptions } = {},
): string {
  const locale = opts.locale ?? defaultLocale;
  const format = opts.format ?? { day: 'numeric', month: 'long' };
  const ms = toMs(utc);
  if (opts.timeZone === undefined && viewerTimePending()) {
    return dtf(locale, { ...format, timeZone: 'UTC' }).format(ms).replace(/\S/g, VIEWER_DATE_BLANK);
  }
  return dtf(locale, { ...format, timeZone: opts.timeZone ?? viewerTimeZone() }).format(ms);
}
/** Знак-заповнювач дати (U+2007, цифровий пропуск): місце зарезервоване, нічого не видно. */
export const VIEWER_DATE_BLANK = '\u2007';

/** «00:00 UTC» — лише для підказки (картка поясу). */
export function formatUtcHint(utc: ISO | Ms): string {
  const d = new Date(toMs(utc));
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

/** «38 хв тому» (`Intl.RelativeTimeFormat`, короткий стиль); `elapsedMs ≥ 0`. */
export function formatAgo(elapsedMs: Ms, locale: Locale = defaultLocale): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { style: 'short', numeric: 'always' });
  const sec = Math.max(0, Math.floor(elapsedMs / 1_000));
  if (sec < 60) return rtf.format(-sec, 'second');
  const min = Math.floor(sec / 60);
  if (min < 60) return rtf.format(-min, 'minute');
  return rtf.format(-Math.floor(min / 60), 'hour');
}

/** «північ була 38 хв тому». */
export function formatMidnightAgo(elapsedMs: Ms, locale: Locale = defaultLocale): string {
  return `${phrase(locale).midnightWas} ${formatAgo(elapsedMs, locale)}`;
}

/** Секунди відліку: округлення вгору, щоб «00:00:00» настало рівно опівночі. */
function ceilSec(ms: Ms): number {
  return Math.max(0, Math.ceil(ms / 1_000));
}

/**
 * Відлік понад добу з днями — «29:23:59:59» (дні без нуля попереду, без літери; рішення власника 2026-11-18) замість
 * «1034:35:36». З 2026-12-22 (SPEC-22b) — в усіх збірках: повний сайт стає головним до свята, коли до півночі ще дні.
 * Менше доби — як і досі: «23:59:59».
 */
export const COUNTDOWN_DAYS = true;

/** Відлік до півночі «00:22:15» (години, хвилини, секунди); з `days` і понад добу — «29:23:59:59». */
export function formatCountdown(ms: Ms, days: boolean = COUNTDOWN_DAYS): string {
  const s = ceilSec(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  const d = days ? Math.floor(s / 86_400) : 0;
  const h = Math.floor((s - d * 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  return d > 0 ? `${d}:${p(h)}:${p(m)}:${p(s % 60)}` : `${p(h)}:${p(m)}:${p(s % 60)}`;
}

/** Скорочення «дні / години / хвилини» для коротких тривалостей (ті самі, що в `countdownSpoken` і `ago` у messages). */
const DURATION_UNITS: Record<string, readonly [string, string, string]> = {
  uk: ['дн.', 'год', 'хв'],
  en: ['d', 'h', 'min'],
  es: ['d', 'h', 'min'],
  fr: ['j', 'h', 'min'],
};

/**
 * «54 хв», «2 год 54 хв», «1 год» — скільки лишилось (округлення вгору до хвилини). Від доби й більше — дні та години
 * («29 дн. 0 год»): хвилини там зайві («696 год 57 хв» не читається).
 */
export function formatDurationShort(ms: Ms, locale: Locale = defaultLocale): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  const [dd, hh, mm] = DURATION_UNITS[locale] ?? (['d', 'h', 'min'] as const);
  if (min >= 24 * 60) {
    // Повні години, що лишились (вниз), — як у відліку; хвилини не показуємо.
    const h = Math.floor(min / 60);
    return `${Math.floor(h / 24)} ${dd} ${h % 24} ${hh}`;
  }
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} ${mm}`;
  return m ? `${h} ${hh} ${m} ${mm}` : `${h} ${hh}`;
}

/** Короткий відлік переходу «0:59» / «1:00» (хвилини без нуля попереду). */
export function formatShortCountdown(ms: Ms): string {
  const s = ceilSec(ms);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** «UTC+5:45» — зсув поясу для підпису в картці поясу. */
export function utcLabel(offsetMinutes: number): string {
  const a = Math.abs(offsetMinutes);
  const h = Math.floor(a / 60);
  const m = a % 60;
  const sign = offsetMinutes < 0 ? '−' : '+';
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}
