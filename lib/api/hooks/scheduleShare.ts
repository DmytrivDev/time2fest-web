/**
 * «Поділитися графіком» коротким посиланням (рішення власника 2026-12-18) — дії для компонентів поверх сервісу
 * `profile` шва (`http` — сервер, `sim` — демо в цьому браузері). Сторінка посилання — `/[uk|es|fr/]s/<id>`.
 * - `createScheduleShare(showNick)` — одне посилання на акаунт: повторно той самий id (з новим `showNick`). Без паса —
 *   `forbidden`.
 * - `disableScheduleShare()` — посилання перестає працювати; наступне `createScheduleShare` дасть НОВИЙ id.
 * - `fetchSharedSchedule(id)` — поточний графік за посиланням (без входу): `{nick, flagCode, schedule}` (нік прихований →
 *   `nick: null`, `flagCode: null` — показуємо «Мандрівник» без прапора), `{gone: true}` — посилання вимкнули,
 *   `{notFound: true}` — такого немає (або id невірної форми), `{error}` — мережа, ліміт, сервер недоступний.
 */
import type { ApiError } from '@time2fest/contracts';
import type { ScheduleShare, SharedSchedule } from '../contracts/profile';
import { fail, type ApiResult } from '../result';
import { getService } from '../services';

export type { ScheduleShare, SharedSchedule };

export type SharedScheduleLookup = SharedSchedule | { gone: true } | { notFound: true } | { error: ApiError };

export function createScheduleShare(showNick: boolean): Promise<ApiResult<ScheduleShare>> {
  const svc = getService('profile');
  return svc.shareSchedule ? svc.shareSchedule(showNick) : Promise.resolve(fail('unavailable'));
}

export function disableScheduleShare(): Promise<ApiResult<void>> {
  const svc = getService('profile');
  return svc.unshareSchedule ? svc.unshareSchedule() : Promise.resolve(fail('unavailable'));
}

export async function fetchSharedSchedule(id: string): Promise<SharedScheduleLookup> {
  const svc = getService('profile');
  if (!svc.sharedSchedule) return { error: { code: 'unavailable' } };
  const r = await svc.sharedSchedule(id);
  if (r.ok) return r.value;
  if (r.error.code === 'not_found') return r.error.reason === 'gone' ? { gone: true } : { notFound: true };
  return { error: r.error };
}
