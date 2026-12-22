/**
 * Набір країни для сторінки країни повного сайту (SPEC-22b паритет з time2fest.com, `components/prelaunch/CountryPage.tsx`):
 * розповідь неосновного поясу/регіону (`ISO@пояс`) і фото одиниці з підписом і автором. Рахується на сервері під час
 * збирання (сторінка передає результат пропом), тож `media.json` і розповіді інших мов не йдуть у браузер. Джерела ті
 * самі, що пише щоденний конвеєр наборів: `data/prelaunch/content/<мова>.json` (через `siteData`) і `data/prelaunch/media.json`.
 */
import mediaJson from '@/data/prelaunch/media.json';
import type { Locale } from '@/i18n/locales';
import type { CountryPageModel } from '@/lib/pages/countryPages';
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
}

/** `alt` мовою сторінки (як `mediaAlt` передстарту). */
function altOf(item: MediaItem, locale: Locale, fallback: string): string {
  const alt = item.alt;
  if (!alt) return fallback;
  return typeof alt === 'string' ? alt : (alt[locale] ?? alt.en ?? fallback);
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
  const story = mainZone ? undefined : siteData(locale, iso).stories[unitKey(iso, page.zoneId, unitRegion)];
  const item = MEDIA[`country:${page.unitKey}`] ?? (mainZone ? MEDIA[`country:${iso}`] : undefined);
  return {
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
