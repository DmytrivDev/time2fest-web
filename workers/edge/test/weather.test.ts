// Погода на сценах (weather.ts): cron збирає MET Norway у KV, `/weather.json` віддає; збій сервісу не псує наявного.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BATCH, WEATHER_KEY, WEATHER_UA, forecastHour, keyOffsetMin, lastRefreshMs, parseNow, refreshWeather, serveWeather, type WeatherKv } from '../src/weather';
import { backupKind, backupUrl, parseBackup } from '../src/weatherBackup';
import { alertText } from '../src/weatherHealth';

const body = (t: number, symbol: string) =>
  `{"type":"Feature","geometry":{},"properties":{"meta":{"units":{"air_temperature":"celsius"}},"timeseries":[{"time":"2026-12-24T19:00:00Z","data":{"instant":{"details":{"air_pressure_at_sea_level":1010.1,"air_temperature":${t},"cloud_area_fraction":99.0}},"next_12_hours":{"summary":{"symbol_code":"fog"},"details":{}},"next_1_hours":{"summary":{"symbol_code":"${symbol}"},"details":{"precipitation_amount":0.0}}}}]}}`;
class Kv implements WeatherKv {
  store = new Map<string, string>();
  async get(k: string) {
    return this.store.get(k) ?? null;
  }
  async put(k: string, v: string) {
    this.store.set(k, v);
  }
}
const T0 = Date.UTC(2026, 11, 25, 12, 0);
const PLACES = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`P${i}@utc+0000`, [i, i]]));
const read = (kv: Kv) => (JSON.parse(kv.store.get(WEATHER_KEY)!) as { places: Record<string, [number, string, number]> }).places;

