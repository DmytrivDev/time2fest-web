/**
 * The consent-confirmation mail of a paid order (SPEC-17 W54; AC-63, В16, [П-7a]), ring 3.
 *
 * `send(orderId)` — for a `paid` order whose pass is granted (`internal` empty): one `passPurchaseConsent` mail to the
 * order's payment email in the order's `locale` (fallback `en`) with the stored consent text version and instants;
 * `consent_mail_at` marks it sent, so duplicate webhooks, inbox retries and job retries never send twice (the mail id is
 * also deterministic). A failed or refused send (SMTP down, the daily ceiling) never blocks the grant: it sets
 * `consent_mail_due_since` once and the `consent-mail-retry` job (every 15 min) tries again; 24 h after the first
 * failure the order is given up (`consent_mail_failed_at`) with alarm `payments/consent-mail-failed` (`page`, once per
 * order). Orders that go straight to an auto-refund get `passRefundAuto` only. Emails are never logged.
 */
import { giftLinkOf } from '@time2fest/contracts';
import type { GiftsService } from '../gifts/service';
import { passGiftMail } from '../mail/templates/passGift';
import { passPurchaseConsentMail } from '../mail/templates/passPurchaseConsent';
import type { RightsDb } from '../rights/ports';
import type { PaymentsMailPort } from './refunds';
import type { PaymentsJob } from './runner';
import { ordersStore, type OrderRow, type OrdersStore } from './store';

export const CONSENT_MAIL_RETRY_EVERY_MS = 15 * 60_000;
export const CONSENT_MAIL_GIVE_UP_MS = 24 * 60 * 60_000;
const BATCH = 50;

type AlarmPort = { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
type LogPort = { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };

export interface ConsentMailDeps {
  db(): Promise<RightsDb>;
  now(): number;
  mail: PaymentsMailPort;
  log: LogPort;
  orders?: OrdersStore;
  /** SPEC-26 [Г10]: a gift order gets `passGift` (link, certificate, the same consent block) instead. */
  gifts?: Pick<GiftsService, 'byOrder'>;
}

export type ConsentMailOutcome = 'sent' | 'failed' | 'skipped';

export interface ConsentMail {
  /** Sends the mail of a paid, granted order once; never throws. */
  send(orderId: string): Promise<ConsentMailOutcome>;
}

const eligible = (row: OrderRow): boolean =>
  row.status === 'paid' && row.internal === null && row.consentMailAt === null && row.consentMailFailedAt === null && row.email !== null;

export function createConsentMail(deps: ConsentMailDeps): ConsentMail {
  const orders = deps.orders ?? ordersStore;

  async function sendRow(db: RightsDb, row: OrderRow): Promise<ConsentMailOutcome> {
    const service = deps.mail.service();
    const gift = deps.gifts === undefined ? null : await deps.gifts.byOrder(row.id, db);
    const mailName = gift === null ? 'passPurchaseConsent' : 'passGift';
    const res = service === undefined
      ? ({ ok: false, reason: 'no-mail' } as const)
      : await service.send(
          gift !== null
            ? passGiftMail({
                orderId: row.id,
                giftId: gift.id,
                from: deps.mail.from(),
                to: row.email as string,
                locale: row.locale,
                priceCents: row.priceCents,
                currency: row.currency,
                paidAt: row.paidAt ?? row.updatedAt,
                textVersion: row.consentTextVersion,
                consentAge18At: row.consentAge18At,
                consentSupplyAt: row.consentSupplyAt,
                link: giftLinkOf(gift.siteOrigin, gift.locale, gift.token),
                recipientName: gift.recipientName,
                signature: gift.signature,
                siteUrl: gift.siteOrigin,
              })
            : passPurchaseConsentMail({
            orderId: row.id,
            tier: row.tier,
            from: deps.mail.from(),
            to: row.email as string,
            locale: row.locale,
            priceCents: row.priceCents,
            currency: row.currency,
            paidAt: row.paidAt ?? row.updatedAt,
            textVersion: row.consentTextVersion,
            consentAge18At: row.consentAge18At,
            consentSupplyAt: row.consentSupplyAt,
          }),
        );
    if (res.ok) {
      await orders.markOnce(db, row.id, 'consentMailAt', deps.now());
      return 'sent';
    }
    await orders.markOnce(db, row.id, 'consentMailDueSince', deps.now());
    deps.log.warn({ event: 'payments-mail', mail: mailName, result: res.reason, orderId: row.id });
    return 'failed';
  }

  return {
    async send(orderId) {
      try {
        const db = await deps.db();
        const row = await orders.byId(db, orderId);
        if (row === null || !eligible(row)) return 'skipped';
        return await sendRow(db, row);
      } catch (err) {
        deps.log.warn({ event: 'payments-mail', mail: 'passPurchaseConsent', result: 'error', orderId, err });
        return 'failed';
      }
    },
  };
}

export interface ConsentMailRetryDeps {
  db(): Promise<RightsDb>;
  consentMail: ConsentMail;
  alarm: AlarmPort;
  log: LogPort;
  orders?: OrdersStore;
}

/** `consent-mail-retry` (AC-63): every 15 min the failed consent mails again; after 24 h one `consent-mail-failed` alarm. */
export function consentMailRetryJob(deps: ConsentMailRetryDeps): PaymentsJob {
  const orders = deps.orders ?? ordersStore;
  return {
    name: 'consent-mail-retry',
    everyMs: CONSENT_MAIL_RETRY_EVERY_MS,
    async run(now) {
      const db = await deps.db();
      for (const row of await orders.consentMailsDue(db, BATCH)) {
        if (row.consentMailDueSince !== null && now - row.consentMailDueSince >= CONSENT_MAIL_GIVE_UP_MS) {
          if (await orders.markOnce(db, row.id, 'consentMailFailedAt', now)) {
            deps.alarm.raise({ level: 'page', source: 'payments', code: 'payments/consent-mail-failed', details: { orderId: row.id } });
          }
          continue;
        }
        await deps.consentMail.send(row.id);
      }
    },
  };
}
