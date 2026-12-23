/**
 * SPEC-17 W54 — the `passPurchaseConsent` mail over the fake Creem and a recording mail service (AC-63, [П-7a]):
 * - the fake's delivery + 2 redeliveries → one grant and ONE mail, to the payment email, with the order's locale, the
 *   stored consent strings of its text version and the version itself (uk/en/es/fr; an unknown locale → en);
 * - SMTP down → the pass is granted anyway, `consent_mail_due_since` set; the `consent-mail-retry` job sends it once;
 * - refused by the daily ceiling → retried the same way;
 * - 24 h without success → one `payments/consent-mail-failed` page, no more attempts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@time2fest/contracts';
import { paymentsRunnerOf } from '../../src/endpoints/deps';
import type { MailService } from '../../src/mail/ports';
import { CONSENT_TEXTS, passPurchaseConsentMailId } from '../../src/mail/templates/passPurchaseConsent';
import type { AlarmInput } from '../../src/ports';
import { testEmail } from '../support/testEmail';
import {
  fakeDeliveries,
  fakeKnobs,
  fakeRequests,
  newJar,
  orderRows,
  payCheckout,
  paymentsHarness,
  recordingMail,
  resetFake,
  selectPass,
  signedInJar,
  startBody,
  until,
  webhookForwarder,
  type PaymentsHarness,
  type RecordingMail,
  resetStartIpLimits,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let forwarder: { url: string; close(): Promise<void> };
let mail: RecordingMail;
let savedMail: MailService | undefined;
const orderIds: string[] = [];
let alarms: AlarmInput[] = [];
const MIN = 60_000;
const NEWEST = LEGAL_TEXT_VERSIONS.at(-1)!;
const SUBJECT_WORD = { uk: 'Новорічний пас', en: 'New Year Pass', es: 'Pase de Año Nuevo', fr: 'Pass Nouvel An' } as const;

interface Started {
  orderId: string;
  checkoutId: string;
  email: string;
}

/** An order of a fresh signed-in account (its email is the payment email) with the given site locale and the newest consent text version. */
async function start(tag: string, locale: string): Promise<Started> {
  const email = testEmail(tag);
  const res = await p.h.call('/api/checkout', {
    body: startBody(version, { locale, consent: { age18: true, immediateSupply: true, textVersion: NEWEST } }),
    jar: await signedInJar(p, email, newJar()),
  });
  const json = (await res.json()) as { ok: boolean; value?: { order: { id: string } } };
  expect(json.ok).toBe(true);
  const orderId = json.value!.order.id;
  orderIds.push(orderId);
  const r = (await orderRows(p.pool, { id: orderId }))[0]!;
  return { orderId, checkoutId: String(r.creem_checkout_id), email };
}
const row = async (id: string) => (await orderRows(p.pool, { id }))[0]!;
const passOf = async (orderId: string) => (await p.pool.query('SELECT * FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows;
const mailsOf = (orderId: string) => mail.sent.filter((m) => m.id === passPurchaseConsentMailId(orderId));
async function paid(o: Started): Promise<Record<string, unknown>> {
  expect((await payCheckout(p.fake, o.checkoutId)).ok).toBe(true);
  const r = await until(async () => {
    const x = await row(o.orderId);
    return x.status === 'paid' && (await passOf(o.orderId)).length === 1 && (x.consent_mail_at !== null || x.consent_mail_due_since !== null) ? x : undefined;
  }, 15_000);
  expect(r).toBeDefined();
  return r!;
}
const tick = (at: number) => paymentsRunnerOf(p.h.deps).tick(at, ['consent-mail-retry']);

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  forwarder = await webhookForwarder(p.h);
  savedMail = p.h.deps.mail;
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    alarms.push(a);
    raise(a);
  });
}, 300_000);
beforeEach(async () => {
  await resetStartIpLimits(p.h);
  alarms = [];
  mail = recordingMail();
  p.h.deps.mail = mail as unknown as MailService;
  await resetFake(p.fake);
  await fakeKnobs(p.fake, { webhookUrl: forwarder.url });
});
afterAll(async () => {
  vi.restoreAllMocks();
  p.h.deps.mail = savedMail;
  await forwarder.close();
  await p.pool.query('DELETE FROM payment_events WHERE order_id = ANY($1::uuid[])', [orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orderIds]);
  await p.close();
});

