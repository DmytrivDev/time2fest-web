/**
 * Environment-schema registry (AC-62): one block per owning capability, sorted by `key`.
 * AI variables are added by their owner wave as a new block.
 */
import { z } from 'zod';
import type { EnvBlock } from '../platform/env';

const intIn = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

const port = intIn(1, 65_535);

function isOrigin(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === s;
  } catch {
    return false;
  }
}

const origins = z
  .string()
  .transform((s) => s.split(',').map((o) => o.trim()).filter((o) => o !== ''))
  .refine((list) => list.length > 0 && list.every(isOrigin));

const REQ = ['rehearsal', 'production'] as const;

const csv = z
  .string()
  .transform((s) => s.split(',').map((o) => o.trim()).filter((o) => o !== ''))
  .refine((list) => list.length > 0);

const httpsUrl = z.string().refine((s) => {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
});

/** USD per million tokens as a decimal string (parsed where the spend is computed). */
/** A share in (0, 1], decimal: `0.2`. */
const share = z.string().regex(/^\d+(\.\d+)?$/).transform(Number).pipe(z.number().gt(0).max(1));

const usdPerMTok = z.string().regex(/^\d+(\.\d+)?$/);

const hostPort = z.string().regex(/^[a-z0-9.-]+(:\d{1,5})?$/i);

/** Canonical base64 of exactly 32 bytes (AES-256 key of the backups, SPEC-13b AC-41). */
const backupKey = z.string().regex(/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/);

/** A Telegram chat id: a (possibly negative) integer or a public `@channel` name. */
const telegramChatId = z.string().regex(/^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/);

/** The sender of the site's mails when `T2F_MAIL_FROM` is not set (one definition for the env default and its readers). */
export const DEFAULT_MAIL_FROM = 'Time2Fest <code@mail.time2fest.com>';

/** `Reply-To` листів сайту, коли `T2F_MAIL_REPLY_TO` не задано. */
export const DEFAULT_MAIL_REPLY_TO = 'support@time2fest.com';

