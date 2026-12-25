/**
 * Wakes the cloud Claude agent that judges found streams (SPEC-21b), ring 4: one POST to the API trigger of its cloud
 * task (https://platform.claude.com/docs/en/api/claude-code/routines-fire). Each success starts a NEW session, there is
 * no idempotency, so a request is never repeated here. The text says only how many videos wait: the agent reads them
 * through our own agent API. No URL, token or body is ever logged or put into a result.
 */
import type { FireJudge } from '../live/reviewPorts';

export const FIRE_URL_PATTERN = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_-]{1,128}\/fire$/;
const API_VERSION = '2026-10-21';
const TIMEOUT_MS = 20_000;
const RETRY_MAX_MS = 3_600_000;

export function createCloudFire(o: { url: string; token: string; fetch?: typeof fetch }): FireJudge {
  if (!FIRE_URL_PATTERN.test(o.url)) throw new Error('env: invalid T2F_STREAM_REVIEW_FIRE_URL');
  const doFetch = o.fetch ?? globalThis.fetch;
  return async (count) => {
    try {
      const res = await doFetch(o.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${o.token}`, 'anthropic-version': API_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify({ text: `Нові відео чекають на перевірку: ${count}.` }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      });
      await res.body?.cancel().catch(() => undefined);
      if (res.ok) return { ok: true };
      const retry = Number(res.headers.get('retry-after'));
      return { ok: false, status: res.status, ...(retry > 0 ? { retryAfterMs: Math.min(retry * 1_000, RETRY_MAX_MS) } : {}) };
    } catch {
      return { ok: false };
    }
  };
}
