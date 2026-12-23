/**
 * Вибір запасного каналу пошти (SPEC-22b), ring 4. Окремий файл, щоб його брали і `container.ts`, і легка
 * перевірка `cli/mailFallbackSmoke.ts` без решти залежностей процесу.
 */
import type { ClosableMailTransport } from '../mail/queue';
import { createCloudflareMailTransport } from './cloudflareMail';
import { createSmtpTransport } from './smtpMail';

export type MailFallbackKind = 'cloudflare-api' | 'smtp';

/**
 * The fallback mail channel (SPEC-22b): the Cloudflare Email Sending REST API when both `T2F_CF_ACCOUNT_ID` and
 * `T2F_CF_EMAIL_TOKEN` are set (the DigitalOcean node has SMTP ports 465/587 closed); otherwise `SMTP_FALLBACK_*`
 * as before; `undefined` when neither is configured. Unqueued: the caller wraps it (`createMailQueue`).
 */
export function mailFallbackTransport(
  v: Readonly<Record<string, unknown>>,
  replyTo?: string,
): { kind: MailFallbackKind; transport: ClosableMailTransport } | undefined {
  const str = (x: unknown) => (typeof x === 'string' && x !== '' ? x : undefined);
  const accountId = str(v.T2F_CF_ACCOUNT_ID);
  const token = str(v.T2F_CF_EMAIL_TOKEN);
  if (accountId !== undefined && token !== undefined) {
    return { kind: 'cloudflare-api', transport: createCloudflareMailTransport({ accountId, token, ...(replyTo !== undefined ? { replyTo } : {}) }) };
  }
  const fbHost = str(v.SMTP_FALLBACK_HOST);
  if (fbHost === undefined) return undefined;
  return {
    kind: 'smtp',
    transport: createSmtpTransport({
      host: fbHost,
      port: Number(v.SMTP_FALLBACK_PORT ?? 587),
      ...(replyTo !== undefined ? { replyTo } : {}),
      ...(str(v.SMTP_FALLBACK_USER) !== undefined ? { user: str(v.SMTP_FALLBACK_USER), password: str(v.SMTP_FALLBACK_PASSWORD) } : {}),
    }),
  };
}

/** Добовий ліміт акаунта Cloudflare Email Sending (2026-12-22: 1000 листів на добу). */
export const CLOUDFLARE_DAILY_LIMIT = 1000;

/**
 * Стеля доби запасного: `SMTP_FALLBACK_DAILY_CEILING` для того каналу, що діє; для Cloudflare API — не більше
 * ліміту акаунта (`CLOUDFLARE_DAILY_LIMIT`), щоб лічильник сервісу спрацював раніше за 429 Cloudflare.
 */
export function fallbackDailyCeiling(kind: MailFallbackKind | undefined, configured: number): number {
  return kind === 'cloudflare-api' ? Math.min(configured, CLOUDFLARE_DAILY_LIMIT) : configured;
}
