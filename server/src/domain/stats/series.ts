/** Pure arithmetic of the «Статистика» page: chart buckets and the load word. Ring 1. */
import type { ChartStep, LoadLevel, Series } from '../../stats/schema';

export const MINUTE_MS = 60_000;

/** What each switch of the chart shows: bucket size in minutes and how many. */
export const STEPS: Readonly<Record<ChartStep, { minutes: number; buckets: number }>> = {
  hour: { minutes: 60, buckets: 48 },
  ten: { minutes: 10, buckets: 144 },
  minute: { minutes: 1, buckets: 120 },
};
/** The longest look back of the charts, minutes. */
export const LOOK_BACK_MINUTES = 48 * 60;

/** Buckets ending with the one `now` is in. `sum` - events per bucket; `max` - the highest level seen in it. */
export function bucketed(rows: readonly { minute: number; n: number }[], now: number, step: ChartStep, how: 'sum' | 'max'): Series {
  const { minutes, buckets } = STEPS[step];
  const last = Math.floor(now / MINUTE_MS / minutes);
  const first = last - buckets + 1;
  const n = new Array<number>(buckets).fill(0);
  for (const r of rows) {
    const i = Math.floor(r.minute / minutes) - first;
    if (i < 0 || i >= buckets) continue;
    n[i] = how === 'sum' ? n[i]! + r.n : Math.max(n[i]!, r.n);
  }
  return { from: first * minutes * MINUTE_MS, stepMs: minutes * MINUTE_MS, n };
}

export const chartOf = (rows: readonly { minute: number; n: number }[], now: number, how: 'sum' | 'max'): Record<ChartStep, Series> => ({
  hour: bucketed(rows, now, 'hour', how),
  ten: bucketed(rows, now, 'ten', how),
  minute: bucketed(rows, now, 'minute', how),
});

/** One word for the owner: the worst of the three. Memory and disk matter only near their end. */
export function levelOf(cpu: number | null, memory: number, disk: number): LoadLevel {
  if ((cpu ?? 0) > 85 || memory > 92 || disk > 92) return 'high';
  if ((cpu ?? 0) >= 60 || memory > 85 || disk > 85) return 'busy';
  return 'calm';
}
