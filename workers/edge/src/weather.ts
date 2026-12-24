// Погода на сценах країн (рішення власника 2026-12-24): дані MET Norway (CC BY 4.0, комерційне використання дозволене).
// Cron Worker-а оновлює кожне місце раз на годину, починаючи о :40 за його місцевим часом (власник 2026-12-25): до півночі дані
// свіжі, а сама північ - без збору. Береться прогноз на найближчу годину, тобто на північ. Один файл - у KV `SITE_STATE` (ключ
// `weather`); сайт читає його як `/weather.json`. Відвідувач до MET Norway не звертається. Правила сервісу: назва сайту й
// контакт у User-Agent, не частіше потрібного, координати до 4 знаків. Відмова сервісу - запасний (`weatherBackup.ts`) і
// тривога (`weatherHealth.ts`); без запасного лишаються попередні дані, а старші за 3 год сайт не показує. Джерело - на сторінці авторів (`content/prelaunch/legal/credits.*.md`).
import { weatherKind, type WeatherFile, type WeatherKind, type WeatherRow } from '../../../lib/weather/kinds';
import type { StateKv } from './siteState';
import { backupUrl, parseBackup } from './weatherBackup';
import { BACKUP_CHECK_MS, HEALTH_KEY, PAGE_AFTER_MS, STALE_MS, afterProbe, afterRun, readHealth, type WeatherAlert, type WeatherHealth } from './weatherHealth';
import places from './weatherPlaces.json';

export const WEATHER_PATH = '/weather.json';
export const WEATHER_KEY = 'weather';
export const WEATHER_UA = 'time2fest.com support@time2fest.com';
/** Місць за один запуск (раз на хвилину): 305 місць / 28 - 11 хвилин, з :40 до :50. */
export const BATCH = 28;
/** Хвилина місцевої години, з якої місце оновлюється. */
export const REFRESH_MINUTE = 40;
/** Скільки мілісекунд ізолят не перечитує KV для `/weather.json`. */
const MEMO_MS = 60_000;
const PARALLEL = 4;
const TIMEOUT_MS = 6_000;

export interface WeatherKv extends StateKv {
  put(key: string, value: string): Promise<void>;
}
export interface WeatherDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  log: (line: string) => void;
  /** Ключ запасного сервісу; немає - запасного немає. У журнал не писати. */
  backupKey?: string | undefined;
  /** Тривога власнику; `true` - дійшла. */
  alert?: ((kind: WeatherAlert, x: { since: number; now: number; backup: boolean; fresh: number; total: number }) => Promise<boolean>) | undefined;
}
type Places = Record<string, readonly number[]>;

const upstream = ([lat, lon]: readonly number[]) => `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`;

