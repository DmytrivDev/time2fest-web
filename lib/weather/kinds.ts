/**
 * Погода на сценах країн (рішення власника 2026-12-24): температура й тип погоди зараз, дані MET Norway. Worker краю раз на
 * годину збирає її для кожного місця в один файл `/weather.json`; сайт лише читає. Немає даних - значка просто немає.
 * Джерело вказано на сторінці авторів; на сценах підпису немає (власник).
 */
export const WEATHER_KINDS = ['sun', 'night', 'partly', 'partly-night', 'cloud', 'fog', 'rain', 'heavy-rain', 'thunder', 'sleet', 'snow', 'heavy-snow'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

/** `symbol_code` MET Norway → наш тип; невідомий код - `null`. */
export function weatherKind(symbol: string): WeatherKind | null {
  const night = /_(?:night|polartwilight)$/.test(symbol);
  const code = symbol.replace(/_(?:day|night|polartwilight)$/, '');
  if (code.endsWith('andthunder')) return 'thunder';
  if (code.includes('sleet')) return 'sleet';
  if (code.includes('snow')) return code.startsWith('heavy') ? 'heavy-snow' : 'snow';
  if (code.includes('rain')) return code.startsWith('heavy') ? 'heavy-rain' : 'rain';
  if (code === 'fog') return 'fog';
  if (code === 'cloudy') return 'cloud';
  if (code === 'partlycloudy' || code === 'fair') return night ? 'partly-night' : 'partly';
  if (code === 'clearsky') return night ? 'night' : 'sun';
  return null;
}

/**
 * Місце на сцені - країна в поясі, а неголовне місто поясу (Мельбурн, Лас-Вегас) - ще й `#місто`; ті самі ключі в Worker-і
 * (`workers/edge/src/weatherPlaces.json`).
 */
export const weatherKey = (iso: string, zoneId: string, cityId?: string): string => `${iso}@${zoneId}${cityId ? `#${cityId}` : ''}`;

/** Рядок файла: температура °C, тип, коли взято (с epoch). */
export type WeatherRow = [tempC: number, kind: WeatherKind, at: number];
export interface WeatherFile {
  v: 1;
  places: Record<string, WeatherRow>;
}
/** Старіші дані не показуємо. */
export const WEATHER_MAX_AGE_S = 3 * 3600;
