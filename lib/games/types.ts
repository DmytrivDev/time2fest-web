/** Спільні типи ігор (`/games/`). Нічого звідси не вантажить решта сайту. */
import type { WeatherKind } from '@/lib/weather/kinds';

export const LEVELS = ['easy', 'medium', 'hard'] as const;
export type Level = (typeof LEVELS)[number];

export const GAME_IDS = ['scene', 'order', 'temperature', 'weather'] as const;
export type GameId = (typeof GAME_IDS)[number];
/** Адреса гри. Слово `order` окремим сегментом зайняте: так перевірка збірки ловить сторінки замовлень. */
export const gamePath = (id: GameId): string => `/games/${id === 'order' ? 'new-year-order' : id}/`;

export type Continent = 'AF' | 'AS' | 'EU' | 'NA' | 'SA' | 'OC' | 'AN';

/** Одиниця гри «країна + пояс» (регіон США - теж одиниця) мовою сторінки. */
export interface GameUnit {
  /** Ключ одиниці: `JP`, `RU@utc+0700`, `US@utc-0600@texas`. */
  key: string;
  iso: string;
  flag: string;
  /** Назва країни. */
  country: string;
  /** Головне місто одиниці. */
  city: string;
  cityId: string;
  /** Країна має кілька одиниць: відповідь - «країна · місто». */
  multi: boolean;
  level: Level;
  zoneId: string;
  regionId?: string;
  /** Зсув від UTC, хв. */
  offset: number;
  /** Північ 1 січня в одиниці, мс epoch. */
  midnight: number;
  continent: Continent;
  /** Сцена набору: webp 800 і 1920. */
  scene: { small: string; full: string; sky: string };
  /** Ключ у `/weather.json`. */
  weather: string;
  /** Точка міста на мапі світу, 0…1 (`City.mapPoint`). */
  point: { x: number; y: number };
  /** Немає в «Вгадай сцену» (`levels.json`, `sceneSkip`). */
  noScene?: true;
  /** Місто, яке намальовано на сцені, якщо воно інше (`sceneCity`). */
  sceneCity?: string;
}

export interface WeatherNow {
  tempC: number;
  kind: WeatherKind;
}

/** «США · Нью-Йорк» або «Японія». */
export const unitName = (u: Pick<GameUnit, 'country' | 'city' | 'multi'>): string => (u.multi ? `${u.country} · ${u.city}` : u.country);
/** Те саме для гри зі сценами: місто з малюнка. */
export const sceneName = (u: GameUnit): string => unitName(u.sceneCity ? { ...u, city: u.sceneCity } : u);
