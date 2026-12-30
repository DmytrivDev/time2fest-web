/** An invented night for the «Статистика» view: tests and the design preview (never real data). */
import type { ChartStep, CountryRow, Series, StatsSnapshot } from '../../src/stats/schema';

export const SAMPLE_NOW = Date.UTC(2026, 11, 31, 17, 42, 10);
const MIN = 60_000;
const STEPS: Record<ChartStep, [number, number]> = { hour: [60 * MIN, 48], ten: [10 * MIN, 144], minute: [MIN, 120] };

function series(step: ChartStep, perMinute: (ms: number) => number, sum: boolean): Series {
  const [stepMs, count] = STEPS[step];
  const from = Math.floor(SAMPLE_NOW / stepMs) * stepMs - (count - 1) * stepMs;
  const n = Array.from({ length: count }, (_, i) => {
    const at = from + i * stepMs;
    const wave = 1 + 0.35 * Math.sin(i * 1.7) + 0.2 * Math.sin(i * 0.61 + 2);
    return Math.max(0, Math.round(perMinute(at + stepMs / 2) * wave * (sum ? stepMs / MIN : 1)));
  });
  return { from, stepMs, n };
}
/** Quiet days, then a rise from the first midnight (12:00 Kyiv) with a peak at each full hour. */
const night = (base: number, peak: number) => (ms: number) => {
  const h = (ms - Date.UTC(2026, 11, 31, 10)) / 3_600_000;
  if (h < 0) return base;
  const top = Math.exp(-(((h % 1) - 0.05) ** 2) / 0.02);
  return base + peak * Math.min(1, 0.25 + h / 9) * (0.45 + 0.55 * top);
};
const all = (f: (ms: number) => number, sum = true) => ({ hour: series('hour', f, sum), ten: series('ten', f, sum), minute: series('minute', f, sum) });

const rows = (list: [string, number][], k: number): CountryRow[] => list.map(([c, n]) => ({ c, people: Math.round(n * k), visits: Math.round(n * k * 1.7) }));
const COUNTRIES: [string, number][] = [['US', 412], ['UA', 368], ['GB', 141], ['DE', 118], ['PL', 97], ['FR', 83], ['AU', 71], ['NZ', 64], ['ES', 44], ['CA', 39], ['JP', 31], ['MX', 22], ['IT', 19], ['BR', 12], ['XX', 6]];

export const statsSample = (): StatsSnapshot => ({
  v: 1,
  at: SAMPLE_NOW - 25_000,
  online: { people: 347 },
  visits: {
    since: Date.UTC(2026, 11, 30, 19, 5),
    lastAt: SAMPLE_NOW - 40_000,
    today: { visits: 2589, people: 1527 },
    yesterday: { visits: 214, people: 133 },
    total: { visits: 2803, people: 1660, days: 2 },
    countriesToday: rows(COUNTRIES, 1),
    countriesTotal: rows(COUNTRIES, 1.09),
  },
  accounts: { total: 286, today: 94 },
  pass: { bought: { count: 41, cents: 28_700, today: 17 }, gifted: { count: 9, cents: 6_300, today: 4 }, refunded: { count: 2, cents: 1_400 }, freeStreamers: 6, freeAdmin: 1 },
  shares: { routeLinks: { total: 38, today: 21 }, route: { total: 27, today: 19 }, passport: { total: 12, today: 12 }, other: { total: 45, today: 40 } },
  comments: { total: 1384, today: 1109, hidden: 23 },
  charts: { comments: all(night(0.12, 5)), visits: all(night(0.15, 9)), online: all(night(3, 340), false) },
  server: { level: 'calm', cpu: 34, memory: 61, disk: 38 },
  mail: { sent: 63, ceiling: 100, fallbackSent: 0, fallbackCeiling: 1000, total: 63, totalSince: Date.UTC(2026, 11, 30, 19, 5) },
});
