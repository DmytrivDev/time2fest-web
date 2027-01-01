/**
 * Rate-limit registry (AC-48, AC-62): sorted, unique rows; a route names its row by `key`
 * (`RouteRow.rateLimit`). Empty in SPEC-02; domain waves add their rows.
 */
import type { RateLimitRow } from '../platform/rateLimit';
import { assertRegistry } from '../platform/registry';

/** The limit rows of guest creation: per client (`ipDay`) and per IPv6 /48 (IPv4 /24), S10-08. */
export const GUEST_CREATE_ROW = 'auth-guest-create';
export const GUEST_CREATE_IP48_ROW = 'auth-guest-create-ip48';

export const rateLimitRegistry: readonly RateLimitRow[] = [
  // Sign-in codes (SPEC-10 AC-9, [А4], [П-8], EC-7): 5 codes per 10 min per email key and per device,
  // 30 per client (ipDay) and 150 per IPv6 /48 (owner 2026-12-23: a family, cafe or mobile carrier shares one address). Keyed rows (`checkKeyedLimit` in `auth/codeLimits.ts`, no route names them): `keys: []` because the
  // caller passes the key value. Reserved atomically before the send, given back only when nothing was sent (S10-01).
  // Refused if Redis is down (NFR-4).
  { key: 'auth-code-device', limit: 5, windowMs: 600_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'auth-code-email', limit: 5, windowMs: 600_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'auth-code-ip', limit: 30, windowMs: 600_000, keys: ['ipDay'], onStoreDown: 'fail-closed' },
  { key: 'auth-code-ip48', limit: 150, windowMs: 600_000, keys: [], onStoreDown: 'fail-closed' },
  // Guests created on the first write (SPEC-10 AC-4, [Q2], [П-6]): 60 per 10 min per client; refused if Redis is down.
  { key: GUEST_CREATE_ROW, limit: 60, windowMs: 600_000, keys: ['ipDay'], onStoreDown: 'fail-closed' },
  // The same guests counted per IPv6 /48 (IPv4: /24) too, so rotating /64s inside one /48 does not multiply them
  // (S10-08). 10x the per-client limit: an IPv4 /24 (mobile CGNAT) carries many people. Keyed row (`25-subject`).
  { key: GUEST_CREATE_IP48_ROW, limit: 600, windowMs: 600_000, keys: [], onStoreDown: 'fail-closed' },
  // The author path of the chat card (SPEC-14 AC-54): 60 a minute per device AND per client (ipDay), counted in this
  // process if Redis is down. The ipDay key limits a client that drops the device cookie (a fresh device each request,
  // S14-02).
  { key: 'author-path', limit: 60, windowMs: 60_000, keys: ['device', 'ipDay'], onStoreDown: 'memory' },
  // The public build-time read of the catalog (AC-63): 30 a minute per client (SPEC-05 daily fingerprint),
  // counted in this process if Redis is down.
  { key: 'catalog-read', limit: 30, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // Chat history (SPEC-15 AC-40, [А5]): 120 a minute per device, memory fallback (a read never fails closed).
  { key: 'chat-history', limit: 120, windowMs: 60_000, keys: ['device'], onStoreDown: 'memory' },
  // The same reads per client (S15-01): a request without the device cookie gets a fresh device each time, so the row
  // above never fires for it. Keyed row (`ipDay` value, counted by the handler); 600 a minute like the other public
  // reads per client (`live-read`, `site-read`), so a NAT of many people opening rooms at midnight is not refused.
  { key: 'chat-history-ip', limit: 600, windowMs: 60_000, keys: [], onStoreDown: 'memory' },
  // Own-subject writes of SPEC-11 (nick check, profile, schedule): 30 a minute per subject, counted in this process
  // if Redis is down (not a security boundary; the email change uses the fail-closed code rows).
  { key: 'chat-nick-check', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Chat react (SPEC-15 AC-40): the outer guard; looser than the configurable `reactionsPerMin` (30) of the service,
  // which answers the 31st reaction with `retryAfterMs` (AC-25) and can be raised without a code change (AC-55).
  { key: 'chat-react', limit: 60, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Chat react per client (S15-03): guests are minted per request up to 60 per client in 10 min, so the subject rows
  // alone allow ~60 identities per client. 600 a minute per client = 20 people at the service's 30 a minute, or ~100
  // people reacting six times a minute at midnight behind one NAT. Keyed row (`ipDay` value, counted by the handler).
  { key: 'chat-react-ip', limit: 600, windowMs: 60_000, keys: [], onStoreDown: 'memory' },
  // Chat remove (SPEC-15 AC-40): 30 a minute per subject.
  { key: 'chat-remove', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Chat reports (SPEC-16 AC-26, AC-28, NFR-5): the outer guard per device, looser than the configurable
  // `reportLimit` per `reportWindowMinutes` of the service (10 per 10 min), which answers the 11th new report with
  // `retryAfterMs`; a repeat of the same report is free there but still counted here.
  { key: 'chat-report', limit: 30, windowMs: 600_000, keys: ['device'], onStoreDown: 'memory' },
  // The same per client (S15-03 pattern): guests minted per request; keyed row (`ipDay` value, counted by the handler).
  { key: 'chat-report-ip', limit: 300, windowMs: 600_000, keys: [], onStoreDown: 'memory' },
  // Chat send (SPEC-15 AC-40, [П-4]): the outer guard per subject, counted in this process if Redis is down. Looser
  // than the configurable 2 s interval of the service (AC-8, AC-55), so an idempotent repeat (AC-9) reaches the
  // idempotency step instead of being refused here.
  { key: 'chat-send', limit: 40, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Chat send per client (S15-03): 300 a minute = 10 identities at the full 2 s pace (vs ~1 800 for 60 minted guests),
  // or ~150 people behind one NAT each writing twice a minute. Counted after idempotency (a repeat is free) by the
  // handler; keyed row (`ipDay` value).
  { key: 'chat-send-ip', limit: 300, windowMs: 60_000, keys: [], onStoreDown: 'memory' },
  // Chat translate (SPEC-16 NFR-5): anti-bot guard per device only; there is no product limit per pass (OQ-2, owner
  // 29.11) — the shared AI ceiling is the cost guard and cache hits cost nothing. 120 a minute = 2 a second per device.
  { key: 'chat-translate', limit: 120, windowMs: 60_000, keys: ['device'], onStoreDown: 'memory' },
  // The same per client (S15-03 pattern): guests minted per request; keyed row (`ipDay` value, counted by the handler).
  // 60 a minute per client (owner 30.11, S16-02): caps uncached spend from one address below the per-device rate.
  { key: 'chat-translate-ip', limit: 60, windowMs: 60_000, keys: [], onStoreDown: 'memory' },
  // Checkout start (SPEC-17 AC-12, [П-10]): 5 a minute and 20 a day per subject; refused if Redis is down (a start
  // creates a provider session, never counted in one process only).
  { key: 'checkout-start', limit: 5, windowMs: 60_000, keys: ['subject'], onStoreDown: 'fail-closed' },
  { key: 'checkout-start-day', limit: 20, windowMs: 86_400_000, keys: ['subject'], onStoreDown: 'fail-closed' },
  // The same per client (S17-01, S15-03 pattern): guests are minted per request, and a guest aged past the card-testing
  // "new" window is not tightened, so the subject rows alone do not bound one address. Every start and every repeat of
  // a clientId (each is a Creem call) counts: 10 a minute and 50 a day per client (ipDay); refused if Redis is down.
  // Keyed rows (`ipDay` value, counted by the handler).
  { key: 'checkout-start-ip', limit: 10, windowMs: 60_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'checkout-start-ip-day', limit: 50, windowMs: 86_400_000, keys: [], onStoreDown: 'fail-closed' },
  // Card-testing tightening (SPEC-17 AC-38, [П-9]): while the guard is raised a new subject also claims 5 per 10 min
  // per subject and per client (ipDay); softened from 1 for New Year night (2026-12-26).
  { key: 'checkout-start-tight', limit: 5, windowMs: 600_000, keys: ['subject', 'ipDay'], onStoreDown: 'fail-closed' },
  // Creem webhook (SPEC-17 AC-14): 600 a minute per client; counted in this process if Redis is down (the signature,
  // not the limit, is the boundary; a refused webhook would only be retried by the provider).
  { key: 'creem-webhook', limit: 600, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // Gift pass (SPEC-26 [Г9], AC-9): the link holder's lookup — 20 a minute per client (route row) and 200 a day per client
  // (keyed `ipDay`, counted by the handler); counted in this process if Redis is down (the 256-bit token, not the limit,
  // is the boundary). The claim — 10 a minute per subject (route row) and 30 a day per client; refused if Redis is down.
  { key: 'gift-claim', limit: 10, windowMs: 60_000, keys: ['subject'], onStoreDown: 'fail-closed' },
  { key: 'gift-claim-ip-day', limit: 30, windowMs: 86_400_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'gift-lookup', limit: 20, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  { key: 'gift-lookup-day', limit: 200, windowMs: 86_400_000, keys: [], onStoreDown: 'memory' },
  // The public live chains (SPEC-12 AC-3): mostly answered by the edge cache; 600 a minute per client, counted in
  // this process if Redis is down (a public read never fails closed on the fast store).
  { key: 'live-read', limit: 600, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // Player source-error reports (SPEC-12 NFR-4): 10 a minute per client (SPEC-05 daily fingerprint), 429 beyond;
  // counted in this process if Redis is down.
  { key: 'live-source-errors', limit: 10, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // Viewer subscription tokens (SPEC-12 [П-2]): 30 a minute per client, as the connection tokens; counted in this
  // process if Redis is down.
  { key: 'live-viewer-token', limit: 30, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // Account self-deletion (SPEC-20 part, 2026-12-04): 5 per 10 min per subject AND per client; refused if Redis is down.
  { key: 'me-delete', limit: 5, windowMs: 600_000, keys: ['subject', 'ipDay'], onStoreDown: 'fail-closed' },
  // The email change request (SPEC-11 AC-43, S11-01): 10 per 10 min per subject AND per client (ipDay), on top of
  // the code rows; refused if Redis is down (it answers `taken`, an account-existence signal).
  { key: 'me-email-request', limit: 10, windowMs: 600_000, keys: ['subject', 'ipDay'], onStoreDown: 'fail-closed' },
  // The data export file (SPEC-20 part, 2026-12-04): every capability is read, so 5 per 10 min per subject.
  { key: 'me-export', limit: 5, windowMs: 600_000, keys: ['subject', 'ipDay'], onStoreDown: 'memory' },
  // Own-subject profile writes of SPEC-11: 30 a minute per subject, counted in this process if Redis is down.
  { key: 'me-profile', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  { key: 'me-schedule', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Own notifications (SPEC-19 AC-11): reads 30 and settings writes 20 a minute per subject, counted in this process
  // if Redis is down (not a security boundary). Sorted between `me-schedule` and `orders-*` by key.
  // The two own-notification GETs (S19-02) share one generous row: reads on focus and the 60 s prelaunch poll from a
  // few tabs fit easily; per subject AND per device, so an anonymous read (no subject, no DB) never falls into one
  // shared bucket.
  { key: 'notif-list', limit: 120, windowMs: 60_000, keys: ['subject', 'device'], onStoreDown: 'memory' },
  { key: 'notif-read', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  { key: 'notif-settings', limit: 20, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Own orders (SPEC-17 AC-26): reads 60 a minute and cancels 10 a minute per subject.
  { key: 'orders-cancel', limit: 10, windowMs: 60_000, keys: ['subject'], onStoreDown: 'fail-closed' },
  { key: 'orders-read', limit: 60, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Presence beats (SPEC-14 AC-5, [А2]): 12 a minute per subject (up to 4 tabs at I = 20 s), counted in this process
  // if Redis is down.
  { key: 'presence-beat', limit: 12, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Own rating votes read (SPEC-19 A19-26): its own row, so polling the bell never eats the rating page's budget;
  // per subject AND per device like `notif-list` (an anonymous read never falls into one shared bucket).
  { key: 'rating-mine', limit: 120, windowMs: 60_000, keys: ['subject', 'device'], onStoreDown: 'memory' },
  // Rating votes (SPEC-19 AC-41, NFR-7): 30 a minute per subject, counted in this process if Redis is down.
  { key: 'rating-vote', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Distinct voters per event per client (S19-21): guests are minted per request (60 per 10 min per client), each with
  // a full vote, so one client could stuff an event with fresh guests. 10 distinct subjects voting for ONE event from
  // one client (ipDay) per hour is generous for a household or a party around one screen; a re-vote of an admitted
  // subject is free. Keyed row (`ipDay` + event value, counted by the handler `ratingVoteAdmit`), memory if Redis is
  // down. Guests keep their weight (owner decision), only their number per client is bounded.
  { key: 'rating-vote-client', limit: 10, windowMs: 3_600_000, keys: [], onStoreDown: 'memory' },
  // Realtime connection tokens (SPEC-06 AC-16): 30 a minute per client, counted in this process if Redis is down.
  { key: 'realtime-token', limit: 30, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // "Share my schedule" (owner decision 2026-12-18): create / turn off a link, 20 a minute per subject AND per device
  // (the DELETE without a session never falls into one shared bucket); counted in this process if Redis is down.
  { key: 'schedule-share', limit: 20, windowMs: 60_000, keys: ['subject', 'device'], onStoreDown: 'memory' },
  // The public read of a shared schedule: 120 a minute per client (ipDay) — a party behind one NAT opening a link is
  // fine, walking the id space is not (31^10 ids). Memory fallback (a public read never fails closed).
  { key: 'schedule-share-read', limit: 120, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // The public site snapshot (SPEC-08 AC-3, AC-37): mostly answered by the edge cache, so the origin sees few
  // reads; 600 a minute per client keeps a reload storm or a reader test far below the limit. Counted in this
  // process if Redis is down (a public read never fails closed on the fast store).
  { key: 'site-read', limit: 600, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // The edge's minute delivery of visit totals (owner's «Статистика», 2026-12-30): one a minute, signed; the rest is noise.
  { key: 'site-stats-ingest', limit: 30, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // Stamp claims (SPEC-14 AC-35): 60 a minute per subject, counted in this process if Redis is down.
  { key: 'stamp-claim', limit: 60, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // The stream agent's proposals (SPEC-21a AC-37, [А13]): 30 a minute per agent record; refused if Redis is down
  // (a write never counts in one process only). The daily cap lives in `LIVE_DEFAULTS.agent`.
  { key: 'stream-agent-propose', limit: 30, windowMs: 60_000, keys: ['subject'], onStoreDown: 'fail-closed' },
  // The stream agent's reads (SPEC-21a AC-37): 60 a minute per agent record, counted in this process if Redis is down.
  { key: 'stream-agent-read', limit: 60, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Streamer Pass (SPEC-27). Pictures: 10 uploads per 10 min per subject. Beats: one a minute per open page, a few tabs.
  { key: 'streamer-avatar', limit: 10, windowMs: 600_000, keys: ['subject'], onStoreDown: 'memory' },
  { key: 'streamer-beat', limit: 12, windowMs: 60_000, keys: ['subject'], onStoreDown: 'memory' },
  // Invitation codes (31^8): the same limits as the gift link; the claim is refused if Redis is down.
  { key: 'streamer-claim', limit: 10, windowMs: 60_000, keys: ['subject'], onStoreDown: 'fail-closed' },
  { key: 'streamer-claim-ip-day', limit: 30, windowMs: 86_400_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'streamer-lookup', limit: 20, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  { key: 'streamer-lookup-day', limit: 200, windowMs: 86_400_000, keys: [], onStoreDown: 'memory' },
  // The own card, per subject AND per device (a read without a session never falls into one shared bucket).
  { key: 'streamer-me', limit: 60, windowMs: 60_000, keys: ['subject', 'device'], onStoreDown: 'memory' },
  // The support contact form (`POST /api/support/contact`): 3 per 10 min and 10 per UTC day per client (ipDay) and per
  // email key (HMAC, never the address). Keyed rows (counted by the handler); refused if Redis is down (each pass sends a
  // mail to support). The address rows run before the bot checks, the email rows after them.
  { key: 'support-contact-email', limit: 3, windowMs: 600_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'support-contact-email-day', limit: 10, windowMs: 86_400_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'support-contact-ip', limit: 3, windowMs: 600_000, keys: [], onStoreDown: 'fail-closed' },
  { key: 'support-contact-ip-day', limit: 10, windowMs: 86_400_000, keys: [], onStoreDown: 'fail-closed' },
  // The survey of a letter (2027-01-01): opening, sending and correcting it; no sign-in, so the key is the client.
  { key: 'survey', limit: 20, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // The reminder-mail unsubscribe link (SPEC-19 AC-62): 20 a minute per client; no sign-in, so the key is the client.
  { key: 'unsubscribe', limit: 20, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
  // YouTube push hub (SPEC-21b): every notification of ~5 000 channels comes from a few Google addresses, several a second;
  // a body is taken only with our signature. Counted in this process if Redis is down.
  { key: 'youtube-push', limit: 6_000, windowMs: 60_000, keys: ['ipDay'], onStoreDown: 'memory' },
];

assertRegistry('rate-limits', rateLimitRegistry, (r) => r.key);
