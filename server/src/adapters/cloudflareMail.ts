/**
 * Запасний транспорт пошти через Cloudflare Email Sending REST API (ring 4, SPEC-22b) — той самий порт
 * `MailTransport`, що й `smtpMail.ts`. Навіщо: на вузлі DigitalOcean SMTP-порти 465/587 закриті, а Cloudflare
 * приймає SMTP лише на 465, тож `SMTP_FALLBACK_*` там не працює; `api.cloudflare.com:443` доступний.
 *
 * Формат — з документації Cloudflare (developers.cloudflare.com/email-service/api/send-emails/rest-api/ та
 * /api/resources/email_sending/methods/send/): `POST {base}/accounts/{account_id}/email/sending/send`,
 * `Authorization: Bearer <token>`, тіло JSON `from`, `to`, `reply_to`, `subject`, `text`, `html`, `headers`
 * (адреса — рядок або `{address, name}`); відповідь — `{success, errors:[{code, message}], result:{delivered,
 * queued, permanent_bounces, suppressed_recipients}}`. Ліміти (/email-service/platform/limits/): 50 адрес на лист,
 * тема ≤ 998 символів, власні заголовки разом ≤ 16 KB, лист ≤ 25 MiB; добова квота → HTTP 429.
 *
 * Один HTTP-запит на `send`; черга, темп і перегони 4 с — в обгортці `mail/queue.ts`. Тайм-аут запиту 5 с (як сокет
 * SMTP). Ніколи не кидає: відмова — `{ok:false, err:{code, responseCode, fault}}`; `fault` — уже готова класифікація
 * для `domain/mail/classify.ts`. Ні адреси, ні тексту відповіді, ні токена в помилці й у лозі.
 */
import type { MailMessage, MailSendError, MailTransportResult } from '../mail/ports';
import type { ClosableMailTransport } from '../mail/queue';

export const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';
/** Тайм-аут одного запиту (як `socketTimeout` SMTP). */
export const CLOUDFLARE_MAIL_TIMEOUT_MS = 5000;

export interface CloudflareMailOptions {
  accountId: string;
  /** Лише з env (`T2F_CF_EMAIL_TOKEN`, `secret: true`). */
  token: string;
  /** `Reply-To` кожного листа (`T2F_MAIL_REPLY_TO`); лист із власним `Reply-To` у заголовках його зберігає. */
  replyTo?: string;
  /** Лише тести: адреса фейку на loopback. */
  baseUrl?: string;
  /** Лише тести: підмінний `fetch`. */
  fetch?: typeof fetch;
  /** Лише тести: тайм-аут запиту. */
  timeoutMs?: number;
}

type Address = string | { address: string; name?: string };

const FROM = 'from';
const REPLY_TO = 'reply-to';
/**
 * Власні заголовки, які Cloudflare приймає (/email-service/reference/headers/), крім `X-*`. Один чужий заголовок
 * відхиляє ВЕСЬ лист (HTTP 400, 10202); `Message-ID`, `Date` тощо ставить сам Cloudflare — тож зайві не надсилаються.
 */
const ALLOWED_HEADERS = new Set([
  'in-reply-to',
  'references',
  'list-unsubscribe',
  'list-unsubscribe-post',
  'list-id',
  'list-help',
  'precedence',
  'auto-submitted',
  'content-language',
  'importance',
]);
const headerAllowed = (lower: string): boolean => lower.startsWith('x-') || ALLOWED_HEADERS.has(lower);
/** Документований шаблон поля `address`: лише друковані ASCII. */
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;
const PLAIN_ADDRESS = /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/;

/** `Name <a@b>` → `{address, name}`; `a@b` → рядок. */
export function addressOf(raw: string): Address {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw);
  if (!m) return raw.trim();
  const name = m[1]!.trim();
  return name === '' ? m[2]!.trim() : { address: m[2]!.trim(), name };
}

function validRecipient(to: string): boolean {
  return PRINTABLE_ASCII.test(to) && PLAIN_ADDRESS.test(to);
}

/** Коди, де Cloudflare відмовив сам канал (налаштування, план, неперевірений відправник/домен) — не адреса. */
const CHANNEL_REFUSAL_CODES = new Set([10101, 10102, 10103, 10105, 10203, 10204, 10206, 10207, 10208]);
const RECIPIENT_CODES = new Set([10205]);
const UNVERIFIED = /unverified|not[\s_.-]?verified|sender_not_configured|recipient_plan_restricted/i;
const BAD_ADDRESS = /recipient|address|\bto\b/i;

interface CfBody {
  success?: unknown;
  errors?: unknown;
  result?: unknown;
}

function errorsOf(body: CfBody | undefined): { code: number; message: string }[] {
  if (!body || !Array.isArray(body.errors)) return [];
  return body.errors.flatMap((e: unknown) => {
    if (typeof e !== 'object' || e === null) return [];
    const o = e as Record<string, unknown>;
    return [{ code: typeof o.code === 'number' ? o.code : 0, message: typeof o.message === 'string' ? o.message : '' }];
  });
}

