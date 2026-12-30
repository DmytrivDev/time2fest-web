/** «Статистика» (owner decision 2026-12-30): chart buckets, the load word, the machine's numbers, the job's own faults, the view. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StatsView } from '../../src/admin/StatsView';
import { STATS_TEXT } from '../../src/admin/statsText';
import { bucketed, levelOf } from '../../src/domain/stats/series';
import type { OpsLease } from '../../src/ops/ports';
import type { RightsDb } from '../../src/rights/ports';
import { cpuTimesOf, createHostLoad, memoryUsedOf } from '../../src/stats/hostLoad';
import { createSiteStatsJob, type SiteStatsDeps } from '../../src/stats/job';
import type { StatsSnapshot } from '../../src/stats/schema';
import { SAMPLE_NOW, statsSample } from '../support/statsSample';

const NOW = Date.UTC(2026, 11, 31, 10, 7, 30);
const MIN = Math.floor(NOW / 60_000);

describe('chart buckets', () => {
  it('end with the current one; sum of events, highest level', () => {
    const rows = [{ minute: MIN, n: 2 }, { minute: MIN - 3, n: 5 }, { minute: MIN - 10, n: 7 }, { minute: MIN - 100_000, n: 9 }];
    const ten = bucketed(rows, NOW, 'ten', 'sum');
    expect(ten.n.slice(-2)).toEqual([7, 7]);
    expect(ten.n).toHaveLength(144);
    expect(ten.from + 143 * ten.stepMs).toBe(Date.UTC(2026, 11, 31, 10, 0));
    expect(bucketed(rows, NOW, 'ten', 'max').n.slice(-2)).toEqual([7, 5]);
    expect(bucketed(rows, NOW, 'minute', 'sum').n.slice(-4)).toEqual([5, 0, 0, 2]);
    expect(bucketed(rows, NOW, 'hour', 'sum').n.slice(-2)).toEqual([7, 7]);
  });
});

describe('load', () => {
  it('one word from the worst of three', () => {
    expect([levelOf(null, 50, 50), levelOf(59, 80, 80), levelOf(60, 1, 1), levelOf(1, 90, 1), levelOf(86, 1, 1), levelOf(1, 1, 95)]).toEqual(['calm', 'calm', 'busy', 'busy', 'high', 'high']);
  });
  it('reads /proc of the host; CPU is the share between two reads', async () => {
    expect(cpuTimesOf('cpu  100 0 100 700 100 0 0 0 0 0\ncpu0 1 1 1 1')).toEqual({ busy: 200, total: 1000 });
    expect(cpuTimesOf('nothing')).toBeNull();
    expect(memoryUsedOf('MemTotal: 2000 kB\nMemFree: 1 kB\nMemAvailable: 500 kB')).toBe(75);
    const stats = ['cpu 100 0 100 700 100 0 0 0', 'cpu 160 0 140 780 120 0 0 0'];
    const load = createHostLoad(async (p) => (p === '/proc/stat' ? stats.shift()! : 'MemTotal: 2000 kB\nMemAvailable: 500 kB'));
    expect((await load()).cpu).toBeNull();
    expect(await load()).toMatchObject({ cpu: 50, memory: 75 });
  });
});

describe('the job', () => {
  const make = (over: Partial<SiteStatsDeps> = {}, enabled = true) => {
    const saved: StatsSnapshot[] = [];
    const query = vi.fn(async (text: string, values?: readonly unknown[]) => {
      if (/FROM orders/.test(text)) throw new Error('canceling statement due to statement timeout');
      if (/SET snapshot/.test(text)) saved.push(JSON.parse(String(values?.[0])) as StatsSnapshot);
      return { rows: /SELECT enabled/.test(text) ? [{ enabled }] : [], rowCount: 0 };
    });
    const db = { query, tx: (fn: (q: unknown) => unknown) => fn({ query }) } as unknown as RightsDb;
    const lease: OpsLease = { acquire: async () => true, release: async () => undefined };
    const job = createSiteStatsJob({ lease, db: async () => db, online: async () => 5, mail: async () => null, host: async () => ({ cpu: 1, memory: 2, disk: 3 }), elapsed: () => 0, log: { info() {}, warn() {}, error() {} }, ...over });
    return { job, saved, query };
  };

  it('a failed block is empty, the rest is counted; at most once a minute', async () => {
    const { job, saved } = make({ online: async () => Promise.reject(new Error('down')) });
    expect(await job.run(NOW)).toMatchObject({ result: 'counted', failed: ['online', 'pass'] });
    expect(saved[0]).toMatchObject({ at: NOW, online: null, pass: null, mail: null, accounts: { total: 0, today: 0 }, server: { level: 'calm' } });
    expect(await job.run(NOW + 30_000)).toEqual({ result: 'idle' });
    expect((await job.run(NOW + 60_000)).result).toBe('counted');
  });

  it('switched off: one read and nothing else; another instance holds the lease: nothing', async () => {
    const off = make({}, false);
    expect(await off.job.run(NOW)).toEqual({ result: 'off' });
    expect(off.query.mock.calls.map((c) => c[0]).filter((t) => !t.startsWith('SET LOCAL'))).toHaveLength(1);
    const other = make({ lease: { acquire: async () => false, release: async () => undefined } });
    expect(await other.job.run(NOW)).toEqual({ result: 'not-held' });
    expect(other.query).not.toHaveBeenCalled();
  });
});

describe('the view', () => {
  const html = (over: Partial<Parameters<typeof StatsView>[0]> = {}) => renderToStaticMarkup(createElement(StatsView, { snapshot: statsSample(), enabled: true, now: SAMPLE_NOW, ...over }));

  it('says what is counted from when, keeps free passes out of the payments', () => {
    const page = html();
    expect(page).toContain(STATS_TEXT.sumOfDays);
    expect(page).toContain(STATS_TEXT.since);
    expect(page).toContain(STATS_TEXT.passFreeNote);
    expect(page).not.toMatch(/[—–]/);
  });

  it('stale, off and failed blocks are said in words', () => {
    expect(html({ now: SAMPLE_NOW + 6 * 60_000 })).toContain(STATS_TEXT.stale);
    const off = html({ enabled: false, now: SAMPLE_NOW + 6 * 60_000 });
    expect(off).toContain(STATS_TEXT.off);
    expect(off).not.toContain(STATS_TEXT.stale);
    const empty: StatsSnapshot = { v: 1, at: SAMPLE_NOW, online: null, visits: null, accounts: null, pass: null, shares: null, comments: null, charts: {}, server: null, mail: null };
    expect(html({ snapshot: empty }).split(STATS_TEXT.blockFailed).length).toBeGreaterThan(8);
  });
});
