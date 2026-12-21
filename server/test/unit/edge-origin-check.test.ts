// SPEC-22a AC-6: the `edge.originCheck` metric — the edge cron's R2 state shown in «Моніторинг»; older than 5 min → no data.
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { ObjectStore } from '../../src/catalog/ports';
import { edgeOriginBlock, ORIGIN_CHECK_KEY, ORIGIN_CHECK_STALE_MS } from '../../src/domain/ops/edgeOriginBlock';
import { readOriginCheckRaw } from '../../src/ops/edgeOriginCheck';
import { buildOverview, type OverviewSources } from '../../src/ops/overview';
import { OverviewSchema } from '../../src/ops/overviewSchema';
import { findKind } from '../../src/registries/ops';

const NOW = Date.UTC(2026, 11, 31, 21, 0, 0);
const state = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ checkedAt: NOW - 30_000, ok: false, status: 503, reason: 'status', failStreak: 4, okStreak: 0, downSince: NOW - 4 * 60_000, lastPageAt: NOW - 60_000, ...over });

describe('edgeOriginBlock (AC-6)', () => {
  it('a fresh failed state: fail, streak, status, since when, paged', () => {
    expect(edgeOriginBlock(state(), NOW)).toEqual({
      state: 'fail',
      checkedAt: new Date(NOW - 30_000).toISOString(),
      ageMs: 30_000,
      status: 503,
      reason: 'status',
      failStreak: 4,
      okStreak: 0,
      downSince: new Date(NOW - 4 * 60_000).toISOString(),
      paged: true,
    });
  });

  it('a fresh good state: ok', () => {
    const b = edgeOriginBlock(state({ ok: true, status: 200, reason: null, failStreak: 0, okStreak: 7, downSince: null, lastPageAt: null }), NOW);
    expect(b).toMatchObject({ state: 'ok', okStreak: 7, downSince: null, paged: false });
  });

  it('older than 5 min → «no data from edge» (the last check time is still shown)', () => {
    expect(edgeOriginBlock(state({ checkedAt: NOW - ORIGIN_CHECK_STALE_MS }), NOW).state).toBe('fail');
    const stale = edgeOriginBlock(state({ checkedAt: NOW - ORIGIN_CHECK_STALE_MS - 1 }), NOW);
    expect(stale).toMatchObject({ state: 'no-data', failStreak: 0, paged: false, status: null });
    expect(stale.checkedAt).toBe(new Date(NOW - ORIGIN_CHECK_STALE_MS - 1).toISOString());
  });

  it('absent, broken or foreign JSON → no data; unknown reasons are dropped', () => {
    for (const raw of [null, '', '{', 'null', '[]', '{"ok":true}']) expect(edgeOriginBlock(raw, NOW).state, String(raw)).toBe('no-data');
    expect(edgeOriginBlock(state({ reason: 'https://x.invalid/secret' }), NOW).reason).toBeNull();
  });
});

describe('readOriginCheckRaw', () => {
  it('reads `<prefix>ops/origin-check.json` through the object store', async () => {
    const keys: string[] = [];
    const store: ObjectStore = {
      put: async () => undefined,
      get: async (key) => {
        keys.push(key);
        return Readable.from([Buffer.from(state())]);
      },
    };
    expect(await readOriginCheckRaw(store, 'rehearsal/')).toBe(state());
    expect(keys).toEqual([`rehearsal/${ORIGIN_CHECK_KEY}`]);
  });

  it('no store, no `get`, no prefix or no object → null', async () => {
    expect(await readOriginCheckRaw(undefined, 'rehearsal/')).toBeNull();
    expect(await readOriginCheckRaw({ put: async () => undefined }, 'rehearsal/')).toBeNull();
    expect(await readOriginCheckRaw({ put: async () => undefined, get: async () => null }, 'rehearsal/')).toBeNull();
    expect(await readOriginCheckRaw({ put: async () => undefined, get: async () => null }, undefined)).toBeNull();
  });
});

describe('overview `edge` block', () => {
  const failing = async () => {
    throw new Error('x');
  };
  const sources = (over: Partial<OverviewSources>): OverviewSources => ({
    now: () => NOW,
    env: 'test',
    openPageAlarms: async () => [],
    logAlarms: async () => [],
    time: failing,
    scheduler: failing,
    catalog: failing,
    site: failing,
    live: failing,
    moderation: failing,
    backups: failing,
    telegram: failing,
    spend: failing,
    ...over,
  });

  it('carries the edge state and validates against the schema; no source → no data, not an error', async () => {
    const o = await buildOverview(sources({ edgeOriginCheck: async () => state() }));
    expect(o.blocks.edge).toMatchObject({ state: 'fail', failStreak: 4 });
    expect(OverviewSchema.safeParse(o).success).toBe(true);
    const none = await buildOverview(sources({}));
    expect(none.blocks.edge?.state).toBe('no-data');
    expect(none.errors).not.toContain('edge');
  });

  it('a failing R2 read makes only the edge block unavailable', async () => {
    const o = await buildOverview(sources({ edgeOriginCheck: failing }));
    expect(o.blocks.edge).toBeNull();
    expect(o.errors).toContain('edge');
  });

  it('the `edge` registry row is no longer reserved and its metric is not pending', () => {
    const edge = findKind('edge', 'origin-down');
    expect(edge?.domain.reserved).toBeUndefined();
    expect(edge?.domain.metrics).toEqual([{ key: 'edge.originCheck', title: 'Зовнішня перевірка сервера' }]);
  });
});
