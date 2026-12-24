// Запасний сервіс погоди WeatherAPI.com (власник 2026-12-25: лише безплатно, згадка - лише на сторінці авторів). Працює, коли
// MET Norway не відповідає і в Worker-а є секрет `T2F_WEATHER_BACKUP_KEY`. Безплатний план: 100 000 запитів на місяць,
// комерційне використання дозволене. Беремо прогноз на годину (зберігати дозволено до 24 год), а не «зараз» (до 60 хв).
import type { WeatherKind } from '../../../lib/weather/kinds';

const CODES: Record<number, WeatherKind> = {};
const put = (kind: WeatherKind, ...codes: number[]) => codes.forEach((c) => (CODES[c] = kind));
put('partly', 1003);
put('cloud', 1006, 1009, 1012, 1015, 1018, 1021, 1024, 1027, 1033, 1036, 1039, 1042, 1045, 1048);
put('fog', 1030, 1135, 1147);
put('rain', 1063, 1072, 1150, 1153, 1168, 1180, 1183, 1186, 1189, 1198, 1240);
put('heavy-rain', 1171, 1192, 1195, 1201, 1243, 1246);
put('sleet', 1069, 1204, 1207, 1237, 1249, 1252, 1261, 1264);
put('snow', 1066, 1114, 1210, 1213, 1216, 1219, 1255);
put('heavy-snow', 1117, 1222, 1225, 1258);
put('thunder', 1087, 1273, 1276, 1279, 1282);

/** Код WeatherAPI.com → наш тип; невідомий - `null`. */
export function backupKind(code: number, isDay: boolean): WeatherKind | null {
  if (code === 1000) return isDay ? 'sun' : 'night';
  const kind = CODES[code] ?? null;
  return kind === 'partly' && !isDay ? 'partly-night' : kind;
}

/** Адреса прогнозу на найближчу годину: `dt` і `hour` - за місцевим часом місця. Містить ключ - не писати в журнал. */
export function backupUrl([lat, lon]: readonly number[], hourMs: number, offsetMin: number, key: string): string {
  const local = new Date(Math.round((hourMs + offsetMin * 60_000) / 3_600_000) * 3_600_000).toISOString();
  return `https://api.weatherapi.com/v1/forecast.json?key=${encodeURIComponent(key)}&q=${lat},${lon}&days=1&dt=${local.slice(0, 10)}&hour=${Number(local.slice(11, 13))}&aqi=no&alerts=no`;
}

export function parseBackup(text: string): [number, WeatherKind] | null {
  try {
    const f = JSON.parse(text) as { forecast?: { forecastday?: { hour?: { temp_c?: unknown; is_day?: unknown; condition?: { code?: unknown } }[] }[] } };
    const h = f.forecast?.forecastday?.[0]?.hour?.[0];
    const kind = backupKind(Number(h?.condition?.code), h?.is_day === 1);
    return typeof h?.temp_c === 'number' && kind ? [h.temp_c, kind] : null;
  } catch {
    return null;
  }
}
