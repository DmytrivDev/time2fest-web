// Погода на сценах (weather.ts): cron збирає MET Norway у KV, `/weather.json` віддає; збій сервісу не псує наявного.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BATCH, WEATHER_KEY, WEATHER_UA, forecastHour, keyOffsetMin, lastRefreshMs, parseNow, refreshWeather, serveWeather, type WeatherKv } from '../src/weather';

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

  it('відмова сервісу: дані лишаються, запити припиняються', async () => {
    const kv = new Kv();
    const one = { 'A@utc+0000': [1, 1] };
    await refreshWeather(kv, { fetch: async () => new Response(body(5, 'rain')), now: () => T0, log: () => undefined }, one);
    const before = read(kv);
    let n = 0;
    const refuse = async () => {
      n += 1;
      return new Response('', { status: 429 });
    };
    await refreshWeather(kv, { fetch: refuse, now: () => T0 + 7_200_000, log: () => undefined }, { ...PLACES, ...one });
    expect(n).toBeLessThanOrEqual(4);
    const asked = n;
    await refreshWeather(kv, { fetch: refuse, now: () => T0 + 7_260_000, log: () => undefined }, { ...PLACES, ...one });
    expect(n).toBe(asked); // пауза, а не нова спроба щохвилини
    expect(read(kv)).toEqual(before);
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
