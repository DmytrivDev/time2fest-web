/**
 * Імітація посилань «Поділитися графіком» (рішення власника 2026-12-18) для демо: посилання живуть у `localStorage`
 * цього браузера, правила — як у сервера (`server/src/rights/scheduleShare.ts`):
 * - одне активне посилання на власника (акаунт — за поштою, без входу — гість цього браузера); повторно — той самий id;
 * - вимкнене посилання лишається в списку й відповідає `not_found/gone`; наступне «поділитися» — новий id;
 * - читання показує ПОТОЧНИЙ графік, нік і прапор цього браузера (інший браузер посилання не знає → `not_found`).
 */
import { SCHEDULE_SHARE_ID_ALPHABET, SCHEDULE_SHARE_ID_LENGTH, isScheduleShareId } from '@time2fest/contracts';
import { safeGet, safeSet } from '@/lib/storage/safe';

export const SIM_SHARES_KEY = 't2f:sim:schedule-shares:v1';

export interface SimShare {
  id: string;
  owner: string;
  showNick: boolean;
  createdAt: number;
  disabledAt: number | null;
  opens: number;
}

export function loadShares(): SimShare[] {
  try {
    const raw = JSON.parse(safeGet('local', SIM_SHARES_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw as SimShare[]).filter((s) => s && isScheduleShareId(s.id) && typeof s.owner === 'string') : [];
  } catch {
    return [];
  }
}

export function saveShares(list: readonly SimShare[]): void {
  safeSet('local', SIM_SHARES_KEY, JSON.stringify(list));
}

/** Випадковий id тієї ж форми, що й на сервері (крипто-випадковість браузера, без перекосу). */
export function simShareId(): string {
  const size = SCHEDULE_SHARE_ID_ALPHABET.length;
  const limit = 256 - (256 % size);
  let out = '';
  while (out.length < SCHEDULE_SHARE_ID_LENGTH) {
    const bytes = new Uint8Array(SCHEDULE_SHARE_ID_LENGTH * 2);
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b >= limit) continue;
      out += SCHEDULE_SHARE_ID_ALPHABET[b % size];
      if (out.length === SCHEDULE_SHARE_ID_LENGTH) break;
    }
  }
  return out;
}
