/** «Вгадай температуру» і «Вгадай погоду»: добір місць зі свіжою погодою, бали й підказки. */
import { WEATHER_KINDS, WEATHER_MAX_AGE_S, type WeatherFile, type WeatherKind } from '@/lib/weather/kinds';
import { rounds, shuffle, take, type Count, type LevelChoice, type Rnd, type Round } from './pick';
import type { GameUnit, WeatherNow } from './types';

export interface WeatherQuestion {
  unit: GameUnit;
  now: WeatherNow;
}

/** Погода одиниці зараз; немає, застаріла чи з невідомим типом - `null` (місце не беремо в гру). */
export function weatherOf(file: WeatherFile, unit: GameUnit, nowMs: number): WeatherNow | null {
  const row = file.places[unit.weather];
  if (!row || nowMs / 1000 - row[2] >= WEATHER_MAX_AGE_S || !WEATHER_KINDS.includes(row[1]) || !Number.isFinite(row[0])) return null;
  return { tempC: row[0], kind: row[1] };
}

export const withWeather = (units: readonly GameUnit[], file: WeatherFile, nowMs: number): WeatherQuestion[] =>
  units.flatMap((unit) => {
    const now = weatherOf(file, unit, nowMs);
    return now ? [{ unit, now }] : [];
  });

/** Кожна підказка забирає 20 % балів питання. */
export const HINT_COST = 0.2;
export const withHints = (points: number, hints: number): number => Math.round(points * (1 - HINT_COST * hints));

// ── Температура ──────────────────────────────────────────────────────────────

/** Повзунок: −50…50 °C (−58…122 °F). */
export const TEMP_RANGE = { c: { min: -50, max: 50, start: 10 }, f: { min: -58, max: 122, start: 50 } } as const;
export const shownTemp = (tempC: number, fahrenheit: boolean): number => Math.round(fahrenheit ? tempC * 1.8 + 32 : tempC);

/** Мінус 5 балів за кожен градус Цельсія різниці (≈ 2,8 за градус Фаренгейта); від 20 °C - нуль. */
export function temperaturePoints(guess: number, tempC: number, fahrenheit: boolean): number {
  const off = Math.abs(guess - shownTemp(tempC, fahrenheit)) / (fahrenheit ? 1.8 : 1);
  return Math.max(0, Math.round(100 - 5 * off));
}

export const temperatureRounds = (all: readonly WeatherQuestion[], o: { level: LevelChoice; count: Count }, rnd?: Rnd): Round<WeatherQuestion>[] =>
  rounds(o.level, (level) => take(shuffle(all.filter((q) => q.unit.level === level), rnd), o.count));

// ── Погода ───────────────────────────────────────────────────────────────────

export const SKIES = ['rain', 'snow', 'dry'] as const;
export type Sky = (typeof SKIES)[number];

/** Дощ - дощ, злива, гроза; сніг - сніг і сильний сніг; мокрий сніг - ні те ні те, його не питаємо; решта - без опадів. */
export function skyOf(kind: WeatherKind): Sky | null {
  if (kind === 'rain' || kind === 'heavy-rain' || kind === 'thunder') return 'rain';
  if (kind === 'snow' || kind === 'heavy-snow') return 'snow';
  return kind === 'sleet' ? null : 'dry';
}

/** Порівну дощу, снігу й сухого; чого бракує - добираємо з решти, теж порівну. */
export function balanced(pool: readonly WeatherQuestion[], count: number, rnd?: Rnd): WeatherQuestion[] {
  const mixed = shuffle(pool, rnd);
  const groups = shuffle(SKIES, rnd).map((sky) => mixed.filter((q) => skyOf(q.now.kind) === sky));
  const out: WeatherQuestion[] = [];
  while (out.length < count && groups.some((g) => g.length > 0)) {
    for (const g of groups) {
      const next = out.length < count ? g.shift() : undefined;
      if (next) out.push(next);
    }
  }
  return shuffle(out, rnd);
}

export const weatherRounds = (all: readonly WeatherQuestion[], o: { level: LevelChoice; count: number }, rnd?: Rnd): Round<WeatherQuestion>[] =>
  rounds(o.level, (level) => balanced(all.filter((q) => q.unit.level === level), o.count, rnd));
