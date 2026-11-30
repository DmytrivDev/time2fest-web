/**
 * Creem webhook signature (SPEC-17 [П-4], [А8]; AC-15, NFR-4), ring 3: the `creem-signature` header is the lowercase
 * hex HMAC-SHA256 of the raw body under the webhook secret of the active mode. Compared in constant time after a
 * length check; nothing in the body is read before this returns true.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const HEX64 = /^[0-9a-f]{64}$/;

export function creemSignature(raw: Uint8Array, secret: string): string {
  return createHmac('sha256', secret).update(raw).digest('hex');
}

export function verifyCreemSignature(raw: Uint8Array, header: string | null, secret: string): boolean {
  if (header === null || secret === '') return false;
  const given = header.trim().toLowerCase();
  if (!HEX64.test(given)) return false;
  const want = Buffer.from(creemSignature(raw, secret), 'hex');
  const got = Buffer.from(given, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The webhook secret of the active mode (names only: `CREEM_WEBHOOK_SECRET_TEST` / `CREEM_WEBHOOK_SECRET`). */
export function webhookSecretOf(vars: Readonly<Record<string, unknown>>): string | undefined {
  const v = vars.CREEM_MODE === 'live' ? vars.CREEM_WEBHOOK_SECRET : vars.CREEM_WEBHOOK_SECRET_TEST;
  return typeof v === 'string' && v !== '' ? v : undefined;
}