describe('погода: збір', () => {
  it('поточна година: температура й тип опадів, не прогноз на 12 годин', () => {
    expect(parseNow(body(-3.4, 'heavysnow'))).toEqual([-3.4, 'heavy-snow']);
    expect(parseNow('<html>')).toBeNull();
  });

  it('рядок на задану годину, а немає такого - перший', () => {
    const two = body(1, 'rain').replace(']}}', `,{"time":"2026-12-24T20:00:00Z","data":{"instant":{"details":{"air_temperature":-2.0}},"next_1_hours":{"summary":{"symbol_code":"snow"}}}}]}}`);
    expect(parseNow(two, '2026-12-24T20:00:00Z')).toEqual([-2, 'snow']);
    expect(parseNow(two, '2026-12-24T23:00:00Z')).toEqual([1, 'rain']);
  });

  it('оновлення - о :40 за місцевим часом, прогноз - на найближчу годину', () => {
    expect([keyOffsetMin('NP@utc+0545'), keyOffsetMin('CA@utc-0330#x'), keyOffsetMin('GB@utc+0000')]).toEqual([345, -210, 0]);
    const iso = (ms: number) => new Date(ms).toISOString().slice(11, 16);
    const at = Date.UTC(2026, 11, 31, 18, 12);
    expect(iso(lastRefreshMs(at, 0))).toBe('17:40');
    expect(iso(lastRefreshMs(at, 330))).toBe('18:10'); // Індія: 23:40
    expect(iso(lastRefreshMs(at, 345))).toBe('17:55'); // Непал: 23:40
    expect(forecastHour(Date.UTC(2026, 11, 31, 21, 45))).toBe('2026-12-31T22:00:00Z');
    expect(forecastHour(Date.UTC(2026, 11, 31, 18, 12))).toBe('2026-12-31T18:00:00Z');
  });

  it('перший раз - одразу партіями, далі - лише з :40, місце раз на годину', async () => {
    const kv = new Kv();
    const calls: RequestInit[] = [];
    let now = T0 + 60_000;
    const deps = {
      fetch: async (_: string, init: RequestInit) => {
        calls.push(init);
        return new Response(body(5, 'rain'));
      },
      now: () => now,
      log: () => undefined,
    };
    expect(await refreshWeather(kv, deps, PLACES)).toBe(BATCH);
    now += 60_000;
    expect(await refreshWeather(kv, deps, PLACES)).toBe(40 - BATCH);
    expect(new Headers(calls[0]!.headers).get('User-Agent')).toBe(WEATHER_UA);
    for (const [min, n] of [[3, 0], [39, 0], [40, BATCH], [41, 40 - BATCH], [42, 0], [60, 0], [99, 0], [100, BATCH]] as const) {
      now = T0 + min * 60_000;
      expect(await refreshWeather(kv, deps, PLACES), String(min)).toBe(n);
    }
  });

  it('збій MET Norway: дані лишаються, запити припиняються, запасний підхоплює, тривоги - по одній, далі повернення', async () => {
    const kv = new Kv();
    let now = T0 + 41 * 60_000;
    let metUp = true;
    let calls = { met: 0, backup: 0 };
    const alerts: string[] = [];
    const deps = (backupKey?: string) => ({
      fetch: async (url: string) => {
        if (url.startsWith('https://api.met.no/')) {
          calls.met += 1;
          return metUp ? new Response(body(5, 'rain')) : new Response('', { status: 503 });
        }
        calls.backup += 1;
        expect(url).toContain('key=K');
        return new Response(JSON.stringify({ forecast: { forecastday: [{ hour: [{ temp_c: -4.2, is_day: 0, condition: { code: 1225 } }] }] } }));
      },
      now: () => now,
      log: (l: string) => expect(l).not.toContain('key='),
      backupKey,
      alert: async (kind: string) => alerts.push(kind) > 0,
    });
    const run = async (minutes: number, key?: string) => {
      for (let i = 0; i < minutes; i++) {
        await refreshWeather(kv, deps(key), PLACES);
        now += 60_000;
      }
    };
    await run(3);
    const before = read(kv);
    metUp = false;
    now = T0 + 100 * 60_000;
    calls = { met: 0, backup: 0 };
    await run(3);
    expect(calls.met).toBe(3 * BATCH);
    expect(read(kv)).toEqual(before);
    await run(9);
    expect(calls.met).toBe(3 * BATCH); // пауза, а не нова спроба щохвилини
    expect(alerts).toEqual([]);
    await run(10);
    expect(calls.met).toBeLessThanOrEqual(3 * BATCH + 2);
    expect(alerts).toEqual(['down']);
    await run(130);
    expect(alerts).toEqual(['down', 'stale']);
    await run(3, 'K');
    expect(read(kv)['P7@utc+0000']!.slice(0, 2)).toEqual([-4.2, 'heavy-snow']);
    metUp = true;
    await run(15, 'K');
    expect(alerts.slice(0, 3)).toEqual(['down', 'stale', 'recovered']);
    await run(60);
    expect(read(kv)['P7@utc+0000']!.slice(0, 2)).toEqual([5, 'rain']);
    expect(alerts.slice(3)).toEqual(['backup-ok']);
  });

  it('запасний пробуємо раз на добу одним запитом: у файл не йде, пишемо лише про зміну', async () => {
    const kv = new Kv();
    let now = T0;
    let up = true;
    let asked = 0;
    const alerts: string[] = [];
    const deps = {
      fetch: async (url: string) => {
        if (url.startsWith('https://api.met.no/')) return new Response(body(5, 'rain'));
        asked += 1;
        return up ? new Response('{"forecast":{"forecastday":[{"hour":[{"temp_c":-4,"is_day":1,"condition":{"code":1000}}]}]}}') : new Response('', { status: 401 });
      },
      now: () => now,
      log: () => undefined,
      backupKey: 'K',
      alert: async (kind: string) => alerts.push(kind) > 0,
    };
    for (; now < T0 + 49 * 3_600_000; now += 60_000) {
      if (now > T0 + 30 * 3_600_000) up = false;
      await refreshWeather(kv, deps, PLACES);
    }
    expect(asked).toBe(3);
    expect(alerts).toEqual(['backup-ok', 'backup-bad']);
    expect(Object.values(read(kv)).every((r) => r[1] === 'rain')).toBe(true);
  });

  it('403/429 - одразу зупинка; тривога, що не дійшла, повторюється', async () => {
    const kv = new Kv();
    let now = T0;
    let n = 0;
    let delivered = false;
    const alerts: string[] = [];
    const deps = {
      fetch: async () => ((n += 1), new Response('', { status: 429 })),
      now: () => now,
      log: () => undefined,
      alert: async (kind: string) => (alerts.push(kind), delivered),
    };
    await refreshWeather(kv, deps, PLACES);
    expect(n).toBeLessThanOrEqual(4);
    now += 11 * 60_000;
    await refreshWeather(kv, deps, PLACES);
    delivered = true;
    now += 60_000;
    await refreshWeather(kv, deps, PLACES);
    now += 60_000;
    expect(alerts).toEqual(['down', 'down']);
  });

  it('запасний: адреса на місцеву годину, коди, кожен код із документації відомий', () => {
    const at = Date.parse('2026-12-31T18:00:00Z');
    expect(backupUrl([28.6, 77.2], at, 330, 'K')).toContain('q=28.6,77.2&days=1&dt=2027-01-01&hour=0&');
    expect(backupUrl([40.7, -74], at, -300, 'K')).toContain('dt=2026-12-31&hour=13&');
    expect([backupKind(1000, true), backupKind(1000, false), backupKind(1003, false), backupKind(1135, false), backupKind(9999, true)]).toEqual(['sun', 'night', 'partly-night', 'fog', null]);
    const codes = '1000 1003 1006 1009 1012 1015 1018 1021 1024 1027 1030 1033 1036 1039 1042 1045 1048 1063 1066 1069 1072 1087 1114 1117 1135 1147 1150 1153 1168 1171 1180 1183 1186 1189 1192 1195 1198 1201 1204 1207 1210 1213 1216 1219 1222 1225 1237 1240 1243 1246 1249 1252 1255 1258 1261 1264 1273 1276 1279 1282';
    for (const c of codes.split(' ')) expect(backupKind(Number(c), true), c).not.toBeNull();
    expect(parseBackup('<html>')).toBeNull();
  });

  it('текст тривоги: що сталося й що робити', () => {
    const x = { env: 'робоче (production)', since: T0, now: T0 + 660_000, fresh: 300, total: 305 };
    expect(alertText('down', { ...x, backup: true })).toContain('Працює запасний сервіс');
    expect(alertText('down', { ...x, backup: false })).toContain('Запасного сервісу немає');
    expect(alertText('recovered', { ...x, backup: false })).toContain('ВІДНОВЛЕНО');
  });

  it('віддача: файл або порожньо, інші методи - 405', async () => {
    const kv = new Kv();
    const get = (method = 'GET') => serveWeather(new Request('https://time2fest.com/weather.json', { method }), kv);
    expect(await (await get()).json()).toEqual({ v: 1, places: {} });
    kv.store.set(WEATHER_KEY, '{"v":1,"places":{"A@utc+0000":[1,"sun",1]}}');
    expect((await get()).headers.get('Cache-Control')).toContain('max-age=300');
    expect((await get('POST')).status).toBe(405);
  });

  it('список місць - за розкладом (node scripts/weather/places.mjs)', async () => {
    const root = new URL('../../../', import.meta.url);
    const { weatherPlaces, render, PLACES_FILE } = (await import(new URL('scripts/weather/places.mjs', root).href)) as {
      weatherPlaces(s: unknown): Record<string, number[]>;
      render(p: Record<string, number[]>): string;
      PLACES_FILE: string;
    };
    const places = weatherPlaces(JSON.parse(readFileSync(new URL('data/schedule.json', root), 'utf8')));
    expect(readFileSync(new URL(PLACES_FILE, root), 'utf8').replace(/\r\n/g, '\n')).toBe(render(places));
  });
});
