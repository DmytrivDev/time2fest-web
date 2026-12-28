/**
 * Налаштування й найкращий результат - лише в браузері, у ключах `t2f:games:*` (необхідні «налаштування сайту», сторінка
 * Cookies, «ключі t2f:»). Нічого особистого, на сервер не йде.
 */
import { safeGet, safeSet } from '@/lib/storage/safe';
import type { GameId } from './types';

const parse = (raw: string | null): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(raw ?? '');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Які значення дозволені кожному налаштуванню; перше - типове. */
export type Choices = Record<string, readonly (string | number)[]>;
export type Settings<C extends Choices> = { [K in keyof C]: C[K][number] };

export const defaults = <C extends Choices>(choices: C): Settings<C> => Object.fromEntries(Object.entries(choices).map(([k, v]) => [k, v[0]])) as Settings<C>;

/** Збережені налаштування; невідоме значення - типове. */
export function readSettings<C extends Choices>(game: GameId, choices: C, base: Settings<C> = defaults(choices)): Settings<C> {
  const saved = parse(safeGet('local', `t2f:games:${game}`));
  return Object.fromEntries(Object.entries(choices).map(([k, v]) => [k, v.includes(saved[k] as string) ? saved[k] : base[k]])) as Settings<C>;
}
export const writeSettings = (game: GameId, settings: Record<string, string | number>): void => void safeSet('local', `t2f:games:${game}`, JSON.stringify(settings));

/** Налаштування для посилання «Поділитися» (рішення власника 28.12.2026): друг відкриє таку саму гру. `own` - те, що залежить від людини (°C/°F). */
export const settingsQuery = (settings: Record<string, string | number>, own: readonly string[] = []): string =>
  new URLSearchParams(Object.entries(settings).flatMap(([k, v]) => (own.includes(k) ? [] : [[k, String(v)]]))).toString();
/** Налаштування з адреси; невідоме - пропускаємо. */
export function settingsFromSearch<C extends Choices>(search: string, choices: C): Partial<Settings<C>> {
  const q = new URLSearchParams(search);
  return Object.fromEntries(
    Object.entries(choices).flatMap(([k, list]) => {
      const v = list.find((x) => String(x) === q.get(k));
      return v === undefined ? [] : [[k, v]];
    }),
  ) as Partial<Settings<C>>;
}

export interface Best {
  points: number;
  max: number;
}
const BEST = 't2f:games:best';
/** Найкращий результат - окремо для кожного набору налаштувань. */
export const bestKey = (game: GameId, settings: Record<string, string | number>): string =>
  [game, ...Object.keys(settings).sort().map((k) => settings[k])].join('/');

export function readBest(key: string): Best | null {
  const b = parse(safeGet('local', BEST))[key] as Partial<Best> | undefined;
  return b && typeof b.points === 'number' && typeof b.max === 'number' && b.max > 0 ? { points: b.points, max: b.max } : null;
}
/** Записує кращий результат (за часткою); `true` - новий рекорд. */
export function saveBest(key: string, score: Best): boolean {
  const old = readBest(key);
  if (score.max <= 0 || score.points <= 0 || (old && old.points / old.max >= score.points / score.max)) return false;
  safeSet('local', BEST, JSON.stringify({ ...parse(safeGet('local', BEST)), [key]: score }));
  return true;
}

/** Фраза результату: 3 - чудово … 0 - ще є що відкривати. */
export const verdict = (points: number, max: number): 0 | 1 | 2 | 3 => {
  const p = max > 0 ? points / max : 0;
  return p >= 0.85 ? 3 : p >= 0.65 ? 2 : p >= 0.4 ? 1 : 0;
};
