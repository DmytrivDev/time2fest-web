/**
 * Одиниці в даних сторінки - стислим рядком: усе, що виводиться з ключа й зсуву (країна, пояс, північ, адреси сцен, ключ погоди),
 * у браузері складається назад. 303 одиниці повними об'єктами важать ~120 КБ, а межа даних сторінки - 400 КБ на все
 * (`scripts/prelaunch/check.mjs`). Рядок без втрат: `tests/unit/games/pack.test.ts`.
 */
import { LEVELS, type Continent, type GameUnit } from './types';

const SEP = '|';
const NEW_YEAR = Date.UTC(2027, 0, 1);

const zoneOf = (offset: number): string => {
  const m = Math.abs(offset);
  return `utc${offset < 0 ? '-' : '+'}${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
};
const ART = /^\/scenes\/(.+)-wide-sm\.webp(?:\?v=(\w+))?$/;
const artUrls = (art: string, sha: string) => {
  const v = sha ? `?v=${sha}` : '';
  return { small: `/scenes/${art}-wide-sm.webp${v}`, full: `/scenes/${art}-wide.webp${v}` };
};
/** Типова назва файлу сцени: `<країна>-<пояс>[-<регіон>]`. */
const artOf = (iso: string, zoneId: string, regionId?: string) => [iso, zoneId.replace('+', '%2B'), ...(regionId ? [regionId] : [])].join('-');

export function packUnits(units: readonly GameUnit[]): string {
  const seen = new Set<string>();
  return units
    .map((u) => {
      const [, art = '', sha = ''] = ART.exec(u.scene.small) ?? [];
      const row = [
        u.key,
        seen.has(u.iso) ? '' : u.country,
        u.city,
        u.cityId,
        LEVELS.indexOf(u.level),
        u.offset,
        u.continent,
        u.point.x,
        u.point.y,
        u.scene.sky.slice(1),
        sha,
        u.multi ? 1 : '',
        u.noScene ? 1 : '',
        art === artOf(u.iso, u.zoneId, u.regionId) ? '' : art,
        u.weather === `${u.iso}@${u.zoneId}` ? '' : u.weather,
        u.flag === u.iso ? '' : u.flag,
        u.sceneCity ?? '',
        u.regionId === u.key.split('@')[2] ? '' : (u.regionId ?? ''),
      ];
      seen.add(u.iso);
      return row.join(SEP).replace(/\|+$/, '');
    })
    .join('\n');
}

let last: { packed: string; units: GameUnit[] } | undefined;

/** Той самий рядок - той самий список (кеш): компоненти можуть брати його при кожному рендері. */
export function unpackUnits(packed: string): GameUnit[] {
  if (last?.packed === packed) return last.units;
  const countries = new Map<string, string>();
  const units = packed.split('\n').map((line): GameUnit => {
    const [key = '', country, city = '', cityId = '', level, off, continent, x, y, sky, sha = '', multi, noScene, art, weather, flag, sceneCity, region] = line.split(SEP);
    const iso = key.slice(0, 2);
    const regionId = region || key.split('@')[2];
    const offset = Number(off);
    const zoneId = zoneOf(offset);
    if (country) countries.set(iso, country);
    return {
      key,
      iso,
      flag: flag || iso,
      country: countries.get(iso) ?? iso,
      city,
      cityId,
      multi: Boolean(multi),
      level: LEVELS[Number(level)] ?? 'hard',
      zoneId,
      ...(regionId ? { regionId } : {}),
      offset,
      midnight: NEW_YEAR - offset * 60_000,
      continent: continent as Continent,
      scene: { ...artUrls(art || artOf(iso, zoneId, regionId), sha), sky: `#${sky}` },
      weather: weather || `${iso}@${zoneId}`,
      point: { x: Number(x), y: Number(y) },
      ...(noScene ? { noScene: true as const } : {}),
      ...(sceneCity ? { sceneCity } : {}),
    };
  });
  last = { packed, units };
  return units;
}
