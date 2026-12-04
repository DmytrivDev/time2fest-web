/**
 * Cloudflare Turnstile server-side check (support contact form), ring 4: ONE `POST` form-encoded
 * (`secret`, `response`, `remoteip` when given) to `siteverify`. `success: true` → `ok`; a 2xx answer without it →
 * `failed`; a network error, timeout or non-2xx → `unavailable`. The secret and the token are never logged or thrown.
 */
import type { CaptchaVerifier } from '../support/ports';

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5_000;

export interface TurnstileOptions {
  secret: string;
  /** Tests point it at a fake; default `TURNSTILE_VERIFY_URL`. */
  url?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function createTurnstileVerifier(opts: TurnstileOptions): CaptchaVerifier {
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    async verify(token, remoteIp) {
      const form = new URLSearchParams({ secret: opts.secret, response: token });
      if (remoteIp !== undefined && remoteIp !== '') form.set('remoteip', remoteIp);
      let res: Response;
      try {
        res = await doFetch(opts.url ?? TURNSTILE_VERIFY_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
          signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS),
        });
      } catch {
        return 'unavailable';
      }
      if (!res.ok) return 'unavailable';
      const body = (await res.json().catch(() => null)) as { success?: unknown } | null;
      if (body === null) return 'unavailable';
      return body.success === true ? 'ok' : 'failed';
    },
  };
}

/** The verifier of a process: built only with `TURNSTILE_SECRET_KEY`; absent → the contact route answers 503. */
export function turnstileFromEnv(vars: Readonly<Record<string, unknown>>): CaptchaVerifier | undefined {
  const secret = vars.TURNSTILE_SECRET_KEY;
  return typeof secret === 'string' && secret !== '' ? createTurnstileVerifier({ secret }) : undefined;
}
