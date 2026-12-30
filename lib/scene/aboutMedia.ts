/**
 * Картинки, назви міст і країн для сторінки «Про нас» (`/about/`). Викликати з серверного компонента: у
 * браузер ідуть лише готові адреси й кілька рядків, а не весь список сцен.
 */
import { getData } from '@/lib/data/load';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { sceneFile } from '@/lib/prelaunch/kits';
import { siteData } from '@/lib/prelaunch/siteData';
import { sceneImage } from './sceneImage';

const SCENES = {
  sydney: ['AU', 'utc+1100'],
  tokyo: ['JP', 'utc+0900'],
  dubai: ['AE', 'utc+0400'],
  kyiv: ['UA', 'utc+0200'],
  london: ['GB', 'utc+0000'],
} as const;
const CITIES = ['kiritimati', 'sydney', 'tokyo', 'dubai', 'kyiv', 'london', 'rio-de-janeiro', 'new-york'] as const;
const COUNTRIES = ['BR', 'AU', 'GB', 'JP'] as const;

export type AboutScene = keyof typeof SCENES;
export type AboutCity = (typeof CITIES)[number];
export interface AboutMedia {
  scenes: Record<AboutScene, { src: string; srcSet?: string }>;
  cities: Record<AboutCity, string>;
  countries: { iso: string; name: string }[];
}

export function aboutMedia(): AboutMedia {
  const data = getData();
  const names = siteData(SITE_LOCALE).names;
  const scenes = Object.fromEntries(
    Object.entries(SCENES).map(([key, [iso, zone]]) => {
      const file = sceneFile(iso, zone, true);
      if (!file) throw new Error(`about: no scene for ${iso}`);
      const { src, srcSet } = sceneImage(file, '');
      return [key, { src, ...(srcSet ? { srcSet } : {}) }];
    }),
  ) as AboutMedia['scenes'];
  return {
    scenes,
    cities: Object.fromEntries(CITIES.map((id) => [id, names?.cities[id] ?? data.citiesById.get(id)?.name.uk ?? id])) as AboutMedia['cities'],
    countries: COUNTRIES.map((iso) => ({ iso, name: names?.countries[iso] ?? data.countriesByIso.get(iso)?.name.uk ?? iso })),
  };
}