export const envRegistry: readonly EnvBlock[] = [
  {
    key: 'access',
    vars: [
      { name: 'T2F_ACCESS_AUD', schema: z.string().min(1).optional(), requiredIn: REQ },
      // A URL, or the literal `test-signer:` (the test signer replaces the remote key set).
      {
        name: 'T2F_ACCESS_JWKS_URL',
        schema: z.union([z.literal('test-signer:'), z.url()]).optional(),
        requiredIn: REQ,
      },
      { name: 'T2F_ACCESS_SERVICE_CNS', schema: csv.optional() },
      { name: 'T2F_ACCESS_TEAM_DOMAIN', schema: httpsUrl.optional(), requiredIn: REQ },
      { name: 'T2F_ADMIN_HOST', schema: hostPort.optional(), isolated: true, requiredIn: REQ },
      { name: 'T2F_OWNER_EMAILS', schema: csv.optional(), requiredIn: REQ },
    ],
  },
  {
    key: 'ai',
    vars: [
      // Provider keys are optional: absence means `not-configured`, never a boot failure (SPEC-09 AC-47).
      { name: 'ANTHROPIC_API_KEY', schema: z.string().min(1).optional(), secret: true },
      // Base addresses default to the real hosts only outside `test`, where the adapters are built.
      { name: 'T2F_AI_ANTHROPIC_MODEL', schema: z.string().min(1).default('claude-haiku-5-5') },
      { name: 'T2F_AI_ANTHROPIC_PRICE_CACHE_READ', schema: usdPerMTok.default('0.01') },
      { name: 'T2F_AI_ANTHROPIC_PRICE_CACHE_WRITE', schema: usdPerMTok.default('0.125') },
      { name: 'T2F_AI_ANTHROPIC_PRICE_INPUT', schema: usdPerMTok.default('0.10') },
      { name: 'T2F_AI_ANTHROPIC_PRICE_OUTPUT', schema: usdPerMTok.default('0.50') },
      { name: 'T2F_AI_ANTHROPIC_URL', schema: z.url().optional() },
      { name: 'T2F_AI_ANTHROPIC_VERSION', schema: z.string().min(1).default('2026-10-21') },
      // User AI calls a minute per provider for the whole ACCOUNT (security S7); each server process takes
      // floor(budget / T2F_AI_PROCESSES) as its token bucket. Anthropic: 85 % of the owner-verified 4 000 RPM.
      { name: 'T2F_AI_ANTHROPIC_RPM', schema: intIn(1, 1_000_000).default(3_400) },
      // Number of server processes sharing the AI accounts (positive integer).
      { name: 'T2F_AI_PROCESSES', schema: intIn(1, 1_000).default(1) },
      // Share of each spend ceiling (night, month) that POST /api/toasts/check may use (security S4).
      { name: 'T2F_AI_TOASTS_SPEND_SHARE', schema: share.default(0.2) },
      // Share of each provider's RPM reserved for POST /api/toasts/check; chat, nick and translation use the rest (security N1).
      { name: 'T2F_AI_TOASTS_RPM_SHARE', schema: z.string().regex(/^0?\.\d+$/).transform(Number).pipe(z.number().gt(0).lt(1)).default(0.2) },
    ],
  },
  {
    // SPEC-10: sign-in. Google is off while T2F_GOOGLE_DISCOVERY_URL is unset. In `test` the discovery URL must be
    // loopback (the fake OIDC), elsewhere `https:` (platform/env.ts, AC-47).
    key: 'auth',
    vars: [
      { name: 'T2F_AUTH_SECRET', schema: z.string().min(32).optional(), secret: true, requiredIn: REQ },
      { name: 'T2F_GOOGLE_CLIENT_ID', schema: z.string().min(1).optional() },
      { name: 'T2F_GOOGLE_CLIENT_SECRET', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_GOOGLE_DISCOVERY_URL', schema: z.url().optional(), isolated: true },
      { name: 'T2F_SEASON_END', schema: z.iso.datetime().default('2027-01-15T00:00:00Z') },
    ],
  },
  {
    key: 'catalog',
    vars: [
      { name: 'T2F_CATALOG_RATE_PER_MIN', schema: intIn(1, 10_000).default(30) },
      { name: 'T2F_R2_ACCESS_KEY_ID', schema: z.string().min(1).optional(), secret: true, requiredIn: REQ },
      { name: 'T2F_R2_BUCKET', schema: z.string().min(1).optional(), isolated: true, requiredIn: REQ },
      { name: 'T2F_R2_ENDPOINT', schema: z.url().optional(), isolated: true, requiredIn: REQ },
      // SPEC-22a (security review S1): bucket of the edge origin-check state (production: `time2fest-prod-ops`);
      // same endpoint and keys as T2F_R2_BUCKET; absent → the catalog bucket (rehearsal).
      { name: 'T2F_R2_OPS_BUCKET', schema: z.string().min(1).optional(), isolated: true },
      { name: 'T2F_R2_PREFIX', schema: z.string().regex(/^[a-z0-9_]+\/$/).optional(), requiredIn: REQ },
      { name: 'T2F_R2_SECRET_ACCESS_KEY', schema: z.string().min(1).optional(), secret: true, requiredIn: REQ },
    ],
  },
  {
    // SPEC-15: chat limits and the greetings counter (JSON, optional; invalid → boot refuses, AC-55).
    key: 'chat',
    vars: [{ name: 'T2F_CHAT_CONFIG', schema: z.string().min(1).optional() }],
  },
  {
    key: 'edge',
    vars: [
      { name: 'T2F_EDGE_SECRET', schema: z.string().min(32).optional(), secret: true, requiredIn: ['rehearsal', 'production'] },
      { name: 'T2F_EDGE_SECRET_PREVIOUS', schema: z.string().min(32).optional(), secret: true },
    ],
  },
  {
    // SPEC-12: live air. Everything is optional in every class: without T2F_YOUTUBE_BASE_URL the poller does not start.
    key: 'live',
    vars: [
      { name: 'T2F_LIVE_CONFIG', schema: z.string().min(1).optional() },
      // SPEC-21b: the review of found streams. The cloud agent's start (first choice) and the Claude API reserve; without
      // both the owner decides alone. The token starts that one cloud task and nothing else.
      { name: 'T2F_ANTHROPIC_API_KEY', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_CLAUDE_REVIEW_DAILY', schema: intIn(0, 100_000).default(1_500) },
      { name: 'T2F_CLAUDE_REVIEW_MODEL', schema: z.string().min(1).default('claude-opus-5-6') },
      { name: 'T2F_STREAM_REVIEW_FIRE_TOKEN', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_STREAM_REVIEW_FIRE_URL', schema: z.string().regex(/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_-]{1,128}\/fire$/).optional() },
      { name: 'T2F_YOUTUBE_API_KEY', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_YOUTUBE_BASE_URL', schema: z.url().optional() },
    ],
  },
  {
    // SPEC-10: mail. Main transport = SMTP_HOST / SMTP_PORT (block `platform`) + SMTP_USER / SMTP_PASSWORD (Resend);
    // fallback = T2F_CF_ACCOUNT_ID + T2F_CF_EMAIL_TOKEN (Cloudflare Email Sending API) or SMTP_FALLBACK_*. In `test` both
    // SMTP hosts must be loopback and the Cloudflare token is refused (AC-47).
    key: 'mail',
    vars: [
      { name: 'SMTP_FALLBACK_DAILY_CEILING', schema: intIn(1, 1_000_000).default(100) },
      { name: 'SMTP_FALLBACK_HOST', schema: z.string().min(1).optional(), isolated: true },
      { name: 'SMTP_FALLBACK_PASSWORD', schema: z.string().min(1).optional(), secret: true },
      { name: 'SMTP_FALLBACK_PORT', schema: port.optional() },
      { name: 'SMTP_FALLBACK_USER', schema: z.string().min(1).optional() },
      { name: 'SMTP_PASSWORD', schema: z.string().min(1).optional(), secret: true },
      { name: 'SMTP_USER', schema: z.string().min(1).optional() },
      // SPEC-22b: запасний канал через Cloudflare Email Sending REST API (на вузлі DO порти 465/587 закриті, тож
      // SMTP_FALLBACK_* там не працює). Обидві задано → запасний = API; інакше — SMTP_FALLBACK_* як раніше.
      // Стеля доби — SMTP_FALLBACK_DAILY_CEILING для того запасного, що діє.
      { name: 'T2F_CF_ACCOUNT_ID', schema: z.string().regex(/^[0-9a-f]{32}$/).optional() },
      { name: 'T2F_CF_EMAIL_TOKEN', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_MAIL_DAILY_CEILING', schema: intIn(1, 1_000_000).default(100) },
      { name: 'T2F_MAIL_FROM', schema: z.string().min(3).default(DEFAULT_MAIL_FROM) },
      // Reply-To кожного листа (рішення власника 2026-12-01): `code@mail…` вхідної пошти не має; `support@` пересилає
      // Email Routing. Порожнє значення у файлі вузла = типове.
      { name: 'T2F_MAIL_REPLY_TO', schema: z.string().default(DEFAULT_MAIL_REPLY_TO) },
      { name: 'T2F_MAIL_PLAN', schema: z.enum(['free', 'pro']).default('free') },
    ],
  },
  {
    // Meta Conversions API (owner decision 2026-12-21): the pass `Purchase` from the Creem webhook, live mode only, only
    // for buyers with marketing consent. Without the token nothing is sent. The test event code routes events to
    // Events Manager → Test events (leave empty in normal operation).
    key: 'marketing',
    vars: [
      { name: 'META_CAPI_TEST_EVENT_CODE', schema: z.string().max(64).optional() },
      { name: 'META_CAPI_TOKEN', schema: z.string().min(1).optional(), secret: true },
    ],
  },
  {
    // SPEC-13b: Telegram alarms and encrypted backups. Optional in `test` and `rehearsal` (absent: the
    // Telegram sink is off / the backup does not start, AC-14, AC-48); required in production (AC-67).
    key: 'ops',
    vars: [
      { name: 'T2F_BACKUP_KEY', schema: backupKey.optional(), secret: true, requiredIn: ['production'] },
      // In `test` a non-loopback base only switches the sink off (`telegramDisabledReason`), never a refusal (AC-13).
      { name: 'T2F_TELEGRAM_API_BASE', schema: z.url().optional() },
      { name: 'T2F_TELEGRAM_BOT_TOKEN', schema: z.string().min(1).optional(), secret: true, requiredIn: ['production'] },
      { name: 'T2F_TELEGRAM_CHAT_ID', schema: telegramChatId.optional(), requiredIn: ['production'] },
      { name: 'T2F_TELEGRAM_TEST_CHAT_ID', schema: telegramChatId.optional() },
    ],
  },
  {
    // The project's own account (user id): sees the people count, has the `owner` badge in the chat.
    key: 'owner',
    vars: [{ name: 'T2F_OWNER_USER_ID', schema: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional() }],
  },
  {
    // SPEC-17: Creem (merchant of record). Keys are optional in every class: without the pair of the active mode
    // the payments module reports `payments-off` (requiredIn is per class, not per CREEM_MODE). `CREEM_API_BASE`
    // is a `test`-class override (the fake), see platform/env.ts `creemFailures`. `CREEM_MODE` has no default in
    // `production` (S17-08): the server refuses to start without an explicit `test` or `live` there; elsewhere an
    // absent value reads as `test`.
    key: 'payments',
    vars: [
      { name: 'CREEM_MODE', schema: z.enum(['test', 'live']).optional(), requiredIn: ['production'] },
      { name: 'CREEM_API_KEY_TEST', schema: z.string().min(1).optional(), secret: true },
      { name: 'CREEM_WEBHOOK_SECRET_TEST', schema: z.string().min(1).optional(), secret: true },
      { name: 'CREEM_API_KEY', schema: z.string().min(1).optional(), secret: true },
      { name: 'CREEM_WEBHOOK_SECRET', schema: z.string().min(1).optional(), secret: true },
      { name: 'CREEM_PRODUCT_PASS_ID', schema: z.string().regex(/^prod_[A-Za-z0-9_]{1,64}$/).optional() },
      { name: 'CREEM_API_BASE', schema: z.url().optional(), isolated: true },
      // The pass sale closes at this instant (ISO-8601 with an offset).
      { name: 'T2F_PASS_SALE_END', schema: z.iso.datetime({ offset: true }).default('2027-01-15T00:00:00Z') },
    ],
  },
  {
    key: 'platform',
    vars: [
      // Classified by envClass(); any string is accepted here, unknown values fall to production.
      { name: 'T2F_ENV', schema: z.string().optional() },
      { name: 'T2F_TEST_DOORS', schema: z.literal('1').optional() },
      // SPEC-16 P4b: `1` starts the 250 ms chat ticker in the `test` class too (the stack proof of one chat node per process).
      { name: 'T2F_CHAT_TICKER', schema: z.literal('1').optional() },
      { name: 'T2F_SLOT', schema: intIn(0, 47).optional() },
      { name: 'T2F_SLUG', schema: z.string().regex(/^[a-z0-9_]{1,40}$/).optional() },
      { name: 'T2F_SERVER_PORT', schema: port.optional() },
      { name: 'T2F_HOST', schema: z.union([z.ipv4(), z.string().regex(/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i)]).optional() },
      { name: 'T2F_COMMIT', schema: z.string().regex(/^[0-9a-f]{40}$/).optional() },
      { name: 'T2F_WEB_PORT', schema: port.optional() },
      { name: 'T2F_LOCK_DIR', schema: z.string().optional() },
      { name: 'T2F_ALLOWED_ORIGINS', schema: origins.optional(), requiredIn: ['production'] },
      { name: 'DATABASE_URI', schema: z.url(), secret: true, isolated: true },
      { name: 'REDIS_URL', schema: z.url(), secret: true, isolated: true },
      { name: 'T2F_REDIS_PREFIX', schema: z.string().optional(), isolated: true },
      { name: 'T2F_CENTRIFUGO_URL', schema: z.url().optional(), isolated: true },
      { name: 'T2F_CENTRIFUGO_PREFIX', schema: z.string().optional() },
      { name: 'SMTP_HOST', schema: z.string().optional(), isolated: true },
      { name: 'SMTP_PORT', schema: port.optional(), isolated: true },
      { name: 'PAYLOAD_SECRET', schema: z.string().min(32), secret: true },
    ],
  },
  {
    // SPEC-06: Centrifugo HTTP API key and the HMAC key of connection tokens (≥256 bit, AC-20).
    // T2F_CENTRIFUGO_URL / _PREFIX stay in `platform`; their class rules are in domain/realtime/config.ts.
    key: 'realtime',
    vars: [
      { name: 'T2F_CENTRIFUGO_API_KEY', schema: z.string().min(32).optional(), secret: true, requiredIn: REQ },
      { name: 'T2F_CENTRIFUGO_TOKEN_SECRET', schema: z.string().min(32).optional(), secret: true, requiredIn: REQ },
    ],
  },
  {
    // SPEC-08: edge purge after a site change and the catalog rebuild launch. All optional in every class:
    // absence means the purge or the launch is skipped with a log line, never a boot failure (AC-34).
    key: 'site',
    vars: [
      { name: 'T2F_CF_PURGE_TOKEN', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_CF_ZONE_ID', schema: z.string().regex(/^[0-9a-f]{32}$/).optional() },
      { name: 'T2F_GITHUB_DISPATCH_TOKEN', schema: z.string().min(1).optional(), secret: true },
      { name: 'T2F_REBUILD_PRODUCTION', schema: z.enum(['0', '1']).default('0') },
      { name: 'T2F_SITE_URL', schema: z.url().optional() },
    ],
  },
];
