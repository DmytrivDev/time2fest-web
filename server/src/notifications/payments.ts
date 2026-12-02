/**
 * SPEC-19 W12, W18 — the financial (`pay`) and "set up your account" (`account`) items from `payments.order-changed`
 * ([П-6], [П-7]; AC-16…AC-20, AC-27), application ring. Payments never import this module.
 * - Subject = the buyer account when it is set and still exists, else the order's subject (a legacy device order's
 *   guest). A subject without a `users` row (erased, AC-20) gets nothing: the SPEC-17 auto-refund mail is the only word.
 * - `pay:<season>:<orderId>:<change>`, `params {change, reason?, orderId}`, `href` the pass page. Service kinds ignore
 *   the settings (the service's `shouldCreate`) and are never mailed (no mail port here, AC-18).
 * - On `paid` for an account buyer whose profile has no nick: `account:<season>:setup` (`params {action:'setup'}`,
 *   `href` the account page with the profile form).
 * - The bus does not redeliver to a failing subscriber, so a failed attempt is retried here in the background
 *   (1 s / 5 s / 25 s by default; the keyed insert makes a retry safe, AC-19) without holding the bus; after the last
 *   failure alarm `notif/pay-undelivered` (`log`, order id only).
 */
import type { NotifParamsByKind } from '@time2fest/contracts';
import { notifKeys } from '../domain/notifications/keys';
import type { EventSubscriber, InternalEvent } from '../events/ports';
import { isOrderChangedPayload, ORDER_CHANGED_TOPIC, type OrderChangedPayload } from '../payments/events';
import type { RightsQuery } from '../rights/ports';
import type { NewNotif } from './ports';
import type { NotificationsService } from './service';

export const PAY_NOTIF_HREF = '/pass/';
export const ACCOUNT_NOTIF_HREF = '/account/';
export const PAY_RETRY_DELAYS_MS: readonly number[] = [1_000, 5_000, 25_000];

export interface PayNotifDeps {
  service: Pick<NotificationsService, 'create'>;
  db(): Promise<RightsQuery>;
  now(): number;
  alarm: { raise(a: { level: 'page' | 'log'; source: string; code: string; details?: Record<string, unknown> }): void };
  log: { warn(fields: Record<string, unknown>): void };
  /** Delays between attempts (tests shorten them). */
  retryDelaysMs?: readonly number[];
}

async function userExists(q: RightsQuery, id: string): Promise<boolean> {
  const res = await q.query(`SELECT 1 FROM users WHERE id::text = $1`, [id]);
  return res.rowCount > 0;
}

/** `true` when the account has a profile row with a nick (read-only). */
export async function hasNick(q: RightsQuery, subject: string): Promise<boolean> {
  const res = await q.query<{ nick: string | null }>(`SELECT nick FROM profiles WHERE subject_id = $1`, [subject]);
  const nick = res.rows[0]?.nick;
  return typeof nick === 'string' && nick !== '';
}

/** Creates the items of one event (idempotent by key). */
export async function deliverOrderChanged(deps: PayNotifDeps, p: OrderChangedPayload): Promise<void> {
  // Owner rule 2026-12-02: `account-deleted` is only a checkout completing after the erase: nobody is left to get a bell item.
  if (p.reason === 'account-deleted') return;
  const q = await deps.db();
  const accountAlive = p.accountId !== null && (await userExists(q, p.accountId));
  const subject = accountAlive && p.accountId !== null ? p.accountId : p.subject;
  if (!accountAlive && !(await userExists(q, subject))) return;
  const now = deps.now();
  const params: NotifParamsByKind['pay'] = { change: p.change, orderId: p.orderId, ...(p.reason !== undefined ? { reason: p.reason } : {}) };
  const pay: NewNotif = { id: notifKeys.pay(p.season, p.orderId, p.change), kind: 'pay', season: p.season, params, href: PAY_NOTIF_HREF, createdAt: now };
  await deps.service.create(subject, pay);
  if (p.change === 'paid' && accountAlive && !(await hasNick(q, subject))) {
    const account: NewNotif = { id: notifKeys.account(p.season), kind: 'account', season: p.season, params: { action: 'setup' }, href: ACCOUNT_NOTIF_HREF, createdAt: now };
    await deps.service.create(subject, account);
  }
}

export function createPayNotifSubscriber(depsOf: () => Promise<PayNotifDeps>): EventSubscriber {
  async function attempt(p: OrderChangedPayload, n: number): Promise<void> {
    let deps: PayNotifDeps | undefined;
    try {
      deps = await depsOf();
      await deliverOrderChanged(deps, p);
    } catch {
      const delays = deps?.retryDelaysMs ?? PAY_RETRY_DELAYS_MS;
      const warn = (fields: Record<string, unknown>) => {
        try {
          deps?.log.warn(fields);
        } catch {
          // A logger never throws.
        }
      };
      const delay = delays[n];
      if (delay === undefined) {
        warn({ event: 'notif-pay', result: 'undelivered', orderId: p.orderId, change: p.change });
        try {
          deps?.alarm.raise({ level: 'log', source: 'notifications', code: 'notif/pay-undelivered', details: { orderId: p.orderId } });
        } catch {
          // An alarm never fails the subscriber.
        }
        return;
      }
      warn({ event: 'notif-pay', result: 'retry', attempt: n + 1, orderId: p.orderId, change: p.change });
      const timer = setTimeout(() => void attempt(p, n + 1), delay);
      timer.unref?.();
    }
  }

  return {
    key: 'notif-pay',
    topic: ORDER_CHANGED_TOPIC,
    async handle(event: InternalEvent) {
      if (!isOrderChangedPayload(event.payload)) return;
      await attempt(event.payload, 0);
    },
  };
}
