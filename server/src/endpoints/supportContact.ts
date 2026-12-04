/**
 * `POST /api/support/contact`: the contact form of the public Help page. No sign-in, no subject, no captcha. Order:
 * 1. strict body (`supportContactBody`, contracts) → `validation/invalid-input` 400;
 * 2. per-client rows `support-contact-ip` (3 / 10 min) and `support-contact-ip-day` (10 / UTC day); skipped for the
 *    shared no-address bucket (as the sign-in codes);
 * 3. bot checks: a filled honeypot (`website`) or a form sent in under `SUPPORT_MIN_FILL_MS` → logged
 *    (`bot-honeypot` / `bot-fast`) and answered `{ ok: true }` with no mail and no email rows counted (the address hits
 *    stay counted, so a bot is still bounded);
 * 4. per-email rows (HMAC of the normalized address, never the address) with the same limits;
 * 5. the letter to support (`Reply-To` = sender); a failed send → `unavailable` 503 and the counted hits are given back.
 * Over a limit → `rate_limited` + `retryAfterMs`; Redis down → `unavailable` (fail-closed rows). Success → `{ ok: true }`.
 * The cross-origin rule is the default one (as `/api/checkout`): an allowed `Origin` (`T2F_ALLOWED_ORIGINS`) is required.
 * Nothing here logs the email address or the message.
 */
import { SUPPORT_MIN_FILL_MS } from '@time2fest/contracts';
import { supportContactBody, type SupportContactBodyParsed } from '@time2fest/contracts/schemas';
import { emailPepperOf } from '../auth/instance';
import { emailKey, normalizeEmail } from '../domain/auth/email';
import { supportContactMail } from '../mail/templates/supportContact';
import { checkKeyedLimit, releaseKeyedLimit, type LimitStores, type RateLimitRow } from '../platform/rateLimit';
import { DEFAULT_MAIL_FROM } from '../registries/env';
import { rateLimitRegistry } from '../registries/rateLimits';
import { failure } from './pipeline';
import type { ApiFailure, Ctx, Outcome, RouteRow } from './types';

function row(key: string): RateLimitRow {
  const found = rateLimitRegistry.find((r) => r.key === key);
  if (!found) throw new Error(`rate-limits: missing row ${key}`);
  return found;
}

const IP_ROWS = [row('support-contact-ip'), row('support-contact-ip-day')];
const EMAIL_ROWS = [row('support-contact-email'), row('support-contact-email-day')];

/** Counts one hit in each row for `key`; on a refusal gives back the hits of this call and answers the refusal. */
async function admit(rows: readonly RateLimitRow[], key: string, stores: LimitStores, nowMs: number, taken: [RateLimitRow, string][]): Promise<ApiFailure | null> {
  for (const r of rows) {
    const verdict = await checkKeyedLimit(r, key, stores, nowMs);
    taken.push([r, key]);
    if (!verdict.ok) {
      await giveBack(stores, taken, nowMs);
      return { ok: false, error: verdict.error };
    }
  }
  return null;
}

async function giveBack(stores: LimitStores, taken: readonly [RateLimitRow, string][], nowMs: number): Promise<void> {
  for (const [r, key] of taken) await releaseKeyedLimit(r, key, stores, nowMs).catch(() => {});
  (taken as [RateLimitRow, string][]).length = 0;
}

async function contact(ctx: Ctx): Promise<Outcome> {
  const body = ctx.body as SupportContactBodyParsed;
  const email = normalizeEmail(body.email);
  if (email === undefined) return failure('validation', { reason: 'invalid-input', message: 'email' });

  const stores: LimitStores = { fast: ctx.deps.redis, memory: ctx.deps.memory };
  const nowMs = ctx.clock.now();
  const taken: [RateLimitRow, string][] = [];
  const ipDay = await ctx.client.ipDay();
  if (!ipDay.startsWith('noaddr:')) {
    const refused = await admit(IP_ROWS, ipDay, stores, nowMs, taken);
    if (refused) return refused;
  }

  const honeypot = (body.website ?? '').trim() !== '';
  if (honeypot || body.elapsedMs < SUPPORT_MIN_FILL_MS) {
    ctx.log.info({ event: 'support-contact', outcome: honeypot ? 'bot-honeypot' : 'bot-fast' });
    return { ok: true, value: undefined };
  }

  const key = `e:${emailKey(email, emailPepperOf(ctx.env.vars, ctx.env.class))}`;
  const refused = await admit(EMAIL_ROWS, key, stores, nowMs, taken);
  if (refused) return refused;

  const mail = ctx.deps.mail;
  if (mail === undefined) {
    await giveBack(stores, taken, nowMs);
    return failure('unavailable');
  }
  const from = String(ctx.env.vars.T2F_MAIL_FROM ?? DEFAULT_MAIL_FROM);
  const sent = await mail.send(supportContactMail({ from, email: body.email, topic: body.topic, locale: body.locale, message: body.message }));
  if (!sent.ok) {
    await giveBack(stores, taken, nowMs);
    ctx.log.warn({ event: 'support-contact', outcome: 'mail-failed', reason: sent.reason });
    return failure('unavailable');
  }
  ctx.log.info({ event: 'support-contact', outcome: 'sent', topic: body.topic, locale: body.locale });
  return { ok: true, value: undefined };
}

export const supportContactRoute: RouteRow = {
  key: 'support-contact',
  method: 'POST',
  path: '/api/support/contact',
  needs: ['redis'],
  body: supportContactBody,
  // 5 000 characters of up to 4 UTF-8 bytes each, plus the other fields.
  maxBodyBytes: 32_768,
  handler: contact,
};
