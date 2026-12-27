/**
 * Одиниці ігор мовою збірки. Лише для серверних сторінок `app/games/**` під час збирання: у браузер іде готовий список, а не
 * каталог. Рівні - `content/games/levels.json`.
 */
import continentsJson from '@/content/games/continents.json';
import levelsJson from '@/content/games/levels.json';
import countriesJson from '@/data/countries.json';
import namesEn from '@/data/prelaunch/names/en.json';
import namesEs from '@/data/prelaunch/names/es.json';
import namesFr from '@/data/prelaunch/names/fr.json';
import scheduleJson from '@/data/schedule.json';
import type { Locale } from '@/i18n/locales';
import { getData } from '@/lib/data/load';
import { countryPagesOf } from '@/lib/pages/countryPages';
import { SCENE_RASTER, sceneKey } from '@/lib/prelaunch/kits';
import { sceneUrl } from '@/lib/scene/sceneImage';
import { weatherKey } from '@/lib/weather/kinds';
import { LEVELS, type Continent, type GameUnit, type Level } from './types';

interface Names {
  countries: Record<string, string>;
  cities: Record<string, string>;
}
interface LevelsFile extends Record<Level, string[]> {
  sceneSkip: Record<string, string>;
  sceneCity: Record<string, Record<Locale, string>>;
}
const LEVELS_FILE = levelsJson as unknown as LevelsFile;

let ukNames: Names | undefined;
/** Українські назви - з самих файлів каталогу: `getData()` у збірці іншої мови віддає її назви. */
function uk(): Names {
  return (ukNames ??= {
    countries: Object.fromEntries((countriesJson as unknown as { countries: { iso: string; name: { uk: string } }[] }).countries.map((c) => [c.iso, c.name.uk])),
    cities: Object.fromEntries(
      (scheduleJson as unknown as { zones: { countries: { cities: { id: string; name: { uk: string } }[] }[] }[] }).zones.flatMap((z) =>
        z.countries.flatMap((c) => c.cities.map((t) => [t.id, t.name.uk])),
      ),
    ),
  });
}
const namesOf = (locale: Locale): Names => (locale === 'uk' ? uk() : ({ en: namesEn, es: namesEs, fr: namesFr }[locale] as unknown as Names));

const levelByKey = new Map(LEVELS.flatMap((l) => LEVELS_FILE[l].map((k) => [k, l] as const)));
const continentByIso = new Map(Object.entries(continentsJson.countries).flatMap(([c, list]) => list.split(' ').map((iso) => [iso, c as Continent] as const)));

/** Усі одиниці зі сценою й рівнем, у порядку приходу Нового року. */
export function gameUnits(locale: Locale): GameUnit[] {
  const data = getData();
  const names = namesOf(locale);
  const units: GameUnit[] = [];
  for (const country of data.countriesByIso.values()) {
    const pages = countryPagesOf(data, country);
    for (const page of pages) {
      const city = data.citiesById.get(page.cityIds[0] ?? '');
      const zone = data.zonesById.get(page.zoneId);
      // Головна сторінка поясу має сцену поясу, а не регіону (так само `CountryLive`).
      const art = sceneKey(country.iso, page.zoneId, page.main, page.main || page.zoneMain ? undefined : (page.regionId ?? undefined));
      const raster = art ? SCENE_RASTER[art] : undefined;
      const key = page.unitKey;
      const level = levelByKey.get(key);
      const continent = (continentsJson.units as Record<string, Continent>)[key] ?? continentByIso.get(country.iso);
      if (!city || !zone || !raster || !level || !continent) continue;
      const v = raster.sha ? `?v=${raster.sha}` : '';
      const drawn = LEVELS_FILE.sceneCity[key]?.[locale];
      units.push({
        key,
        iso: country.iso,
        flag: country.flagCode,
        country: names.countries[country.iso] ?? country.iso,
        city: names.cities[city.id] ?? city.id,
        cityId: city.id,
        multi: pages.length > 1,
        level,
        zoneId: zone.id,
        ...(page.regionId ? { regionId: page.regionId } : {}),
        offset: zone.offsetMinutes,
        midnight: zone.midnightMs,
        continent,
        scene: { small: sceneUrl(raster.small) + v, full: sceneUrl(raster.src) + v, sky: raster.sky },
        weather: weatherKey(country.iso, zone.id, isZoneMain(country.iso, zone.id, city.id) ? undefined : city.id),
        point: city.mapPoint,
        ...(LEVELS_FILE.sceneSkip[key] ? { noScene: true as const } : {}),
        ...(drawn ? { sceneCity: drawn } : {}),
      });
    }
  }
  return units.sort((a, b) => a.midnight - b.midnight || (a.key < b.key ? -1 : 1));
}

/** Головне місто країни в поясі має ключ погоди без `#місто` (`scripts/weather/places.mjs`). */
function isZoneMain(iso: string, zoneId: string, cityId: string): boolean {
  const cities = getData().cities.filter((c) => c.countryIso === iso && c.zoneId === zoneId);
  return (cities.find((c) => c.isCountryMain) ?? cities[0])?.id === cityId;
}