/**
 * Відповідь Cloudflare з помилкою → поля для класифікації. Текст відповіді лише читається тут і не повертається.
 * - 429 (добова квота, тротлінг 10004) → `quota`;
 * - 10208 / неперевірений відправник чи домен / інші відмови налаштувань і доступу → `channel` (не адреса);
 * - 10205 (адресат у списку придушення) або 400 про адресу → `recipient`;
 * - інше (5xx, 409, незрозуміле) → `channel` (минущий збій каналу, як у SMTP).
 */
export function cloudflareErrorOf(status: number, body: CfBody | undefined): MailSendError {
  const errors = errorsOf(body);
  const first = errors[0]?.code;
  const code = `CF${first !== undefined && first !== 0 ? first : status}`;
  const base = { code, responseCode: status };
  if (status === 429 || errors.some((e) => e.code === 10004)) return { ...base, fault: 'quota' };
  if (errors.some((e) => CHANNEL_REFUSAL_CODES.has(e.code) || UNVERIFIED.test(e.message))) return { ...base, fault: 'channel' };
  if (errors.some((e) => RECIPIENT_CODES.has(e.code))) return { ...base, fault: 'recipient' };
  if (status === 400 && errors.some((e) => (e.code === 10001 || e.code === 10202) && BAD_ADDRESS.test(e.message))) {
    return { ...base, fault: 'recipient' };
  }
  return { ...base, fault: 'channel' };
}

/** HTTP 200 з адресою в `permanent_bounces` / `suppressed_recipients` і не в `delivered` / `queued` → адреса. */
function bouncedOnSuccess(body: CfBody | undefined, to: string): boolean {
  const r = body?.result;
  if (typeof r !== 'object' || r === null) return false;
  const o = r as Record<string, unknown>;
  const has = (k: string) => Array.isArray(o[k]) && (o[k] as unknown[]).some((x) => typeof x === 'string' && x.toLowerCase() === to.toLowerCase());
  return (has('permanent_bounces') || has('suppressed_recipients')) && !has('delivered') && !has('queued');
}

/** Збій мережі чи тайм-аут → код як у SMTP (`ETIMEDOUT` / `ECONNECTION`), канал. */
function networkErrorOf(e: unknown): MailSendError {
  const name = e instanceof Error ? e.name : '';
  return { code: name === 'TimeoutError' || name === 'AbortError' ? 'ETIMEDOUT' : 'ECONNECTION', fault: 'channel' };
}

export function buildCloudflarePayload(msg: MailMessage, replyToDefault?: string): Record<string, unknown> {
  const headers: Record<string, string> = {};
  let from: string | undefined;
  let replyTo = replyToDefault;
  for (const [k, v] of Object.entries(msg.headers)) {
    const lower = k.toLowerCase();
    if (lower === FROM) from = v;
    else if (lower === REPLY_TO) replyTo = v;
    else if (headerAllowed(lower)) headers[k] = v;
  }
  return {
    ...(from !== undefined ? { from: addressOf(from) } : {}),
    to: msg.to,
    ...(replyTo !== undefined && replyTo !== '' ? { reply_to: addressOf(replyTo) } : {}),
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  };
}

export function createCloudflareMailTransport(opts: CloudflareMailOptions): ClosableMailTransport {
  const doFetch = opts.fetch ?? fetch;
  const base = (opts.baseUrl ?? CLOUDFLARE_API_BASE).replace(/\/+$/, '');
  const url = `${base}/accounts/${encodeURIComponent(opts.accountId)}/email/sending/send`;
  const timeoutMs = opts.timeoutMs ?? CLOUDFLARE_MAIL_TIMEOUT_MS;

  return {
    async send(msg: MailMessage): Promise<MailTransportResult> {
      if (!validRecipient(msg.to)) return { ok: false, err: { code: 'CFADDRESS', fault: 'recipient' } };
      let res: Response;
      try {
        res = await doFetch(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${opts.token}`, 'content-type': 'application/json' },
          body: JSON.stringify(buildCloudflarePayload(msg, opts.replyTo)),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        return { ok: false, err: networkErrorOf(e) };
      }
      let body: CfBody | undefined;
      try {
        body = (await res.json()) as CfBody;
      } catch (e) {
        if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return { ok: false, err: networkErrorOf(e) };
        body = undefined;
      }
      if (res.ok && body?.success !== false) {
        if (bouncedOnSuccess(body, msg.to)) return { ok: false, err: { code: 'CFBOUNCE', responseCode: res.status, fault: 'recipient' } };
        return { ok: true };
      }
      return { ok: false, err: cloudflareErrorOf(res.status, body) };
    },
    close() {
      /* без з'єднань: нічого закривати */
    },
  };
}
