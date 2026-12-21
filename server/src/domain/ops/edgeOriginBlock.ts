/**
 * Метрика `edge.originCheck` (SPEC-22a AC-6), чиста частина: ключ і поріг стану, який cron Worker'а краю пише в R2
 * (`workers/edge/src/originCheck.ts`), і перетворення сирого JSON на блок огляду. Читання з R2 — `ops/edgeOriginCheck.ts`.
 * Стан старший за 5 хв (або відсутній, або битий) — «немає даних від краю».
 */
export const ORIGIN_CHECK_KEY = 'ops/origin-check.json';
export const ORIGIN_CHECK_STALE_MS = 5 * 60_000;

export interface EdgeOriginBlock {
  /** `no-data` — стану немає, він битий або старший за 5 хв. */
  state: 'ok' | 'fail' | 'no-data';
  checkedAt: string | null;
  ageMs: number | null;
  status: number | null;
  reason: string | null;
  failStreak: number;
  okStreak: number;
  downSince: string | null;
  /** Тривога краю відкрита (надіслана й ще без повідомлення про відновлення). */
  paged: boolean;
}

const NO_DATA: EdgeOriginBlock = { state: 'no-data', checkedAt: null, ageMs: null, status: null, reason: null, failStreak: 0, okStreak: 0, downSince: null, paged: false };

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());
const REASONS = new Set(['timeout', 'network', 'status']);

/** Чиста функція: сирий JSON стану + «зараз» → блок огляду. */
export function edgeOriginBlock(raw: string | null, now: number): EdgeOriginBlock {
  if (raw === null) return NO_DATA;
  let v: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') return NO_DATA;
    v = parsed as Record<string, unknown>;
  } catch {
    return NO_DATA;
  }
  const checkedAt = num(v.checkedAt);
  if (checkedAt === null) return NO_DATA;
  const ageMs = Math.max(0, now - checkedAt);
  if (ageMs > ORIGIN_CHECK_STALE_MS) return { ...NO_DATA, checkedAt: iso(checkedAt), ageMs };
  const status = num(v.status);
  return {
    state: v.ok === true ? 'ok' : 'fail',
    checkedAt: iso(checkedAt),
    ageMs,
    status: status === null ? null : Math.trunc(status),
    reason: typeof v.reason === 'string' && REASONS.has(v.reason) ? v.reason : null,
    failStreak: Math.max(0, Math.floor(num(v.failStreak) ?? 0)),
    okStreak: Math.max(0, Math.floor(num(v.okStreak) ?? 0)),
    downSince: iso(num(v.downSince)),
    paged: num(v.lastPageAt) !== null,
  };
}
