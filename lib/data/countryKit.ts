/**
 * Набір країни для сторінки країни повного сайту (SPEC-22b паритет з time2fest.com, `components/prelaunch/CountryPage.tsx`):
 * розповідь неосновного поясу/регіону (`ISO@пояс`) і фото одиниці з підписом і автором. Рахується на сервері під час
 * збирання (сторінка передає результат пропом), тож `media.json` і розповіді інших мов не йдуть у браузер. Джерела ті
 * самі, що пише щоденний конвеєр наборів: `data/prelaunch/content/<мова>.json` (через `siteData`) і `data/prelaunch/media.json`.
 */
import mediaJson from '@/data/prelaunch/media.json';
import type { Locale } from '@/i18n/locales';
import type { ExpectedKind } from '@/components/map/mapPrefest';
import { getData } from '@/lib/data/load';
import { countryPagesOf, pageInOf, pageOfZone, type CountryPageModel } from '@/lib/pages/countryPages';
import { expectedKinds } from '@/lib/prelaunch/broadcastStatus';
import { unitKey } from '@/lib/prelaunch/kits';
import { siteData } from '@/lib/prelaunch/siteData';
import type { HowTo } from './types';

interface MediaItem {
  src: string;
  alt?: string | Record<string, string>;
  author?: string;
  license?: string;
  position?: { x: number; y: number };
}

const MEDIA = (mediaJson as { items: Record<string, MediaItem> }).items;

export type KitPhoto = NonNullable<HowTo['gallery']>[number] & { position?: { x: number; y: number } };

export interface CountryKit {
  /** Розповідь поясу чи регіону (лише неосновна сторінка з власним набором); блок «Як святкувати» — під назвою сторінки. */
  zoneStory?: { title: string; text: string; traditions: HowTo['traditions'] };
  /** Фото одиниці (пояс; для основної сторінки — і країни); чужого міста не показуємо. */
  photo?: KitPhoto;
  /** Фото інших країн того ж поясу за ISO - обкладинки «Ще о … · інші країни поясу» для країн без трансляції. */
  zonePhotos: Readonly<Record<string, { src: string; position?: { x: number; y: number } }>>;
  /** Форма «у країні» мовою сторінки (`content/prelaunch/in-country.json`) — заголовок «Новий рік у Японії». */
  countryIn?: string;
  /** Неосновна сторінка: форма «у регіоні/місті» (`regions.json` / `zone-in.json`) — власний заголовок сторінки. */
  pageIn?: string;
  /** Що очікується («Трансляції - очікуються», `broadcastStatus`): лише сторінка головного міста поясу, як на передстарті. */
  expectedKinds: readonly ExpectedKind[];
}

type Translate = (key: 'title' | 'titleIn', values: Record<string, string>) => string;

/**
 * Заголовок сторінки країни, як на time2fest.com (`CountryPage`, рішення власника 2026-11-19): видимий — «Новий рік у
 * Японії» (неосновна сторінка — «Новий рік у <регіоні/місті>»), H1 — той самий; без форми «у …» — заголовок країни, а
 * в H1 ще й назва сторінки. `t` — простір `prelaunch.country`, `season` — `SEASON_VALUES`.
 */
export function countryHeading(
  t: Translate,
  kit: Pick<CountryKit, 'countryIn' | 'pageIn'>,
  opts: { main: boolean; countryName: string; pageTitle: string; season: Record<string, string> },
): { heading: string; h1: string } {
  const countryHeading = kit.countryIn
    ? t('titleIn', { ...opts.season, inCountry: kit.countryIn })
    : t('title', { ...opts.season, country: opts.countryName });
  const pageIn = opts.main ? undefined : kit.pageIn;
  const heading = opts.main ? countryHeading : pageIn ? t('titleIn', { ...opts.season, inCountry: pageIn }) : countryHeading;
  return { heading, h1: opts.main || pageIn ? heading : `${heading} · ${opts.pageTitle}` };
}

