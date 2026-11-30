/**
 * Розбір відповіді-помилки сервера в `ApiError` — спільне для адаптерів `http`. Окремий модуль без адрес входу: передстартова
 * збірка підміняє `http/auth` (там адреси `/api/auth/*`), а чат і оплата мусять мати `errorOf`, не тягнучи їх у пакет.
 */
import type { ApiError, ApiErrorCode } from '@time2fest/contracts';

export const ERROR_CODES: readonly ApiErrorCode[] = [
  'network',
  'unavailable',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'rate_limited',
  'validation',
  'unknown',
];

function errorFromStatus(status: number): ApiError {
  if (status === 429) return { code: 'rate_limited' };
  if (status === 400 || status === 422) return { code: 'validation' };
  if (status === 401) return { code: 'unauthorized' };
  if (status === 403) return { code: 'forbidden' };
  if (status === 404) return { code: 'not_found' };
  return { code: 'unavailable', message: `auth → ${status}` };
}

/** `{ok:false, error}` сервера → `ApiError` (лише відомі поля). */
export function errorOf(body: unknown, status: number): ApiError {
  const e = (body as { error?: unknown } | null)?.error;
  if (!e || typeof e !== 'object') return errorFromStatus(status);
  const raw = e as Record<string, unknown>;
  if (typeof raw.code !== 'string' || !ERROR_CODES.includes(raw.code as ApiErrorCode)) return errorFromStatus(status);
  const out: ApiError = { code: raw.code as ApiErrorCode };
  if (typeof raw.reason === 'string') out.reason = raw.reason;
  if (typeof raw.retryAfterMs === 'number') out.retryAfterMs = raw.retryAfterMs;
  if (typeof raw.attemptsLeft === 'number') out.attemptsLeft = raw.attemptsLeft;
  return out;
}
