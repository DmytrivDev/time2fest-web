/**
 * SPEC-22a, architecture review A1: the edge Worker and the server share the `edge/origin-down` contract by copy (the
 * Worker cannot import the server). This test pins both copies together: registry words, alarm text layout, the R2
 * key and the staleness threshold, and a round trip Worker `nextState` → server `edgeOriginBlock`.
 */
import { describe, expect, it } from 'vitest';
import {
  buildMessage,
  EDGE_DOMAIN_TITLE,
  FAIL_THRESHOLD,
  nextState,
  ORIGIN_CHECK_KEY as WORKER_KEY,
  ORIGIN_DOWN_ACTION,
  ORIGIN_DOWN_KIND,
  ORIGIN_DOWN_MEANING,
  type OriginCheckState,
} from '../../../workers/edge/src/originCheck';
import { buildAlarmText } from '../../src/domain/ops/alarmText';
import { edgeOriginBlock, ORIGIN_CHECK_KEY, ORIGIN_CHECK_STALE_MS } from '../../src/domain/ops/edgeOriginBlock';
import { findKind } from '../../src/registries/ops';

const T0 = Date.UTC(2026, 11, 31, 21, 0, 0);
const MIN = 60_000;

describe('edge ↔ server origin-check contract (A1)', () => {
  it('the Worker words are the `edge/origin-down` registry row', () => {
    const row = findKind('edge', 'origin-down');
    expect(row).toBeDefined();
    expect(ORIGIN_DOWN_KIND).toBe('edge/origin-down');
    expect(ORIGIN_DOWN_MEANING).toBe(row!.alarm.meaning);
    expect(ORIGIN_DOWN_ACTION).toBe(row!.alarm.action);
    expect(EDGE_DOMAIN_TITLE).toBe(row!.domain.title);
  });

  it('the Worker page has the server alarm head: same environment, domain, meaning, action and `Час:` lines; `code:` detail', () => {
    const row = findKind('edge', 'origin-down')!;
    const worker = buildMessage('production', { kind: 'page', downSince: T0 - 3 * MIN, result: { ok: false, status: 502, reason: 'status' } }, T0).split('\n');
    const server = buildAlarmText({ row, kind: { source: 'edge', code: 'origin-down' }, cls: 'production', details: { status: '502' }, raisedAt: T0 }).split('\n');
    expect(worker.slice(0, 5)).toEqual(server.slice(0, 5));
    expect(worker[4]).toMatch(/^Час: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2} за Києвом · \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2} UTC$/);
    expect(worker).toContain('Деталі:');
    expect(worker).toContain(`code: ${ORIGIN_DOWN_KIND}`);
    expect(worker).toContain('status: 502');
    expect(server).toContain('status: 502');
  });

  it('same R2 key; the server stale threshold leaves room for missed cron minutes', () => {
    expect(WORKER_KEY).toBe(ORIGIN_CHECK_KEY);
    expect(ORIGIN_CHECK_STALE_MS).toBe(5 * MIN);
    expect(ORIGIN_CHECK_STALE_MS).toBeGreaterThan(FAIL_THRESHOLD * MIN);
  });

  it('round trip: the state the Worker writes reads back on the server as the same block', () => {
    let state: OriginCheckState | null = null;
    let now = T0;
    for (let i = 0; i < FAIL_THRESHOLD; i++) {
      now += MIN;
      state = nextState(state, { ok: false, status: 503, reason: 'status' }, now).state;
    }
    const failed = edgeOriginBlock(JSON.stringify(state), now + 10_000);
    expect(failed).toMatchObject({ state: 'fail', status: 503, reason: 'status', failStreak: FAIL_THRESHOLD, okStreak: 0, ageMs: 10_000 });
    expect(failed.checkedAt).toBe(new Date(now).toISOString());
    expect(failed.downSince).toBe(new Date(T0 + MIN).toISOString());

    now += MIN;
    state = nextState(state, { ok: true, status: 200, reason: null }, now).state;
    expect(edgeOriginBlock(JSON.stringify(state), now)).toMatchObject({ state: 'ok', status: 200, reason: null, failStreak: 0, okStreak: 1, paged: false });
    expect(edgeOriginBlock(JSON.stringify(state), now + ORIGIN_CHECK_STALE_MS + 1).state).toBe('no-data');
  });
});
