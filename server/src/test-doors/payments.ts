/**
 * Payments test doors (SPEC-17 W32; AC-45, AC-14 — they replace the old payment-provider stub door). Part of the doors module, so
 * they exist only in the `test` class with `T2F_TEST_DOORS=1` (404 elsewhere):
 * - `POST /api/_test/payments-config` `{fakeBase?, webhookUrl?}` — `fakeBase` (a loopback URL of `fakes/creem`, `null` =
 *   back to the env) points every Creem client of the process at the fake; the fake is then told to deliver its signed
 *   webhooks to `webhookUrl` (loopback; default: this server's `/api/webhooks/creem`). The fake must sign with the
 *   server's `CREEM_WEBHOOK_SECRET_TEST` and accept its `CREEM_API_KEY_TEST` (start it with `--api-key` /
 *   `--webhook-secret`, or run the server with the fake's values). Answers `{mode, fakeBase, creem: 'on'|'off'}`.
 * - `POST /api/_test/payments-tick` `{job, now?}` — one forced run of a payments runner job (`health`, `inbox-retry`,
 *   `refund-retry`, `consent-mail-retry`, `expire`, `reconcile`) at a substitute server-clock `now` (ISO; default the
 *   test clock), answering `{jobs: {<job>: 'ran'|'busy'|'failed'|'not-due'}}`.
 * `clearPaymentsTables` (the `reset` door): orders and payment events emptied, the Creem base back to the env, the
 * autopause / card-testing / reconcile marks dropped (the fast-store keys also go with the prefix wipe).
 */
import { z } from 'zod';
import { rightsDbOf } from '../auth/pool';
import { autopauseOf, cardTestingOf, creemOf, creemTestBaseOf, paymentsRunnerOf, reconcileOf, setCreemTestBase } from '../endpoints/deps';
import { failure } from '../endpoints/pipeline';
import type { Deps } from '../endpoints/types';
import { isLoopbackUrl } from '../platform/env';
import type { DoorRow } from './registry';

export const PAYMENTS_DOOR_JOBS = ['consent-mail-retry', 'expire', 'health', 'inbox-retry', 'reconcile', 'refund-retry'] as const;

const loopback = z
  .string()
  .max(512)
  .refine((v) => isLoopbackUrl(v) && /^https?:/.test(v), 'loopback http(s) URL');

export const PaymentsConfigBodySchema = z
  .object({
    fakeBase: loopback.nullable().optional(),
    webhookUrl: loopback.optional(),
  })
  .strict();

export const PaymentsTickBodySchema = z
  .object({
    job: z.enum(PAYMENTS_DOOR_JOBS),
    now: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

const modeOf = (deps: Deps): 'test' | 'live' => (deps.env.vars.CREEM_MODE === 'live' ? 'live' : 'test');

export const paymentsConfigDoor: DoorRow = {
  key: 'payments-config',
  method: 'POST',
  path: '/api/_test/payments-config',
  body: PaymentsConfigBodySchema,
  async handler(ctx) {
    const body = ctx.body as z.infer<typeof PaymentsConfigBodySchema>;
    if (body.fakeBase !== undefined) setCreemTestBase(body.fakeBase === null ? null : body.fakeBase.replace(/\/+$/, ''));
    const base = creemTestBaseOf();
    if (body.fakeBase && base !== null) {
      const webhookUrl = body.webhookUrl ?? new URL('/api/webhooks/creem', ctx.url.origin).toString();
      const res = await fetch(`${base}/_control/creem`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ webhookUrl }),
        signal: AbortSignal.timeout(5_000),
      }).catch(() => null);
      if (res === null || !res.ok) return failure('unavailable', { reason: 'fake-unreachable' });
    }
    return { ok: true, value: { mode: modeOf(ctx.deps), fakeBase: base, creem: creemOf(ctx.deps) === undefined ? 'off' : 'on' } };
  },
};

export const paymentsTickDoor: DoorRow = {
  key: 'payments-tick',
  method: 'POST',
  path: '/api/_test/payments-tick',
  body: PaymentsTickBodySchema,
  async handler(ctx) {
    const { job, now } = ctx.body as z.infer<typeof PaymentsTickBodySchema>;
    const at = now === undefined ? ctx.deps.clock.now() : Date.parse(now);
    return { ok: true, value: { jobs: await paymentsRunnerOf(ctx.deps).tick(at, [job]) } };
  },
};

export const paymentsDoors: readonly DoorRow[] = [paymentsConfigDoor, paymentsTickDoor];

/** The `reset` door's payments part (see the header): over the served deps and the composition root's (the ticker's). */
export async function clearPaymentsTables(served: Deps, root: Deps): Promise<void> {
  setCreemTestBase(null);
  for (const d of new Set([served, root])) {
    await Promise.all([autopauseOf(d).reset(), cardTestingOf(d).reset(), reconcileOf(d).reset()]);
  }
  if (!served.auth) return;
  const db = await rightsDbOf(served);
  await db.query('DELETE FROM payment_events', []);
  await db.query('DELETE FROM orders', []);
  for (const t of ['streamer_avatars', 'streamers', 'streamer_invites']) await db.query(`DELETE FROM ${t}`, []);
}
