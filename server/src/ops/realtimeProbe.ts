/**
 * Перевірка realtime (SPEC-22a AC-8…AC-11), ring 3 — лише порти, годинник стінний. Раз на 30 с під орендою
 * `ops-realtime` питає API Centrifugo (`info`); рішення про тривогу — чиста функція `nextRealtimeState`.
 * Метрика `realtime.check` — останній стан, який бачив цей процес.
 * Серія невдач (streak) живе в пам'яті процесу: коли оренду перебирає інший процес, він рахує з нуля, тож тривога
 * може прийти на кілька перевірок пізніше. Прийнятно: 31.12 працює один вузол (рецензія архітектури A5).
 */
import { initialRealtimeState, nextRealtimeState, type RealtimeProbeState } from '../domain/ops/realtimeProbe';
import type { Alarm } from '../ports';
import type { CentrifugoInfoApi } from '../realtime/ports';
import type { OpsLease } from './ports';

export const REALTIME_EVERY_MS = 30_000;
const LEASE_TTL_MS = 90_000;

/** Клієнт перевірки; у тестах підміняється, тож Docker зупиняти не треба. */
export type RealtimeProbeClient = CentrifugoInfoApi;

export interface RealtimeCheckStatus {
  state: 'unknown' | 'ok' | 'down';
  lastCheckAt: number | null;
  failStreak: number;
  downSince: number | null;
}

export type RealtimeProbeOutcome = { result: 'idle' | 'off' | 'not-held' } | { result: 'ran'; ok: boolean; raised: boolean; recoveredAfterMs: number | null };

export interface RealtimeProbeJob {
  run(now: number): Promise<RealtimeProbeOutcome>;
  status(): RealtimeCheckStatus;
  release(): Promise<void>;
}

export interface RealtimeProbeDeps {
  lease: OpsLease;
  alarm: Alarm;
  /** Читається щоразу: тести підміняють `deps.realtimeApi` після `createDeps`. */
  client: () => RealtimeProbeClient | undefined;
}

export function createRealtimeProbeJob(deps: RealtimeProbeDeps): RealtimeProbeJob {
  let state: RealtimeProbeState = initialRealtimeState;
  let lastAt: number | undefined;
  let lastOk: boolean | undefined;
  return {
    async run(now) {
      const client = deps.client();
      if (!client) return { result: 'off' };
      if (lastAt !== undefined && Math.abs(now - lastAt) < REALTIME_EVERY_MS) return { result: 'idle' };
      if (!(await deps.lease.acquire('ops-realtime', LEASE_TTL_MS))) return { result: 'not-held' };
      lastAt = now;
      const ok = (await client.info().catch(() => 'unavailable' as const)) === 'ok';
      lastOk = ok;
      const d = nextRealtimeState(state, ok, now);
      state = d.state;
      if (d.raise) deps.alarm.raise({ level: 'page', source: 'realtime', code: 'realtime/unavailable', details: { fails: state.fails } });
      if (d.recoveredAfterMs !== null) deps.alarm.raise({ level: 'log', source: 'realtime', code: 'realtime/recovered', details: { downtimeMs: d.recoveredAfterMs } });
      return { result: 'ran', ok, raised: d.raise, recoveredAfterMs: d.recoveredAfterMs };
    },
    status() {
      return { state: lastOk === undefined ? 'unknown' : lastOk ? 'ok' : 'down', lastCheckAt: lastAt ?? null, failStreak: state.fails, downSince: state.downSince };
    },
    async release() {
      await deps.lease.release('ops-realtime').catch(() => {});
    },
  };
}
