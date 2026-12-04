/**
 * Reminder-mail unsubscribe (SPEC-19 [П-12], W50; AC-62, FR-PRIV-02): `GET|POST /api/unsubscribe/reminders?t=<token>`.
 * The token is opaque (`domain/notifications/unsubscribe.ts`); no sign-in, so the rows are `sameOriginExempt` (mail clients
 * post without `Origin`), `noDeviceCookie`, no `subject`, rate row `unsubscribe` by client. A valid token turns
 * `profiles.settings.reminderEmails` off through `profiles.patch`; GET answers `303` to `/account/?unsubscribed=reminders`,
 * POST (RFC 8058 one-click) answers `204`. A tampered or foreign token answers 400 and changes nothing. The token is never logged.
 */
import { decodeUnsubscribe, unsubscribeKeyOf } from '../domain/notifications/unsubscribe';
import { rightsOf } from './deps';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

const TEST_SECRET = 't2f-test-email-key-secret';
export const UNSUBSCRIBED_PATH = '/account/?unsubscribed=reminders';

/** The key of this process: `T2F_AUTH_SECRET`, or (class `test` only) the fixed secret tests compute the same key from. */
export function unsubscribeKeyOfEnv(vars: Readonly<Record<string, unknown>>, envClass: string): Buffer {
  const raw = vars.T2F_AUTH_SECRET;
  const secret = typeof raw === 'string' && raw !== '' ? raw : envClass === 'test' ? TEST_SECRET : undefined;
  if (secret === undefined) throw new Error('env: invalid T2F_AUTH_SECRET');
  return unsubscribeKeyOf(secret);
}

async function unsubscribe(ctx: Ctx): Promise<string | null> {
  const token = ctx.url.searchParams.get('t') ?? '';
  const subject = decodeUnsubscribe(token, unsubscribeKeyOfEnv(ctx.env.vars, ctx.env.class));
  if (subject === null) return null;
  const out = await rightsOf(ctx.deps).profiles.patch(subject, { settings: { reminderEmails: false } }, '');
  return out.ok ? subject : null;
}

const common = {
  path: '/api/unsubscribe/reminders',
  needs: ['db'] as const,
  noDeviceCookie: true as const,
  sameOriginExempt: true as const,
  rateLimit: 'unsubscribe',
};

export const unsubscribeRoutes: readonly RouteRow[] = [
  {
    ...common,
    key: 'unsubscribe-reminders-get',
    method: 'GET',
    async handler(ctx): Promise<Outcome> {
      if ((await unsubscribe(ctx)) === null) return failure('validation', { reason: 'invalid-token' });
      return new Response(null, { status: 303, headers: { Location: UNSUBSCRIBED_PATH, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    },
  },
  {
    ...common,
    key: 'unsubscribe-reminders-post',
    method: 'POST',
    async handler(ctx): Promise<Outcome> {
      if ((await unsubscribe(ctx)) === null) return failure('validation', { reason: 'invalid-token' });
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    },
  },
];
