/**
 * SPEC-17 W27 — the Creem failure signal and the payments autopause over the fake Creem (AC-13 count, AC-34…AC-37,
 * EC-11, EC-12):
 * - `400` ×10 on starts (bad data we send) → no failure counted, payments stay on;
 * - `500`, timeout, `403` → each counted once; `429` (our request rate, S17-01) never counts — 10 in 60 s raise one
 *   `payments/creem-rate-limited` (`log`);
 * - 3 failures in 60 s → `payments:false`, `pause:'auto'`, one journal row by CAP-PAY, one `payments/autopause`,
 *   snapshot `payments:false`; more failures → no second row or alarm;
 * - healthy checks for 5 min → resumed + `payments/autoresume` (`page`: reaches Telegram); unhealthy 30 min → `payments/autopause-long`
 *   and again every 30 min;
 * - a manual pause (also one put over an auto pause) + 10 min of healthy checks → still off; failures never touch it.
 * The `health` job is driven by `tick(now, ['health'])` on the server clock.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { autopauseOf, paymentsDepsOf, paymentsRunnerOf, siteOf } from '../../src/endpoints/deps';
import { FAKE_API_KEY } from '../../../fakes/creem/server.mjs';
import { payloadOf } from '../../src/container';
import { createCreemClient } from '../../src/payments/creem';
import { createPaymentsService } from '../../src/payments/service';
import { readSnapshot } from '../../src/site/snapshot';
import type { AlarmInput } from '../../src/ports';
import { testEmail } from '../support/testEmail';
import { ORIGIN } from './helpers';
import {
  FAKE_PRODUCT_ID,
  clientId,
  fakeKnobs,
  paymentsHarness,
  resetCardTesting,
  resetFake,
  selectPass,
  setSwitch,
  signedInJar,
  startBody,
  subjectOf,
  until,
  type PaymentsHarness,
} from './payments-support';

let p: PaymentsHarness;
let version = 0;
let alarms: AlarmInput[] = [];
let infos: Record<string, unknown>[] = [];
const subjects: string[] = [];
const MIN = 60_000;

const autopause = () => autopauseOf(p.h.deps);
const tick = (at: number) => paymentsRunnerOf(p.h.deps).tick(at, ['health']);
const site = () => siteOf(p.h.deps).store.read();
const failures = () => autopause().failureCount(Date.now());
const alarmsOf = (code: string) => alarms.filter((a) => a.code === code);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let account: string | null = null;

/** One start through the service by one signed-in account (SPEC-19: a guest start is refused before Creem is called). */
async function start(): Promise<unknown> {
  const svc = createPaymentsService(paymentsDepsOf(p.h.deps));
  await resetCardTesting(p.h); // one account starts many times here: lift the per-account tight limit
  if (account === null) {
    const jar = await signedInJar(p, testEmail('ap'));
    account = await subjectOf(p.h, jar);
    subjects.push(account);
  }
  const body = startBody(version, { clientId: clientId() });
  return svc.start({ subject: account, subjectKind: 'account', device: `dev-${randomUUID()}`, origin: ORIGIN, body: body as never });
}

/** Waits until the failure window holds `n`. */
async function failuresReach(n: number): Promise<void> {
  expect(await until(async () => ((await failures()) >= n ? true : undefined), 3_000), `failure window did not reach ${n}`).toBe(true);
}

async function journalRows(after: number): Promise<Record<string, unknown>[]> {
  const payload = await payloadOf(p.h.deps)();
  return (
    await payload.find({
      collection: 'audit-log',
      where: { and: [{ id: { greater_than: after } }, { action: { equals: 'site.switch' } }] },
      sort: 'id',
      pagination: false,
      overrideAccess: true,
      depth: 0,
    })
  ).docs as unknown as Record<string, unknown>[];
}
async function maxJournalId(): Promise<number> {
  const payload = await payloadOf(p.h.deps)();
  const doc = (await payload.find({ collection: 'audit-log', sort: '-id', limit: 1, overrideAccess: true, depth: 0 })).docs[0] as { id?: number } | undefined;
  return Number(doc?.id ?? 0);
}

/** Trips the autopause with 3 Creem failures on starts; returns once the site shows the auto pause. */
async function tripByStarts(): Promise<void> {
  await fakeKnobs(p.fake, { down: true });
  for (let i = 0; i < 3; i++) expect(await start()).toEqual({ ok: false, error: { code: 'unavailable' } });
  const paused = await until(async () => ((await site()).paymentsPause === 'auto' ? true : undefined), 3_000);
  expect(paused, 'payments were not auto-paused').toBe(true);
  await fakeKnobs(p.fake, { down: false });
}

