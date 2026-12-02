/**
 * SPEC-17 W27 — the card-testing guard over the fake Creem (AC-38, [А18], [А25], [П-9]):
 * - 20 starts by new subjects in 10 min → one `payments/card-testing` (`page`) and the guard up for 1 h;
 * - while up, a new subject gets 1 start per 10 min (by subject and by `ipDay`): the 21st subject's second start and
 *   another new subject on the same `ipDay` → `rate_limited`; more starts raise no second alarm;
 * - an existing buyer (an order older than 10 min) is never throttled;
 * - +1 h on the server clock → normal again; 10 orders expired unpaid also raise the guard;
 * - through `POST /api/checkout`: the second start of a new account while up → 429.
 * The service is driven with its server clock set by the test (`now`). Since SPEC-19 AC-22 every buyer is an account
 * with a verified email: each test subject is a `users` row inserted on its first start.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardTestingOf, paymentsDepsOf } from '../../src/endpoints/deps';
import { createPaymentsService } from '../../src/payments/service';
import type { AlarmInput } from '../../src/ports';
import { testEmail } from '../support/testEmail';
import { ORIGIN } from './helpers';
import {
  clientId,
  newJar,
  orderRows,
  paymentsHarness,
  resetFake,
  resetStartIpLimits,
  selectPass,
  signedInJar,
  startBody,
  subjectOf,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let alarms: AlarmInput[] = [];
const subjects: string[] = [];
const MIN = 60_000;

const guard = () => cardTestingOf(p.h.deps);
const cardAlarms = () => alarms.filter((a) => a.code === 'payments/card-testing');

interface Who {
  subject: string;
  device: string;
  ipDay: string;
}
const newWho = (ipDay = `ip-${randomUUID()}`): Who => {
  const subject = randomUUID();
  subjects.push(subject);
  return { subject, device: `dev-${randomUUID()}`, ipDay };
};

/** One start of `who` at server time `now` (a new client id each time). */
async function start(who: Who, now: number): Promise<{ ok: boolean; error?: { code: string } }> {
  const svc = createPaymentsService({ ...paymentsDepsOf(p.h.deps), now: () => now });
  const body = startBody(version, { clientId: clientId() });
  await p.pool.query(`INSERT INTO users (id, name, email, email_verified) VALUES ($1::uuid, '', $2, true) ON CONFLICT DO NOTHING`, [who.subject, testEmail(`ct-${who.subject.slice(0, 8)}`)]);
  return (await svc.start({ subject: who.subject, subjectKind: 'account', device: who.device, origin: ORIGIN, ipDay: who.ipDay, body: body as never })) as never;
}

beforeAll(async () => {
  p = await paymentsHarness();
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    alarms.push(a);
    raise(a);
  });
}, 300_000);
beforeEach(async () => {
  await resetStartIpLimits(p.h);
  await resetFake(p.fake);
  version = await selectPass(p.h);
  await guard().reset();
  await p.h.deps.redis.deleteByPrefix('rl:checkout-start-tight:');
  alarms = [];
});
afterAll(async () => {
  if (!p) return;
  await guard().reset();
  await p.h.deps.redis.deleteByPrefix('rl:checkout-start-tight:');
  if (subjects.length > 0) await p.pool.query('DELETE FROM orders WHERE subject = ANY($1)', [subjects]);
  if (subjects.length > 0) await p.pool.query('DELETE FROM users WHERE id::text = ANY($1) AND name = $2', [subjects, '']);
  await p.close();
});

describe('card testing (AC-38)', () => {
  it('20 new-subject starts → one alarm + 1 h tightening of new subjects; an existing buyer is not throttled; +1 h → normal', async () => {
    const t0 = Date.now();
    // An existing buyer: an order created 11 min before the burst.
    const buyer = newWho();
    expect((await start(buyer, t0 - 11 * MIN)).ok).toBe(true);

    for (let i = 0; i < 19; i++) expect((await start(newWho(), t0 + i)).ok).toBe(true);
    expect(cardAlarms()).toHaveLength(0);
    expect(await guard().tightUntil()).toBeNull();
    expect((await start(newWho(), t0 + 19)).ok).toBe(true); // the 20th: raises the guard, claims its one start
    expect(cardAlarms()).toHaveLength(1);
    expect(cardAlarms()[0]).toMatchObject({ level: 'page', source: 'payments', details: { starts: 20, expired: 0 } });
    expect(await guard().tightUntil()).toBe(t0 + 19 + 60 * MIN);

    const s21 = newWho();
    expect((await start(s21, t0 + 30)).ok).toBe(true);
    expect(await start(s21, t0 + 31)).toEqual({ ok: false, error: expect.objectContaining({ code: 'rate_limited' }) });
    // Another new subject from the same client (ipDay) is throttled too.
    expect(await start(newWho(s21.ipDay), t0 + 32)).toEqual({ ok: false, error: expect.objectContaining({ code: 'rate_limited' }) });
    expect(cardAlarms()).toHaveLength(1);

    // The existing buyer starts twice more, unthrottled.
    expect((await start(buyer, t0 + 40)).ok).toBe(true);
    expect((await start(buyer, t0 + 41)).ok).toBe(true);
    expect(await orderRows(p.pool, { subject: buyer.subject })).toHaveLength(3);

    // +1 h: a new subject starts twice again.
    const later = newWho();
    expect((await start(later, t0 + 61 * MIN)).ok).toBe(true);
    expect((await start(later, t0 + 61 * MIN + 1)).ok).toBe(true);
    expect(cardAlarms()).toHaveLength(1);
  });

  it('10 orders expired unpaid in 10 min → the guard and one alarm', async () => {
    const t0 = Date.now();
    for (let i = 0; i < 9; i++) await guard().expiredUnpaid(t0 + i * 1_000);
    expect(cardAlarms()).toHaveLength(0);
    await guard().expiredUnpaid(t0 + 9_000);
    await guard().expiredUnpaid(t0 + 10_000);
    expect(cardAlarms()).toHaveLength(1);
    expect(cardAlarms()[0]!.details).toMatchObject({ expired: 10 });
    expect(await guard().tightUntil()).toBe(t0 + 9_000 + 60 * MIN);
  });

  it('through POST /api/checkout: while up, the second start of a new account → 429', async () => {
    await guard().expiredUnpaid(Date.now());
    for (let i = 0; i < 9; i++) await guard().expiredUnpaid(Date.now());
    expect(await guard().tightUntil()).not.toBeNull();
    const jar = await signedInJar(p, testEmail('ct-http'), newJar());
    const first = await p.h.call('/api/checkout', { body: startBody(version), jar });
    expect(first.status).toBe(200);
    subjects.push(await subjectOf(p.h, jar));
    const second = await p.h.call('/api/checkout', { body: startBody(version), jar });
    expect(second.status).toBe(429);
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
  });
});
