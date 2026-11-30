'use client';

/**
 * Передстартова збірка: входу немає, але пас можна купити гостем (SPEC-17, AC-55). Цей модуль стоїть на місці
 * `@/lib/api/hooks/auth` (`resolveAlias` у `next.config.ts`), щоб спільні блоки не звертались до шва даних.
 *   - профілю немає, «мій графік» порожній;
 *   - сесію пристрою (пас, куплений гостем) читає `GET /api/auth/get-session` — лише читання: гостьову сесію (cookie) не
 *     створює; її створює сервер у мить наміру купити (`POST /api/checkout`, маршрут `subject: required`);
 *   - дії входу (код, Google, вихід) недоступні.
 */
import { parseSession, ok, fail } from '@time2fest/contracts';
import type { AuthService, Session } from '@/lib/api/contracts/auth';
import { errorOf } from '@/lib/api/http/errors';
import { createResource, useResource } from '@/lib/api/resource';
import type { ApiResult } from '@/lib/api/result';

const NO_SCHEDULE: readonly string[] = [];
const SESSION_URL = '/api/auth/get-session';

async function readSession(): Promise<ApiResult<Session>> {
  let res: Response;
  try {
    res = await fetch(SESSION_URL, { method: 'GET', credentials: 'include' });
  } catch {
    return fail('network');
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  const env = json as { ok?: unknown; value?: unknown } | null | undefined;
  if (!res.ok || !env || typeof env !== 'object' || env.ok !== true) return { ok: false, error: errorOf(json, res.status) };
  const value = parseSession(env.value) as Session | null;
  return value === null ? fail('unavailable', { message: 'invalid session response' }) : ok(value);
}

/** Сесія пристрою (кеш вкладки); оновлюється після оплати (`refreshDeviceSession`). */
export const authSession = createResource<Session, never>(() => ({ load: readSession }));

export function refreshDeviceSession(): Promise<void> {
  return authSession.refresh();
}

export interface SessionView {
  ready: boolean;
  session: Session | null;
}

export function useSession(): SessionView {
  const st = useResource(authSession);
  return { ready: st.data !== undefined, session: st.data ?? null };
}

export function useHasPass(): boolean {
  return useSession().session?.hasPass ?? false;
}

export function currentSession(): Session | null {
  return authSession.getSnapshot().data ?? null;
}

export function hasPassNow(): boolean {
  return currentSession()?.hasPass ?? false;
}

const unavailable = <T>(): Promise<ApiResult<T>> => Promise.resolve(fail('unavailable'));

/* eslint-disable @typescript-eslint/no-unused-vars -- заглушки з підписом сервісу входу */
/** Входу немає: усі дії відмовляють (вигляд, що їх викликає, у передстартовій збірці не показується). */
export const authActions = {
  requestCode: (_email: string, _intent: Parameters<AuthService['requestCode']>[1]) => unavailable<Awaited<ReturnType<AuthService['requestCode']>> extends ApiResult<infer V> ? V : never>(),
  verifyCode: (_email: string, _code: string) => unavailable<Awaited<ReturnType<AuthService['verifyCode']>> extends ApiResult<infer V> ? V : never>(),
  google: (_opts: { returnPath: string; signal?: AbortSignal }) => unavailable<Awaited<ReturnType<AuthService['google']>> extends ApiResult<infer V> ? V : never>(),
  signOut: () => unavailable<void>(),
  session: readSession,
} as const;

export function useProfile(): null {
  return null;
}

export function useSchedule(): readonly string[] {
  return NO_SCHEDULE;
}

/** Коду з «листа» (лише `sim`) немає. */
export function useDevCode(): null {
  return null;
}

