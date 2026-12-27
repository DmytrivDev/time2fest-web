/**
 * Назва трансляції мовою сторінки (SPEC-25 AC-31, EC-6). Сервер і дані віддають лише `title.uk` («Лондон · Еббі-Роуд»);
 * на en/es/fr назва складається з перекладених міста й пам’ятки, а без перекладу пам’ятки — з міста й назви виду
 * («Лондон · Вебкамера»); українська назва з даних тут не показується ніколи. Українська збірка й демо (його назви
 * перекладено ще в даних, `lib/data/demoLocale`) віддають `title.uk` без змін. Результат — звичайний текст.
 */
import scheduleJson from '@/data/schedule.json';
import { SITE_SOURCES } from '@/lib/data/localeSources';
import type { LocaleSources } from '@/lib/data/demoLocale';
import type { ScheduleFile, StreamSource } from '@/lib/data/types';
import { IS_DEMO_BUILD } from '@/lib/env';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import type { Locale } from '@/i18n/locales';

export type StreamKind = StreamSource['kind'];

/** `city` — місто поза розкладом (сервер, SPEC-21b): назву чотирма мовами віддає сервер. */
type TitledSource = Pick<StreamSource, 'title' | 'kind' | 'city'>;

export type StreamTitleDict = {
  /** Українська назва міста → назва мовою сторінки. */
  cities: Record<string, string>;
  /** Українська назва пам’ятки → назва мовою сторінки. */
  landmarks: Record<string, string>;
  /** Назва виду трансляції мовою сторінки. */
  kinds: Record<StreamKind, string>;
};

/** Як `liveCards.eventCard.type.{main,webcam,tv}` у словниках (звіряє `tests/unit/live/stream-title.test.ts`). */
export const STREAM_KIND_LABELS: Record<Locale, Record<StreamKind, string>> = {
  uk: { main: 'Головне святкування', webcam: 'Вебкамера', tv: 'Телетрансляція' },
  en: { main: 'Main celebration', webcam: 'Webcam', tv: 'TV broadcast' },
  es: { main: 'Celebración principal', webcam: 'Webcam', tv: 'Emisión de televisión' },
  fr: { main: 'Célébration principale', webcam: 'Webcam', tv: 'Diffusion télé' },
};

/**
 * Хвіст назви, коли місця не знаємо: не назва каналу, а що там (власник, 27.12.2026: «не канал, а що саме транслюється»).
 * Українською їх ставить `withCity`, іншими мовами - за українським ключем, з номером, якщо таких у місті кілька.
 */
export const STREAM_TITLE_LABELS: Record<Locale, Record<StreamKind, string>> = {
  uk: { ...STREAM_KIND_LABELS.uk, tv: 'Новорічний ефір' },
  en: { ...STREAM_KIND_LABELS.en, tv: 'New Year broadcast' },
  es: { ...STREAM_KIND_LABELS.es, tv: 'Emisión de Año Nuevo' },
  fr: { ...STREAM_KIND_LABELS.fr, tv: 'Émission du Nouvel An' },
};
const NUMBERED = /^(.+?)(?: (\d+))?$/;
const KIND_OF = new Map(Object.entries(STREAM_TITLE_LABELS.uk).map(([kind, label]) => [label, kind as StreamKind]));

const SEPARATOR = ' · ';

/** Після « · » назва стоїть без артикля й з великої: «les Champs-Élysées» зі словника речень → «Champs-Élysées». */
const bare = (name: string): string => name.replace(/^(?:the|les|le|la|el|los|las) |^l['’]/, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase());

/** Словник назв за українськими ключами: міста розкладу + пам’ятки (словники, назви демо-трансляцій). */
export function buildStreamTitleDict(schedule: ScheduleFile, src: LocaleSources, kinds: StreamTitleDict['kinds']): StreamTitleDict {
  const cities: Record<string, string> = {};
  const landmarks: Record<string, string> = {};
  // Назви демо-трансляцій «Місто · Пам’ятка» дають ще й переклад обох частин (нижчий пріоритет за словники пам’яток).
  for (const [uk, own] of Object.entries(src.demo.streams)) {
    const ukParts = uk.split(SEPARATOR);
    const ownParts = own.split(SEPARATOR);
    if (ukParts.length !== 2 || ownParts.length !== 2) continue;
    landmarks[ukParts[1]!] = ownParts[1]!;
  }
  Object.assign(landmarks, src.names.places, src.demo.landmarks);
  for (const [uk, own] of Object.entries(landmarks)) landmarks[uk] = bare(own);
  for (const z of schedule.zones)
    for (const c of z.countries)
      for (const ci of c.cities) {
        const own = src.names.cities[ci.id];
        if (own) cities[ci.name.uk] = own;
      }
  return { cities, landmarks, kinds };
}

const CYRILLIC = /\p{Script=Cyrillic}/u;

/**
 * Чиста: `<місто> · <пам’ятка>`; власна назва латинкою (канал, камера: «Boston Harbor») — як є, без перекладу; української
 * пам’ятки без перекладу не показуємо — `<місто> · <вид>`; міста немає — лише вид.
 */
export function localStreamTitle(source: TitledSource, locale: Locale, dict: StreamTitleDict): string {
  if (locale === 'uk') return source.title.uk;
  const [cityUk, ...rest] = source.title.uk.split(SEPARATOR);
  const city = source.city?.name[locale] ?? dict.cities[cityUk ?? ''];
  const own = rest.join(SEPARATOR);
  if (!city && !CYRILLIC.test(source.title.uk)) return source.title.uk || dict.kinds[source.kind];
  const [, label = '', number] = NUMBERED.exec(own) ?? [];
  const kind = KIND_OF.get(label);
  if (kind) return [city, `${dict.kinds[kind]}${number ? ` ${number}` : ''}`].filter(Boolean).join(SEPARATOR);
  const landmark = own ? (dict.landmarks[own] ?? (CYRILLIC.test(own) ? undefined : own)) : undefined;
  const tail = landmark ?? dict.kinds[source.kind];
  return city ? `${city}${SEPARATOR}${tail}` : tail;
}

/** Власне місто трансляції (поза розкладом) мовою збірки; `undefined` — місто самої події. */
export function ownCityOf(source: Pick<StreamSource, 'city'> | null | undefined): string | undefined {
  return source?.city?.name[SITE_LOCALE];
}

let siteDict: StreamTitleDict | null = null;

/** Назва трансляції мовою збірки (для коду поза React і для компонентів). */
export function streamTitleOf(source: TitledSource): string {
  if (!SITE_SOURCES || IS_DEMO_BUILD || SITE_LOCALE === 'uk') return source.title.uk;
  siteDict ??= buildStreamTitleDict(scheduleJson as unknown as ScheduleFile, SITE_SOURCES, STREAM_TITLE_LABELS[SITE_LOCALE]);
  return localStreamTitle(source, SITE_LOCALE, siteDict);
}
