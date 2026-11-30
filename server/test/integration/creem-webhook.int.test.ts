/**
 * SPEC-17 W18 — `POST /api/webhooks/creem`, the pipeline half (AC-14, AC-15, AC-24, EC-6, NFR-4): the exact bytes are
 * verified (insignificant whitespace kept; a re-serialised body fails); 65 KiB → 413; a foreign Origin is not refused;
 * a missing / wrong-secret / one-byte-changed signature → 401 and zero writes; 10 bad ones → one burst page; a failed
 * inbox write → 503 and Creem's retry is processed once; a processing fault → 200 and the `inbox-retry` job completes
 * it on the server clock; 10 failed attempts → `payments/inbox-stuck`.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { paymentsRunnerOf } from '../../src/endpoints/deps';
import type { AlarmInput } from '../../src/ports';
import { testEmail } from '../support/testEmail';
import {
  FAKE_WEBHOOK_SECRET,
  completedEvent,
  inboxRows,
  orderRows,
  paymentsHarness,
  postWebhook,
  resetFake,
  selectPass,
  startOrder,
  type PaymentsHarness,
  type StartedOrder,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
const subjects: string[] = [];
const orderIds: string[] = [];
const eventIds: string[] = [];
let alarms: AlarmInput[] = [];

const order = async (tag: string): Promise<StartedOrder> => {
  const o = await startOrder(p, version, testEmail(tag));
  subjects.push(o.subject);
  orderIds.push(o.orderId);
  return o;
};
const eventCount = async () => Number((await p.pool.query('SELECT count(*)::int AS n FROM payment_events')).rows[0].n);
const passOf = async (orderId: string) => (await p.pool.query('SELECT * FROM passes WHERE grant_ref = $1', [`creem:${orderId}`])).rows;
/**
 * A grant fault after the order committed `paid`: a trigger refuses the pass row of that order (the routes run on the
 * dispatcher's own deps view, so a spy on `rightsOf(p.h.deps)` would not reach them).
 */
