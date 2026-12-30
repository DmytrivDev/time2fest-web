/**
 * The background job `site-stats` («Статистика», owner decision 2026-12-30), ring 3: once a minute one instance (lease
 * `ops-stats`) counts everything the page shows and stores it as one ready snapshot; the page only reads it. Blocks run one
 * after another on one connection and fail alone: a failed one is `null` in the snapshot. Switched off - one tiny read a minute.
 */
import { chartOf, levelOf, LOOK_BACK_MINUTES, MINUTE_MS } from '../domain/stats/series';
import { kyivLocalToUtc, utcToKyivLocal } from '../domain/unattended/kyiv';
import type { MailCountsToday } from '../mail/ports';
import type { OpsLease } from '../ops/ports';
import type { Logger } from '../ports';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { HostLoad } from './hostLoad';
import type { StatsSnapshot } from './schema';
import * as store from './store';

export const STATS_EVERY_MS = 60_000;
const LEASE_TTL_MS = 3 * STATS_EVERY_MS;

export type SiteStatsOutcome = { result: 'idle' | 'not-held' | 'off' } | { result: 'counted'; failed: string[]; tookMs: number };

export interface SiteStatsJob {
  run(now: number): Promise<SiteStatsOutcome>;
  release(): Promise<void>;
}

export interface SiteStatsDeps {
  lease: OpsLease;
  db: () => Promise<RightsDb>;
  /** People with an open page right now; `null` - realtime did not answer. */
  online: () => Promise<number | null>;
  mail: () => Promise<MailCountsToday | null>;
  host: () => Promise<HostLoad>;
  /** Milliseconds that never go back (how long a pass takes). */
  elapsed: () => number;
  log: Logger;
}

export const kyivDayOf = (ms: number): string => utcToKyivLocal(ms).slice(0, 10);

export function createSiteStatsJob(deps: SiteStatsDeps): SiteStatsJob {
  let lastAt: number | undefined;
  let running = false;

  async function count(db: RightsDb, now: number): Promise<SiteStatsOutcome> {
    const began = deps.elapsed();
    const failed: string[] = [];
    const block = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
      try {
        return await run();
      } catch {
        failed.push(name);
        return null;
      }
    };
    const query = <T>(name: string, run: (q: RightsQuery) => Promise<T>): Promise<T | null> => block(name, () => store.limited(db, run));

    const minute = Math.floor(now / MINUTE_MS);
    const from = minute - LOOK_BACK_MINUTES;
    const today = kyivDayOf(now);
    const dayStart = kyivLocalToUtc(`${today}T00:00`) ?? now;
    const yesterday = kyivDayOf(dayStart - 1);

    const people = await block('online', deps.online);
    if (people !== null) await query('online-save', (q) => store.saveMinutes(q, [{ metric: 'online', minute, n: people }]));
    const visits = await query('visits', (q) => store.visitsOf(q, today, yesterday));
    const accounts = await query('accounts', (q) => store.accountsOf(q, dayStart));
    const pass = await query('pass', (q) => store.passOf(q, dayStart));
    const shares = await query('shares', (q) => store.sharesOf(q, today, dayStart));

    const written = await query('comment-minutes', (q) => store.commentMinutes(q, from));
    const perDay = (day: string, start: number, end: number): store.DayRow => ({
      day,
      metric: 'comments',
      country: '*',
      n: (written ?? []).filter((r) => r.minute * MINUTE_MS >= start && r.minute * MINUTE_MS < end).reduce((a, r) => a + r.n, 0),
      people: 0,
    });
    const recent = [perDay(yesterday, kyivLocalToUtc(`${yesterday}T00:00`) ?? dayStart, dayStart), perDay(today, dayStart, Number.POSITIVE_INFINITY)].filter((r) => r.n > 0);
    const comments = written ? await query('comments', (q) => store.commentsOf(q, today, recent)) : null;
    const visitMinutes = await query('visit-minutes', (q) => store.minutesOf(q, 'visits', from));
    const onlineMinutes = await query('online-minutes', (q) => store.minutesOf(q, 'online', from));

    const letters = await block('mail', deps.mail);
    const mail = letters
      ? await query('mail-total', async (q) => {
          const sent = letters.primary.sent + letters.fallback.sent;
          if (sent > 0) await store.saveDays(q, [{ day: new Date(now).toISOString().slice(0, 10), metric: 'mail', country: '*', n: sent, people: 0 }]);
          const all = await store.mailTotalOf(q);
          return {
            sent: letters.primary.sent,
            ceiling: letters.primary.ceiling,
            fallbackSent: letters.fallback.sent,
            fallbackCeiling: letters.fallback.ceiling,
            total: all.total,
            totalSince: all.since,
          };
        })
      : null;
    const load = await block('server', deps.host);

    const snapshot: StatsSnapshot = {
      v: 1,
      at: now,
      online: people === null ? null : { people },
      visits,
      accounts,
      pass,
      shares,
      comments,
      charts: {
        ...(written ? { comments: chartOf(written, now, 'sum') } : {}),
        ...(visitMinutes ? { visits: chartOf(visitMinutes, now, 'sum') } : {}),
        ...(onlineMinutes ? { online: chartOf(onlineMinutes, now, 'max') } : {}),
      },
      server: load ? { level: levelOf(load.cpu, load.memory, load.disk), ...load } : null,
      mail,
    };
    await store.limited(db, (q) => store.saveSnapshot(q, snapshot));
    if (minute % 60 === 0) await query('prune', (q) => store.pruneMinutes(q, minute));
    const tookMs = Math.round(deps.elapsed() - began);
    if (failed.length > 0) deps.log.warn({ event: 'site-stats', failed: failed.join(','), tookMs });
    return { result: 'counted', failed, tookMs };
  }

  return {
    async run(now) {
      if (running || (lastAt !== undefined && Math.abs(now - lastAt) < STATS_EVERY_MS)) return { result: 'idle' };
      if (!(await deps.lease.acquire('ops-stats', LEASE_TTL_MS))) return { result: 'not-held' };
      lastAt = now;
      running = true;
      try {
        const db = await deps.db();
        if (!(await store.limited(db, store.isEnabled))) return { result: 'off' };
        return await count(db, now);
      } finally {
        running = false;
      }
    },
    async release() {
      await deps.lease.release('ops-stats').catch(() => {});
    },
  };
}