beforeAll(async () => {
  p = await paymentsHarness();
  const raise = p.h.deps.alarm.raise.bind(p.h.deps.alarm);
  vi.spyOn(p.h.deps.alarm, 'raise').mockImplementation((a) => {
    alarms.push(a);
    raise(a);
  });
  const info = p.h.deps.log.info.bind(p.h.deps.log);
  vi.spyOn(p.h.deps.log, 'info').mockImplementation((f) => {
    infos.push(f);
    info(f);
  });
}, 300_000);
beforeEach(async () => {
  await resetFake(p.fake);
  // The client's `onOutcome` is fire-and-forget: let the previous test's last failure reports land before the reset,
  // or one of them can trip the freshly reset switch and leak a `payments/autopause` into this test.
  await sleep(300);
  version = await selectPass(p.h);
  await autopause().reset();
  alarms = [];
  infos = [];
});
afterAll(async () => {
  if (!p) return;
  await autopause().reset();
  if (subjects.length > 0) await p.pool.query('DELETE FROM orders WHERE subject = ANY($1)', [subjects]);
  await p.close();
});

describe('failure classification (AC-34, [А17])', () => {
  it('400 ×10 on starts (our data) → nothing counted, payments stay on', async () => {
    await fakeKnobs(p.fake, { forceStatus: 400 });
    for (let i = 0; i < 10; i++) expect(await start()).toEqual({ ok: false, error: { code: 'unavailable' } });
    await sleep(300);
    expect(await failures()).toBe(0);
    const record = await site();
    expect(record.switches.payments).toBe(true);
    expect(record.paymentsPause).toBeNull();
    expect(alarmsOf('payments/autopause')).toHaveLength(0);
  });

  it('500, timeout and 403 are each counted once', async () => {
    const ap = autopause();
    const client = (apiKey: string, timeoutMs = 5_000) => createCreemClient({ baseUrl: p.fake.url, apiKey, fetch, timeoutMs, onOutcome: ap.onOutcome });
    const cases: { name: string; knobs: Record<string, unknown>; call: () => Promise<unknown> }[] = [
      { name: '500', knobs: { forceStatus: 500 }, call: () => client(FAKE_API_KEY).getProduct(FAKE_PRODUCT_ID) },
      { name: 'timeout', knobs: { slowMs: 600 }, call: () => client(FAKE_API_KEY, 150).getProduct(FAKE_PRODUCT_ID) },
      { name: '403', knobs: {}, call: () => client('wrong-key').getProduct(FAKE_PRODUCT_ID) },
    ];
    for (const c of cases) {
      await ap.reset();
      await resetFake(p.fake);
      await fakeKnobs(p.fake, c.knobs);
      const out = (await c.call()) as { ok: boolean; providerFailure?: boolean };
      expect(out.ok, c.name).toBe(false);
      expect(out.providerFailure, c.name).toBe(true);
      await failuresReach(1);
      expect(await failures(), c.name).toBe(1);
    }
    // A 404 on our own call is not a provider failure either.
    await ap.reset();
    await resetFake(p.fake);
    expect((await client(FAKE_API_KEY).getProduct('prod_missing')).ok).toBe(false);
    await sleep(200);
    expect(await failures()).toBe(0);
    expect((await site()).switches.payments).toBe(true);
  });

  it('429 never counts toward the pause; 10 in 60 s raise one creem-rate-limited log alarm (S17-01)', async () => {
    const ap = autopause();
    await ap.reset();
    await resetFake(p.fake);
    await fakeKnobs(p.fake, { status429: true });
    const client = createCreemClient({ baseUrl: p.fake.url, apiKey: FAKE_API_KEY, fetch, onOutcome: ap.onOutcome });
    for (let i = 0; i < 12; i++) {
      const out = await client.getProduct(FAKE_PRODUCT_ID);
      expect(out).toMatchObject({ ok: false, status: 429, providerFailure: false });
    }
    await until(async () => (alarmsOf('payments/creem-rate-limited').length > 0 ? true : undefined), 3_000);
    await sleep(200);
    expect(alarmsOf('payments/creem-rate-limited')).toHaveLength(1);
    expect(alarmsOf('payments/creem-rate-limited')[0]).toMatchObject({ level: 'log' });
    expect(await failures()).toBe(0);
    expect((await site()).switches.payments).toBe(true);
    await resetFake(p.fake);
  });
});