const failGrant = async (orderId: string) => {
  if (!/^[0-9a-f-]{36}$/.test(orderId)) throw new Error('bad order id');
  await p.pool.query(`CREATE OR REPLACE FUNCTION t2f_test_grant_fault() RETURNS trigger AS $$
    BEGIN IF NEW.grant_ref = 'creem:${orderId}' THEN RAISE EXCEPTION 'test grant fault'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await p.pool.query('DROP TRIGGER IF EXISTS t2f_test_grant_fault ON passes');
  await p.pool.query('CREATE TRIGGER t2f_test_grant_fault BEFORE INSERT ON passes FOR EACH ROW EXECUTE FUNCTION t2f_test_grant_fault()');
};
const healGrant = async () => {
  await p.pool.query('DROP TRIGGER IF EXISTS t2f_test_grant_fault ON passes');
};
const json = async (res: Response) => (await res.json()) as { ok: boolean; value?: { state: string }; error?: { code: string; reason?: string } };

beforeAll(async () => {
  p = await paymentsHarness();
  version = await selectPass(p.h);
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    alarms.push(a);
    raise(a);
  });
}, 300_000);
beforeEach(async () => {
  alarms = [];
  await resetFake(p.fake);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await p.pool.query('DROP TRIGGER IF EXISTS t2f_test_inbox_fault ON payment_events');
  await p.pool.query('DROP FUNCTION IF EXISTS t2f_test_inbox_fault()');
  await p.pool.query('DROP TRIGGER IF EXISTS t2f_test_grant_fault ON passes');
  await p.pool.query('DROP FUNCTION IF EXISTS t2f_test_grant_fault()');
  await p.pool.query('DELETE FROM payment_events WHERE provider_event_id = ANY($1::text[]) OR order_id = ANY($2::uuid[])', [eventIds, orderIds]);
  await p.pool.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [orderIds.map((id) => `creem:${id}`)]);
  await p.pool.query('DELETE FROM orders WHERE subject = ANY($1::text[])', [subjects]);
  await p.close();
});

describe('creem webhook pipeline', { timeout: 120_000 }, () => {
  it('verifies the exact bytes: odd whitespace passes, the same JSON re-serialised fails (AC-14, NFR-4)', async () => {
    const o = await order('wh-bytes');
    const eventId = `evt_${randomBytes(8).toString('hex')}`;
    eventIds.push(eventId);
    const compact = completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId });
    const spaced = JSON.stringify(JSON.parse(compact), null, 3) + '\n  ';
    const sigOfSpaced = createHmac('sha256', FAKE_WEBHOOK_SECRET).update(spaced).digest('hex');

    // The compact form signed for the spaced bytes → 401, nothing stored.
    const before = await eventCount();
    expect((await postWebhook(p.h, compact, { signature: sigOfSpaced })).status).toBe(401);
    expect(await eventCount()).toBe(before);

    const ok = await postWebhook(p.h, spaced, { signature: sigOfSpaced });
    expect(ok.status).toBe(200);
    expect((await json(ok)).value?.state).toBe('processed');
    const rows = await inboxRows(p.pool, { eventId });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.state).toBe('processed');
    expect(rows[0]!.order_id).toBe(o.orderId);
    // A whitelisted projection, never the raw body (AC-49).
    expect(rows[0]!.projection).not.toHaveProperty('object');
    expect((await orderRows(p.pool, { id: o.orderId }))[0]!.status).toBe('paid');
  });

  it('65 KiB → 413 before anything is read or stored (AC-14)', async () => {
    const before = await eventCount();
    const res = await postWebhook(p.h, `{"pad":"${'x'.repeat(66_000)}"}`);
    expect(res.status).toBe(413);
    expect(await eventCount()).toBe(before);
  });

  it('a signed event of the other mode (object.mode prod while CREEM_MODE is test) → 200 ignored, nothing stored, one page (S17-08)', async () => {
    const o = await order('wh-mode');
    const eventId = `evt_${randomBytes(8).toString('hex')}`;
    eventIds.push(eventId);
    const ev = JSON.parse(completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId })) as { object: Record<string, unknown> };
    ev.object.mode = 'prod';
    const before = await eventCount();
    const res = await postWebhook(p.h, JSON.stringify(ev));
    expect(res.status).toBe(200);
    expect((await json(res)).value?.state).toBe('ignored');
    expect(await eventCount()).toBe(before);
    expect((await orderRows(p.pool, { id: o.orderId }))[0]!.status).toBe('pending');
    expect(alarms.filter((a) => a.code === 'payments/mode-mismatch')).toEqual([expect.objectContaining({ level: 'page', details: { eventId } })]);
  });

  it('a foreign Origin is not refused (sameOriginExempt) and no cookie is set', async () => {
    const o = await order('wh-origin');
    const raw = completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId });
    eventIds.push(JSON.parse(raw).id as string);
    const sig = createHmac('sha256', FAKE_WEBHOOK_SECRET).update(raw).digest('hex');
    const res = await p.h.dispatch(
      new Request('http://127.0.0.1:3000/api/webhooks/creem', {
        method: 'POST',
        body: raw,
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
          'creem-signature': sig,
          'x-t2f-edge': String(p.h.deps.env.vars.T2F_EDGE_SECRET),
          'x-t2f-client': '203.0.113.51;Creem',
        },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('missing / wrong secret / one byte changed → 401, zero writes, a log alarm each (AC-15)', async () => {
    const o = await order('wh-bad');
    const raw = completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId });
    const before = await eventCount();
    const wrong = createHmac('sha256', 'whsec_other').update(raw).digest('hex');
    const flipped = Buffer.from(raw);
    flipped[flipped.length - 3] = flipped[flipped.length - 3]! ^ 0x01;
    const good = createHmac('sha256', FAKE_WEBHOOK_SECRET).update(raw).digest('hex');
    for (const res of [
      await postWebhook(p.h, raw, { signature: null }),
      await postWebhook(p.h, raw, { signature: wrong }),
      await postWebhook(p.h, flipped, { signature: good }),
      await postWebhook(p.h, raw, { signature: good.slice(0, 63) }),
    ]) {
      expect(res.status).toBe(401);
      expect((await json(res)).error?.code).toBe('unauthorized');
    }
    expect(await eventCount()).toBe(before);
    expect((await orderRows(p.pool, { id: o.orderId }))[0]!.status).toBe('pending');
    expect(await passOf(o.orderId)).toHaveLength(0);
    expect(alarms.filter((a) => a.code === 'payments/webhook-signature' && a.level === 'log')).toHaveLength(4);
  });

  it('10 bad signatures in 10 min → exactly one burst page (AC-15)', async () => {
    await p.h.deps.redis.del('payments:webhook-signature-bad');
    for (let i = 0; i < 12; i += 1) expect((await postWebhook(p.h, `{"n":${i}}`, { signature: 'ab'.repeat(32) })).status).toBe(401);
    const burst = alarms.filter((a) => a.code === 'payments/webhook-signature-burst');
    expect(burst).toHaveLength(1);
    expect(burst[0]).toMatchObject({ level: 'page', source: 'payments', details: { count: 10 } });
    await p.h.deps.redis.del('payments:webhook-signature-bad');
  });

  it('inbox write fails → 503; the same delivery retried → 200, processed once (AC-24, EC-6)', async () => {
    const o = await order('wh-503');
    const eventId = `evt_fail${randomBytes(6).toString('hex')}`;
    eventIds.push(eventId);
    const raw = completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId });
    await p.pool.query(`CREATE OR REPLACE FUNCTION t2f_test_inbox_fault() RETURNS trigger AS $$
      BEGIN IF NEW.provider_event_id LIKE 'evt_fail%' THEN RAISE EXCEPTION 'test inbox fault'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await p.pool.query('CREATE TRIGGER t2f_test_inbox_fault BEFORE INSERT ON payment_events FOR EACH ROW EXECUTE FUNCTION t2f_test_inbox_fault()');
    try {
      const res = await postWebhook(p.h, raw);
      expect(res.status).toBe(503);
      expect((await json(res)).error?.code).toBe('unavailable');
      expect(await inboxRows(p.pool, { eventId })).toHaveLength(0);
      expect((await orderRows(p.pool, { id: o.orderId }))[0]!.status).toBe('pending');
    } finally {
      await p.pool.query('DROP TRIGGER IF EXISTS t2f_test_inbox_fault ON payment_events');
    }
    const retry = await postWebhook(p.h, raw);
    expect(retry.status).toBe(200);
    expect((await json(retry)).value?.state).toBe('processed');
    const again = await postWebhook(p.h, raw);
    expect((await json(again)).value?.state).toBe('duplicate');
    expect(await inboxRows(p.pool, { eventId })).toHaveLength(1);
    expect(await passOf(o.orderId)).toHaveLength(1);
  });

  it('processing fault → 200; inbox-retry completes it within 60 s of server time (AC-24, [П-3] heal)', async () => {
    const o = await order('wh-retry');
    const eventId = `evt_${randomBytes(8).toString('hex')}`;
    eventIds.push(eventId);
    await failGrant(o.orderId);
    try {
      const res = await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId }));
      expect(res.status).toBe(200);
      expect((await json(res)).value?.state).toBe('received');
      // The order committed `paid` before the grant failed; the pass is not there yet.
      expect((await orderRows(p.pool, { id: o.orderId }))[0]!.status).toBe('paid');
      expect(await passOf(o.orderId)).toHaveLength(0);
      const row = (await inboxRows(p.pool, { eventId }))[0]!;
      expect(row.state).toBe('received');
      await healGrant();

      const runner = paymentsRunnerOf(p.h.deps);
      const receivedAt = Number(row.received_at);
      // Too fresh (still in its inline run): not picked.
      await runner.tick(receivedAt + 5_000, ['inbox-retry']);
      expect((await inboxRows(p.pool, { eventId }))[0]!.state).toBe('received');
      // 15 s later (the job's interval, ≤ 60 s): processed, pass granted.
      expect((await runner.tick(receivedAt + 15_000, ['inbox-retry']))['inbox-retry']).toBe('ran');
      const done = (await inboxRows(p.pool, { eventId }))[0]!;
      expect(done.state).toBe('processed');
      expect(Number(done.attempts)).toBe(2);
      expect(await passOf(o.orderId)).toHaveLength(1);
    } finally {
      await healGrant();
    }
  });

  it('10 failed attempts → one inbox-stuck page, then the row is left alone (AC-24)', async () => {
    const o = await order('wh-stuck');
    const eventId = `evt_${randomBytes(8).toString('hex')}`;
    eventIds.push(eventId);
    await failGrant(o.orderId);
    try {
      expect((await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId }))).status).toBe(200);
      const runner = paymentsRunnerOf(p.h.deps);
      const at = Number((await inboxRows(p.pool, { eventId }))[0]!.received_at) + 60_000;
      for (let i = 0; i < 11; i += 1) await runner.tick(at + i * 15_000, ['inbox-retry']);
      const row = (await inboxRows(p.pool, { eventId }))[0]!;
      expect(row.state).toBe('received');
      expect(Number(row.attempts)).toBe(10);
      const stuck = alarms.filter((a) => a.code === 'payments/inbox-stuck');
      expect(stuck).toHaveLength(1);
      expect(stuck[0]).toMatchObject({ level: 'page', details: { eventId, attempts: 10 } });
    } finally {
      await healGrant();
      // Leave nothing `received` for other tests' retry runs.
      await p.pool.query(`UPDATE payment_events SET state = 'ignored' WHERE provider_event_id = $1`, [eventId]);
    }
  });

  it('stuck after 10 attempts, then a manual resend (new event id, same checkout) → processed, pass granted (S17-04)', async () => {
    const o = await order('wh-resend');
    const eventId = `evt_${randomBytes(8).toString('hex')}`;
    const resendId = `evt_${randomBytes(8).toString('hex')}`;
    eventIds.push(eventId, resendId);
    await failGrant(o.orderId);
    try {
      expect((await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId }))).status).toBe(200);
      const runner = paymentsRunnerOf(p.h.deps);
      const at = Number((await inboxRows(p.pool, { eventId }))[0]!.received_at) + 60_000;
      for (let i = 0; i < 11; i += 1) await runner.tick(at + i * 15_000, ['inbox-retry']);
      expect(Number((await inboxRows(p.pool, { eventId }))[0]!.attempts)).toBe(10);
      await healGrant();
      // Once stuck, a resend with the same business key revives the original row (before that it is a plain duplicate).
      const res = await postWebhook(p.h, completedEvent({ orderId: o.orderId, checkoutId: o.checkoutId, eventId: resendId }));
      expect(res.status).toBe(200);
      expect((await json(res)).value?.state).toBe('processed');
      expect((await inboxRows(p.pool, { eventId }))[0]!.state).toBe('processed');
      expect((await inboxRows(p.pool, { eventId: resendId }))[0]!.state).toBe('duplicate');
      expect(await passOf(o.orderId)).toHaveLength(1);
    } finally {
      await healGrant();
      await p.pool.query(`UPDATE payment_events SET state = 'ignored' WHERE provider_event_id = $1 AND state = 'received'`, [eventId]);
    }
  });
});