describe('passPurchaseConsent mail (AC-63)', { timeout: 120_000 }, () => {
  it('delivery + 2 redeliveries → one pass, one mail with the stored consent and version', async () => {
    const o = await start('cm-dup', 'uk');
    await paid(o);
    // The fake logs a delivery only after our response; the order can already be paid by then: wait for the log entry.
    const first = (await until(async () => (await fakeDeliveries(p.fake)).find((d) => d.eventType === 'checkout.completed'), 10_000))!;
    const redeliver = () => fetch(`${p.fake.url}/_control/creem/redeliver`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ eventId: first.eventId }) });
    await redeliver();
    await redeliver();
    await until(async () => ((await fakeDeliveries(p.fake)).filter((d) => d.eventType === 'checkout.completed').length >= 3 ? true : undefined), 10_000);
    expect(await passOf(o.orderId)).toHaveLength(1);
    expect(mailsOf(o.orderId)).toHaveLength(1);
    const m = mailsOf(o.orderId)[0]!;
    expect(m).toMatchObject({ to: o.email, class: 'other' });
    expect(m.text).toContain(CONSENT_TEXTS[NEWEST]!.uk.age18);
    expect(m.text).toContain(CONSENT_TEXTS[NEWEST]!.uk.immediateSupply);
    expect(m.text).toContain(NEWEST);
    expect(m.text).toContain(o.orderId);
    expect((await row(o.orderId)).consent_mail_at).not.toBeNull();
  });

  it('each locale gets its own language; an unknown locale falls back to en (SPEC-25 AC-38)', async () => {
    const seen = new Set<string>();
    for (const [locale, expected] of [['uk', 'uk'], ['en', 'en'], ['es', 'es'], ['fr', 'fr'], ['de', 'en']] as const) {
      const o = await start(`cm-${locale}`, locale);
      await paid(o);
      expect((await row(o.orderId)).locale).toBe(expected);
      const m = mailsOf(o.orderId);
      expect(m).toHaveLength(1);
      expect(m[0]!.text).toContain(CONSENT_TEXTS[NEWEST]![expected].immediateSupply);
      expect(m[0]!.text).toContain(NEWEST);
      expect(m[0]!.subject).toContain(SUBJECT_WORD[expected]);
      seen.add(m[0]!.subject);
    }
    // uk, en, es, fr letters differ (the de order shares the en subject): 4 distinct subjects over 5 letters
    expect(seen.size).toBe(4);
  });

  it('Creem gets one product_id for every locale and a customer with the email only (SPEC-25 AC-42)', async () => {
    await resetFake(p.fake);
    for (const locale of ['uk', 'en', 'es', 'fr']) await start(`cm-creem-${locale}`, locale);
    const starts = (await fakeRequests(p.fake)).filter((r) => r.method === 'POST' && r.path === '/v1/checkouts');
    expect(starts).toHaveLength(4);
    expect(new Set(starts.map((r) => r.body?.product_id)).size).toBe(1);
    for (const r of starts) {
      const customer = r.body?.customer as Record<string, unknown>;
      expect(Object.keys(customer)).toEqual(['email']);
      expect(JSON.stringify(r.body)).not.toMatch(/locale|"name"|"lang/i);
    }
  });

  it('SMTP down → the pass is granted, the job sends the mail once later; refused by the ceiling → retried too', async () => {
    for (const mode of ['down', 'ceiling'] as const) {
      mail.mode = mode;
      const o = await start(`cm-${mode}`, 'fr');
      const r = await paid(o);
      expect(await passOf(o.orderId)).toHaveLength(1);
      expect(r.consent_mail_at).toBeNull();
      expect(r.consent_mail_due_since).not.toBeNull();
      expect(mailsOf(o.orderId)).toHaveLength(0);

      mail.mode = 'ok';
      await tick(Date.now() + 15 * MIN);
      await tick(Date.now() + 30 * MIN);
      expect(mailsOf(o.orderId)).toHaveLength(1);
      expect((await row(o.orderId)).consent_mail_at).not.toBeNull();
    }
  });

  it('24 h without success → one consent-mail-failed page, then no more attempts', async () => {
    mail.mode = 'down';
    const o = await start('cm-giveup', 'es');
    const r = await paid(o);
    const since = Number(r.consent_mail_due_since);
    await tick(since + 15 * MIN);
    const attempts = mail.attempts;
    await tick(since + 24 * 60 * MIN + 1);
    await tick(since + 25 * 60 * MIN);
    expect(alarms.filter((a) => a.code === 'payments/consent-mail-failed' && a.details?.orderId === o.orderId)).toEqual([
      { level: 'page', source: 'payments', code: 'payments/consent-mail-failed', details: { orderId: o.orderId } },
    ]);
    expect(mail.attempts).toBe(attempts);
    expect((await row(o.orderId)).consent_mail_failed_at).not.toBeNull();
    expect(await passOf(o.orderId)).toHaveLength(1);
  });
});
