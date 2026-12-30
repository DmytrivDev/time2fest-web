/**
 * The «Статистика» snapshot (owner decision 2026-12-30): what the background job stores once a minute and the owner's page
 * reads as is. Numbers only - no names, emails, comment texts, addresses or identifiers. A block whose source failed is
 * `null`; the page then says so for that block alone. Pure types (used by the browser component too).
 */

/** Values per bucket, the first one starting at `from` (epoch ms); the last bucket is still filling. */
export interface Series {
  from: number;
  stepMs: number;
  n: number[];
}

export const CHART_METRICS = ['comments', 'visits', 'online'] as const;
export type ChartMetric = (typeof CHART_METRICS)[number];
export const CHART_STEPS = ['hour', 'ten', 'minute'] as const;
export type ChartStep = (typeof CHART_STEPS)[number];

export interface CountryRow {
  /** ISO 3166-1 alpha-2, or `XX` - the country is not known. */
  c: string;
  visits: number;
  /** One day - estimated people; all time - the sum of the daily figures. */
  people: number;
}

export interface DayCount {
  visits: number;
  people: number;
}

export type LoadLevel = 'calm' | 'busy' | 'high';

export interface StatsSnapshot {
  v: 1;
  /** When the job computed it (epoch ms). */
  at: number;
  online: { people: number } | null;
  visits: {
    /** The first minute anything was counted; `null` - nothing yet. */
    since: number | null;
    /** When the edge last delivered its counts; `null` - never. */
    lastAt: number | null;
    today: DayCount;
    yesterday: DayCount | null;
    total: DayCount & { days: number };
    countriesToday: CountryRow[];
    countriesTotal: CountryRow[];
  } | null;
  accounts: { total: number; today: number } | null;
  pass: {
    bought: { count: number; cents: number; today: number };
    gifted: { count: number; cents: number; today: number };
    refunded: { count: number; cents: number };
    freeStreamers: number;
    freeAdmin: number;
  } | null;
  shares: {
    /** Route links created since the feature exists, and today. */
    routeLinks: { total: number; today: number };
    /** Finished «Поділитись» actions counted by the edge since the counter is on. */
    route: { total: number; today: number };
    passport: { total: number; today: number };
    other: { total: number; today: number };
  } | null;
  comments: { total: number; today: number; hidden: number } | null;
  charts: Partial<Record<ChartMetric, Record<ChartStep, Series>>>;
  server: {
    level: LoadLevel;
    /** Percent of all cores over the last minute; `null` on the first pass. */
    cpu: number | null;
    memory: number;
    disk: number;
  } | null;
  mail: { sent: number; ceiling: number; fallbackSent: number; fallbackCeiling: number; total: number; totalSince: number | null } | null;
}

/** `GET /cms-api/stats`. */
export interface StatsAnswer {
  enabled: boolean;
  snapshot: StatsSnapshot | null;
}