/** `alt` мовою сторінки (як `mediaAlt` передстарту). */
function altOf(item: MediaItem, locale: Locale, fallback: string): string {
  const alt = item.alt;
  if (!alt) return fallback;
  return typeof alt === 'string' ? alt : (alt[locale] ?? alt.en ?? fallback);
}

/** Фото одиниці сторінки: пояс (регіон), для основної сторінки - і країни. */
const unitPhoto = (iso: string, page: CountryPageModel): MediaItem | undefined =>
  MEDIA[`country:${page.unitKey}`] ?? (page.main ? MEDIA[`country:${iso}`] : undefined);

/** Фото інших країн поясу: фото їхньої сторінки в цьому поясі; одиниця без фото - фото країни. */
function zonePhotos(zoneId: string, exceptIso: string): CountryKit['zonePhotos'] {
  const data = getData();
  const out: Record<string, { src: string; position?: { x: number; y: number } }> = {};
  for (const c of data.countries) {
    if (c.iso === exceptIso || !c.zoneIds.includes(zoneId)) continue;
    const page = pageOfZone(countryPagesOf(data, c), zoneId);
    const item = (page && unitPhoto(c.iso, page)) ?? MEDIA[`country:${c.iso}`];
    if (item) out[c.iso] = { src: item.src, ...(item.position ? { position: item.position } : {}) };
  }
  return out;
}

/**
 * Набір сторінки `page` країни `iso` мовою `locale`. `pageTitle` — назва сторінки (місто поясу чи регіон), `countryName` —
 * назва країни (запасний `alt` фото).
 */
export function countryKit(
  iso: string,
  page: CountryPageModel,
  locale: Locale,
  pageTitle: string,
  countryName: string,
): CountryKit {
  const mainZone = page.main;
  // Перший регіон поясу — одиниця поясу `ISO@пояс` (як `unitRegion` у `CountryPage` передстарту).
  const unitRegion = mainZone || page.zoneMain ? undefined : page.regionId;
  const site = siteData(locale, iso);
  const story = mainZone ? undefined : site.stories[unitKey(iso, page.zoneId, unitRegion)];
  const countryIn = site.names?.countriesIn?.[iso] ?? site.inCountryUk?.[iso];
  const pageIn = mainZone ? undefined : pageInOf(page, locale);
  const item = unitPhoto(iso, page);
  return {
    zonePhotos: zonePhotos(page.zoneId, iso),
    expectedKinds: page.zoneMain ? expectedKinds(iso, page.zoneId) : [],
    ...(countryIn ? { countryIn } : {}),
    ...(pageIn ? { pageIn } : {}),
    ...(story
      ? {
          zoneStory: {
            title: pageTitle,
            text: story.text,
            traditions: story.traditions.map((x) => ({ ...x, iconId: x.iconId ?? 'fireworks' })),
          },
        }
      : {}),
    ...(item
      ? {
          photo: {
            src: item.src,
            alt: altOf(item, locale, countryName),
            author: item.author ?? '',
            license: item.license ?? '',
            ...(item.position ? { position: item.position } : {}),
          },
        }
      : {}),
  };
}

/**
 * Стан сторінки країни «як на time2fest.com» (повний сайт): північ країни ще попереду і або свято ще не почалось (до
 * першої півночі сезону; час ще невідомий — `minute` 0, статичний HTML), або в країни немає жодної трансляції. Тоді —
 * крихти, ряд дій `CountryActions` і «Трансляції - очікуються» (`ExpectedCards`); інакше — живі картки трансляцій.
 */
export function prefestCountryState(a: { minute: number; firstMidnightMs: number; after: boolean; streams: number }): {
  /** Показувати блоки time2fest.com замість живих карток трансляцій. */
  on: boolean;
  /** Свято ще не почалось (до першої півночі сезону). */
  beforeFest: boolean;
} {
  const beforeFest = a.minute < a.firstMidnightMs;
  return { on: !a.after && (beforeFest || a.streams === 0), beforeFest };
}