/** Зсув місця від UTC у хвилинах - з ключа `iso@utc+0545[#місто]`. */
export function keyOffsetMin(key: string): number {
  const m = /@utc([+-])(\d{2})(\d{2})/.exec(key);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** Останні :40 за місцевим часом місця (мс epoch): старіші за них дані пора оновити. */
export function lastRefreshMs(nowMs: number, offsetMin: number): number {
  const shift = (offsetMin - REFRESH_MINUTE) * 60_000;
  return Math.floor((nowMs + shift) / 3_600_000) * 3_600_000 - shift;
}

/** Найближча ціла година UTC - рядок прогнозу, який показуємо (`2026-12-24T19:00:00Z`). */
export const forecastHour = (nowMs: number): string => new Date(Math.round(nowMs / 3_600_000) * 3_600_000).toISOString().replace('.000Z', 'Z');

/**
 * Рядок прогнозу на годину `hour`; немає такого - перший (поточна година). Без розбору всіх 40 КБ JSON: процесорний час
 * Worker-а обмежений.
 */
export function parseNow(text: string, hour?: string): [number, WeatherKind] | null {
  const series = text.indexOf('"timeseries"');
  const row = hour && series >= 0 ? text.indexOf(`"${hour}"`, series) : -1;
  const from = row >= 0 ? row : series;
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
  const now = deps.now();
  const nowS = Math.floor(now / 1000);
  const hour = forecastHour(now);
  const file = parseFile(await kv.get(WEATHER_KEY));
  const before = await readHealth(kv);
  let health = before;
  const keys = Object.keys(all);
  const got: Record<string, WeatherRow> = {};
  let refused = 0;

  const ask = async (key: string, url: string, init: RequestInit, parse: (text: string) => [number, WeatherKind] | null): Promise<boolean> => {
    try {
      const res = await deps.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 403 || res.status === 429) refused = res.status; // сервіс просить зупинитись
      const row = res.ok ? parse(await res.text()) : null;
      if (row) got[key] = [row[0], row[1], nowS];
      return row !== null;
    } catch {
      return false; // це місце - наступного разу
    }
  };
  const met = (key: string) => ask(key, upstream(all[key]!), { headers: { 'User-Agent': WEATHER_UA, Accept: 'application/json' } }, (t) => parseNow(t, hour));
  const backup = (key: string) => ask(key, backupUrl(all[key]!, Date.parse(hour), keyOffsetMin(key), deps.backupKey!), {}, parseBackup);
  const batch = async (list: string[], one: (key: string) => Promise<boolean>) => {
    let asked = 0;
    let ok = 0;
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let next = list.shift(); next && !refused; next = list.shift()) {
          asked += 1;
          if (await one(next)) ok += 1;
        }
      }),
    );
    return { asked, ok, refused: refused !== 0 };
  };

  if (health.downSince !== null && now >= health.probeAt) {
    health = afterProbe(health, await met(keys[Math.floor(now / 60_000) % keys.length]!), now);
    refused = 0;
  }
  const due = keys
    .filter((k) => !got[k])
    .map((k) => ({ k, at: file.places[k]?.[2] ?? 0 }))
    .filter((x) => x.at * 1000 < lastRefreshMs(now, keyOffsetMin(x.k)))
    .sort((a, b) => a.at - b.at)
    .slice(0, BATCH)
    .map((x) => x.k);
  if (health.downSince === null) health = afterRun(health, await batch(due, met), now);
  else if (deps.backupKey) await batch(due, backup);
  if (refused) deps.log(`weather: refused ${refused}`);
  if (deps.backupKey && before.downSince === null && health.downSince === null && now - health.backupAt >= BACKUP_CHECK_MS) {
    // Щоденна проба запасного на місці, яке зараз не оновлювали: у файл її дані не йдуть.
    refused = 0;
    const key = keys.find((k) => !got[k]);
    if (key) {
      const ok = await backup(key);
      delete got[key];
      health = { ...health, backupAt: now, backupOk: ok };
    }
  }

  const n = Object.keys(got).length;
  // Лише відомі місця: прибрані з розкладу зникають самі.
  const merged: WeatherFile = { v: 1, places: {} };
  for (const k of keys) {
    const row = got[k] ?? file.places[k];
    if (row) merged.places[k] = row;
  }
  if (n > 0) await kv.put(WEATHER_KEY, JSON.stringify(merged));
  await report(kv, deps, before, health, merged, keys.length);
  return n;
}

/** Зберігає стан джерела й шле тривогу. Стан із позначкою пишемо до надсилання: збій KV не дає повторів щохвилини. */
async function report(kv: WeatherKv, deps: WeatherDeps, before: WeatherHealth, health: WeatherHealth, file: WeatherFile, total: number): Promise<void> {
  const now = deps.now();
  const fresh = Object.values(file.places).filter((r) => now - r[2] * 1000 < STALE_MS).length;
  let alert: WeatherAlert | null = null;
  let next = health;
  if (health.downSince === null) {
    if (before.downSince !== null && before.paged) alert = 'recovered';
    else if (health.backupOk !== before.backupOk) alert = health.backupOk ? 'backup-ok' : 'backup-bad';
  } else if (!health.paged && now - health.downSince >= PAGE_AFTER_MS) {
    alert = 'down';
    next = { ...health, paged: true };
  } else if (health.paged && !health.stalePaged && fresh * 2 < total) {
    alert = 'stale';
    next = { ...health, stalePaged: true };
  }
  if (JSON.stringify(next) !== JSON.stringify(before)) await kv.put(HEALTH_KEY, JSON.stringify(next));
  if (!alert) return;
  const since = health.downSince ?? before.downSince ?? now;
  const sent = await deps.alert?.(alert, { since, now, backup: Boolean(deps.backupKey), fresh, total });
  deps.log(`weather: alert ${alert} ${sent ? 'delivered' : 'not delivered'}`);
  if (!sent && (alert === 'down' || alert === 'stale')) await kv.put(HEALTH_KEY, JSON.stringify(health)); // ще раз наступного запуску
}

const memo = new WeakMap<object, { raw: string; at: number }>();

/** `/weather.json`; немає даних чи збій KV - порожній файл, і сцени просто без погоди. */
export async function serveWeather(req: Request, kv: StateKv, now: number = Date.now()): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const known = memo.get(kv);
  let raw = known && now - known.at < MEMO_MS ? known.raw : null;
  if (!raw) {
    raw = await kv.get(WEATHER_KEY).catch(() => null);
    if (raw) memo.set(kv, { raw, at: now });
  }
  return new Response(req.method === 'HEAD' ? null : (raw ?? '{"v":1,"places":{}}'), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': raw ? 'public, max-age=300' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