describe('autopause (AC-35, AC-36)', () => {
  it('3 failures in 60 s → off with pause auto, one CAP-PAY journal row, one alarm, snapshot off; more failures add nothing', async () => {
    const before = await maxJournalId();
    await tripByStarts();
    const record = await site();
    expect(record.switches.payments).toBe(false);
    expect(record.paymentsPause).toBe('auto');
    const rows = await journalRows(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor).toMatchObject({ kind: 'system', label: 'CAP-PAY' });
    expect(rows[0]!.after).toMatchObject({ key: 'payments', value: false, mode: 'auto', reason: 'creem-failures' });
    expect(alarmsOf('payments/autopause')).toHaveLength(1);
    expect(alarmsOf('payments/autopause')[0]!.level).toBe('page');
    const snap = await readSnapshot(siteOf(p.h.deps).snapshot);
    expect(snap.ok && snap.state.switches.payments).toBe(false);

    // Starts are now refused as payments-off (no Creem call); a failing health check adds no row and no alarm.
    await fakeKnobs(p.fake, { down: true });
    await tick(Date.now());
    await tick(Date.now() + 20_000);
    await sleep(200);
    expect(await journalRows(before)).toHaveLength(1);
    expect(alarmsOf('payments/autopause')).toHaveLength(1);
  });

  it('5 min of healthy checks → resumed + autoresume; a failed check restarts the 5 min', async () => {
    await tripByStarts();
    const t0 = Date.now();
    await tick(t0 + 1 * MIN); // healthy from here
    await tick(t0 + 4 * MIN);
    await fakeKnobs(p.fake, { down: true });
    await tick(t0 + 5 * MIN); // breaks the run
    await fakeKnobs(p.fake, { down: false });
    await tick(t0 + 6.5 * MIN); // healthy again from here
    expect((await site()).paymentsPause).toBe('auto');
    await tick(t0 + 10 * MIN);
    expect((await site()).switches.payments).toBe(false);
    await tick(t0 + 11.5 * MIN);
    const record = await site();
    expect(record.switches.payments).toBe(true);
    expect(record.paymentsPause).toBeNull();
    expect(infos.filter((f) => f.event === 'payments/autoresume')).toHaveLength(1);
    expect(alarmsOf('payments/autoresume')).toEqual([{ level: 'page', source: 'payments', code: 'payments/autoresume' }]);
    expect(alarmsOf('payments/autopause-long')).toHaveLength(0);
    // One Telegram notice per autopause cycle: more healthy checks after the resume raise nothing more.
    await tick(t0 + 13 * MIN);
    await tick(t0 + 20 * MIN);
    expect(alarmsOf('payments/autoresume')).toHaveLength(1);
  });

  it('unhealthy for 30 min → autopause-long, repeated every 30 min', async () => {
    await tripByStarts();
    const t0 = Date.now();
    await fakeKnobs(p.fake, { down: true });
    await tick(t0 + 10 * MIN);
    expect(alarmsOf('payments/autopause-long')).toHaveLength(0);
    await tick(t0 + 31 * MIN);
    expect(alarmsOf('payments/autopause-long')).toHaveLength(1);
    expect(alarmsOf('payments/autopause-long')[0]!.level).toBe('page');
    await tick(t0 + 45 * MIN);
    expect(alarmsOf('payments/autopause-long')).toHaveLength(1);
    await tick(t0 + 62 * MIN);
    expect(alarmsOf('payments/autopause-long')).toHaveLength(2);
    expect((await site()).paymentsPause).toBe('auto');
  });
});

describe('manual pause (AC-37, EC-12)', () => {
  it('manual pause + 10 min healthy → still off; failures leave it manual', async () => {
    await setSwitch(p.h, 'payments', false);
    const t0 = Date.now();
    for (const m of [1, 6, 11]) await tick(t0 + m * MIN);
    let record = await site();
    expect(record.switches.payments).toBe(false);
    expect(record.paymentsPause).toBe('manual');
    // Failures while manually paused: counted, but the pause stays manual and no alarm is raised.
    const ap = autopause();
    for (let i = 0; i < 3; i++) await ap.record({ op: 'getProduct', ok: false, providerFailure: true, kind: 'http', status: 503 }, Date.now());
    await tick(Date.now() + MIN);
    record = await site();
    expect(record.paymentsPause).toBe('manual');
    expect(alarmsOf('payments/autopause')).toHaveLength(0);
  });

  it('manual pause put over an auto pause wins: healthy checks never lift it', async () => {
    await tripByStarts();
    await setSwitch(p.h, 'payments', false);
    expect((await site()).paymentsPause).toBe('manual');
    const t0 = Date.now();
    for (const m of [1, 4, 7, 10, 12]) await tick(t0 + m * MIN);
    const record = await site();
    expect(record.switches.payments).toBe(false);
    expect(record.paymentsPause).toBe('manual');
    expect(infos.filter((f) => f.event === 'payments/autoresume')).toHaveLength(0);
  });
});
