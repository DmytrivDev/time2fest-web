// Погода на сценах країн (рішення власника 2026-12-24): дані MET Norway (CC BY 4.0, комерційне використання дозволене).
// Cron Worker-а раз на 5 хв оновлює найдавніші місця - кожне приблизно раз на годину - і кладе один файл у KV `SITE_STATE`
// (ключ `weather`); сайт читає його як `/weather.json`. Відвідувач до MET Norway не звертається. Правила сервісу: назва сайту й
// контакт у User-Agent, не частіше потрібного, координати до 4 знаків. Відмова сервісу - лишаються попередні дані, а старші за
// 3 год сайт не показує. Джерело - на сторінці авторів (`content/prelaunch/legal/credits.*.md`).
import { weatherKind, type WeatherFile, type WeatherKind, type WeatherRow } from '../../../lib/weather/kinds';
import type { StateKv } from './siteState';
import places from './weatherPlaces.json';

export const WEATHER_PATH = '/weather.json';
export const WEATHER_KEY = 'weather';
export const WEATHER_UA = 'time2fest.com support@time2fest.com';
/** Місць за один запуск: 305 місць / 28 - 11 запусків по 5 хв, трохи менше години. */
export const BATCH = 28;
/** Частіше - зайвий запит: модель MET Norway оновлюється рідше. */
export const MIN_AGE_S = 50 * 60;
const EVERY_MIN = 5;
const PARALLEL = 4;
const TIMEOUT_MS = 6_000;
/** Поки не зібрано стільки місць (перший запуск), збираємо щохвилини. */
const FILLED = 0.9;

export interface WeatherKv extends StateKv {
  put(key: string, value: string): Promise<void>;
}
export interface WeatherDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  log: (line: string) => void;
}
type Places = Record<string, readonly number[]>;

const upstream = ([lat, lon]: readonly number[]) => `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`;

/** Перший рядок прогнозу - поточна година. Без розбору всіх 40 КБ JSON: процесорний час Worker-а обмежений. */
export function parseNow(text: string): [number, WeatherKind] | null {
  const from = text.indexOf('"timeseries"');
  if (from < 0) return null;
  const head = text.slice(from, from + 4_000);
  const temp = /"air_temperature"\s*:\s*(-?\d+(?:\.\d+)?)\s*[,}]/.exec(head);
  const symbol = /"next_1_hours"\s*:\s*\{\s*"summary"\s*:\s*\{\s*"symbol_code"\s*:\s*"([a-z_]+)"/.exec(head);
  const kind = symbol ? weatherKind(symbol[1]!) : null;
  return temp && kind ? [Number(temp[1]), kind] : null;
}

function parseFile(raw: string | null): WeatherFile {
  try {
    const f = JSON.parse(raw ?? '') as WeatherFile;
    if (f?.v === 1 && f.places && typeof f.places === 'object') return f;
  } catch {
    // немає чи зіпсовано - збираємо наново
  }
  return { v: 1, places: {} };
}

/** Один запуск cron-а. Повертає, скільки місць оновлено. */
export async function refreshWeather(kv: WeatherKv, deps: WeatherDeps, all: Places = places): Promise<number> {
  const minute = Math.floor(deps.now() / 60_000);
  const file = parseFile(await kv.get(WEATHER_KEY));
  const keys = Object.keys(all);
  const known = keys.filter((k) => file.places[k]).length;
  if (known >= keys.length * FILLED && minute % EVERY_MIN !== 0) return 0;
  const nowS = Math.floor(deps.now() / 1000);
  const due = keys
    .map((k) => ({ k, at: file.places[k]?.[2] ?? 0 }))
    .filter((x) => nowS - x.at >= MIN_AGE_S)
    .sort((a, b) => a.at - b.at)
    .slice(0, BATCH);
  const got: Record<string, WeatherRow> = {};
  let stop = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let next = due.shift(); next && !stop; next = due.shift()) {
        try {
          const res = await deps.fetch(upstream(all[next.k]!), {
            headers: { 'User-Agent': WEATHER_UA, Accept: 'application/json' },
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          if (res.status === 403 || res.status === 429) stop = res.status; // сервіс просить зупинитись
          const row = res.ok ? parseNow(await res.text()) : null;
          if (row) got[next.k] = [row[0], row[1], nowS];
        } catch {
          // це місце - наступного разу
        }
      }
    }),
  );
  if (stop) deps.log(`weather: MET Norway ${stop}`);
  const n = Object.keys(got).length;
  if (n === 0) return 0;
  // Лише відомі місця: прибрані з розкладу зникають самі.
  const merged: WeatherFile = { v: 1, places: {} };
  for (const k of keys) {
    const row = got[k] ?? file.places[k];
    if (row) merged.places[k] = row;
  }
  await kv.put(WEATHER_KEY, JSON.stringify(merged));
  return n;
}

/** `/weather.json`; немає даних чи збій KV - порожній файл, і сцени просто без погоди. */
export async function serveWeather(req: Request, kv: StateKv): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const raw = await kv.get(WEATHER_KEY).catch(() => null);
  return new Response(req.method === 'HEAD' ? null : (raw ?? '{"v":1,"places":{}}'), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': raw ? 'public, max-age=300' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
