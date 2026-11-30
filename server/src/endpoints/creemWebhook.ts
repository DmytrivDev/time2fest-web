/**
 * `POST /api/webhooks/creem` (SPEC-17 [П-4], [А8]; AC-14…AC-16, AC-24, EC-6, NFR-1, NFR-4): no session, no cookie,
 * `sameOriginExempt`, `rawBody`, 64 KiB, rate row `creem-webhook` by IP. Order of steps:
 * size (pipeline, 413) → `creem-signature` over the exact bytes in constant time (401 + `payments/webhook-signature`,
 * ≥10 in 10 min → `payments/webhook-signature-burst`) → only then `JSON.parse` and the envelope → an event whose
 * `object.mode` is of the other Creem mode is ignored (200, nothing stored, `payments/mode-mismatch`, S17-08) → the inbox row in one
 * transaction (a known event id or business key → 200 duplicate; a failed write → 503 so Creem retries) → inline
 * processing within 5 s (a failure or a timeout still answers 200: the `inbox-retry` job completes the row) → 200.
 */
import { randomUUID } from 'node:crypto';
import { eventModeMatches } from '../domain/payments/mode';
import { inboxStore, creemEnvelope, projectEvent } from '../payments/inbox';
import { verifyCreemSignature, webhookSecretOf } from '../payments/signature';
import type { FastStore } from '../ports';
import { rightsDbOf } from '../auth/pool';
import { paymentsProcessorOf } from './deps';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

export const CREEM_WEBHOOK_MAX_BYTES = 65_536;
/** Inline processing budget; the answer never waits longer (NFR-1: ≤2 s p99, never >10 s). */
export const INLINE_BUDGET_MS = 5_000;
const BURST_WINDOW_MS = 10 * 60_000;
const BURST_AT = 10;
const BURST_KEY = 'payments:webhook-signature-bad';

async function countBad(ctx: Ctx): Promise<number> {
  const bump = (s: FastStore) => s.incrWindow(BURST_KEY, BURST_WINDOW_MS).then((r) => r.count);
  try {
    return await bump(ctx.deps.redis);
  } catch {
    return bump(ctx.deps.memory).catch(() => 0);
  }
}

async function refuseSignature(ctx: Ctx): Promise<Outcome> {
  ctx.deps.alarm.raise({ level: 'log', source: 'payments', code: 'payments/webhook-signature' });
  const count = await countBad(ctx);
  // Exactly at the threshold: one page per 10-minute window.
  if (count === BURST_AT) ctx.deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/webhook-signature-burst', details: { count } });
  ctx.log.info({ event: 'metric', metric: 'payments.webhooks', result: 'bad-signature' });
  return failure('unauthorized');
}

const within = <T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve('timeout'), ms);
    t.unref?.();
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });

export const creemWebhookRoute: RouteRow = {
  key: 'creem-webhook',
  method: 'POST',
  path: '/api/webhooks/creem',
  needs: ['db'],
  // Not `public: true`: in this table that flag means "cacheable at the edge" and must equal `PUBLIC_ROUTES`
  // (SPEC-08 AC-23). The webhook needs no session and sets no cookie: `noDeviceCookie`, no `subject`.
  noDeviceCookie: true,
  sameOriginExempt: true,
  rawBody: true,
  maxBodyBytes: CREEM_WEBHOOK_MAX_BYTES,
  rateLimit: 'creem-webhook',
  async handler(ctx) {
    const raw = ctx.rawBody ?? Buffer.alloc(0);
    const secret = webhookSecretOf(ctx.env.vars);
    if (secret === undefined) {
      // Not configured for the active mode: nothing can be verified; Creem retries until it is.
      ctx.log.warn({ event: 'creem-webhook', result: 'no-secret' });
      return failure('unavailable');
    }
    if (!verifyCreemSignature(raw, ctx.req.headers.get('creem-signature'), secret)) return refuseSignature(ctx);

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString('utf8'));
    } catch {
      return failure('validation', { reason: 'invalid-input' });
    }
    const envelope = creemEnvelope.safeParse(parsed);
    if (!envelope.success) return failure('validation', { reason: 'invalid-input' });
    const mode = ctx.env.vars.CREEM_MODE === 'live' ? 'live' : 'test';
    if (!eventModeMatches(envelope.data.object.mode, mode)) {
      ctx.deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/mode-mismatch', details: { eventId: envelope.data.id } });
      ctx.log.info({ event: 'metric', metric: 'payments.webhooks', result: 'mode-mismatch' });
      return { ok: true, value: { state: 'ignored' } };
    }
    const now = ctx.clock.now();
    const projection = projectEvent(envelope.data, now);

    let received;
    try {
      const db = await rightsDbOf(ctx.deps);
      received = await db.tx((q) => inboxStore.receive(q, { id: randomUUID(), projection, now }));
    } catch (err) {
      ctx.log.warn({ event: 'creem-webhook', result: 'inbox-failed', eventType: projection.eventType, err });
      return failure('unavailable');
    }
    if (received.kind === 'duplicate') {
      ctx.log.info({ event: 'metric', metric: 'payments.webhooks', result: `duplicate:${received.by}` });
      return { ok: true, value: { state: 'duplicate' } };
    }

    let state: string = 'received';
    try {
      const out = await within(paymentsProcessorOf(ctx.deps).process(received.row.id), INLINE_BUDGET_MS);
      if (out !== 'timeout' && out !== 'gone') state = out;
    } catch (err) {
      // The row stays `received`; `inbox-retry` completes it (AC-24).
      ctx.log.warn({ event: 'creem-webhook', result: 'process-failed', eventType: projection.eventType, err });
    }
    return { ok: true, value: { state } };
  },
};
