/**
 * Адаптер `http` домену «Стрімери» (SPEC-27): `credentials: 'include'`, конверт `{ok, value}`, помилки - `errorOf`,
 * відповіді перевіряють охоронці без zod (`lib/streamers/guard`).
 */
import { APPLY_PATH, APPLY_TRAP, type StreamersService } from '../contracts/streamers';
import { fail, ok, type ApiResult } from '../result';
import { parseDirectory, parseInvite, parseInviteClaim, parseMyStreamer } from '@/lib/streamers/guard';
import { errorOf } from './errors';
import { siteFetch } from './siteFetch';

export const STREAMERS_URLS = {
  directory: '/api/streamers',
  me: '/api/me/streamer',
  avatar: '/api/me/streamer/avatar',
  beat: '/api/me/streamer/beat',
  inviteLookup: '/api/streamers/invite/lookup',
  inviteClaim: '/api/streamers/invite/claim',
  apply: APPLY_PATH,
} as const;

export function createHttpStreamers(options: { fetch?: typeof fetch } = {}): StreamersService {
  const doFetch: typeof fetch = options.fetch ?? ((input, init) => siteFetch(input, init));

  async function call<T>(url: string, init: RequestInit, parse: (value: unknown) => T | undefined): Promise<ApiResult<T>> {
    let res: Response;
    try {
      res = await doFetch(url, { credentials: 'include', ...init });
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
    const value = parse(env.value);
    return value === undefined ? fail('unavailable', { message: `invalid ${url} response` }) : ok(value);
  }

  const json = (method: 'POST' | 'PATCH', body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const mine = (v: unknown) => parseMyStreamer(v) ?? undefined;

  return {
    directory: () => call(STREAMERS_URLS.directory, { method: 'GET' }, (v) => parseDirectory(v) ?? undefined),
    me: () => call(STREAMERS_URLS.me, { method: 'GET' }, (v) => (v === null ? null : mine(v))),
    update: (patch) => call(STREAMERS_URLS.me, json('PATCH', patch), mine),
    putAvatar: (image) => call(STREAMERS_URLS.avatar, { method: 'PUT', headers: { 'content-type': image.type }, body: image }, mine),
    removeAvatar: () => call(STREAMERS_URLS.avatar, { method: 'DELETE' }, mine),
    beat: () =>
      call(STREAMERS_URLS.beat, json('POST', {}), (v) => {
        const next = (v as { nextBeatMs?: unknown } | null)?.nextBeatMs;
        return typeof next === 'number' && next > 0 ? { nextBeatMs: next } : undefined;
      }),
    inviteLookup: (code) => call(STREAMERS_URLS.inviteLookup, json('POST', { code }), (v) => parseInvite(v) ?? undefined),
    inviteClaim: (code) => call(STREAMERS_URLS.inviteClaim, json('POST', { code }), (v) => parseInviteClaim(v) ?? undefined),
    apply: ({ trap, ...input }) =>
      call(STREAMERS_URLS.apply, json('POST', { ...input, [APPLY_TRAP]: trap }), (v) =>
        (v as { status?: unknown } | null)?.status === 'received' ? { status: 'received' as const } : undefined,
      ),
  };
}
