/**
 * SPEC-22a AC-20, AC-21 — the NFR-14 matrix, one `describe` per dependency row (Postgres, fast store, realtime, AI,
 * mail, Creem, YouTube, origin). Runs only under the exclusive integration lock (`pnpm --dir server test:int:exclusive`):
 * the fast-store row stops and starts the shared `redis` container of the `t2f` compose project (never recreates it),
 * so no other worktree may be testing meanwhile; Redis is started again in `afterAll` even when a case failed.
 * Rows already proven elsewhere name the proving file and check that its test is still there (a renamed or removed
 * proof breaks this file); only what is missing is asserted here. Non-container rows live in
 * `test/integration/nfr14-deps.int.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completedEvent, newJar, orderRows, paymentsHarness, postWebhook, selectPass, signedInJar, startBody, startOrder, until, type PaymentsHarness } from '../integration/payments-support';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { rightsOf } from '../../src/endpoints/deps';
import { testEmail } from '../support/testEmail';
import { writeProbe } from '../support/authClient';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPOSE_FILE = path.resolve(HERE, '../../../docker-compose.yml');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function compose(...args: string[]): string {
  return execFileSync('docker', ['compose', '-p', 't2f', '-f', COMPOSE_FILE, ...args], { stdio: 'pipe', timeout: 120_000, encoding: 'utf8' });
}

/** Starts the same container again (never recreates it) and waits until it is healthy. */
async function startAndWait(service: string): Promise<void> {
  compose('start', service);
  const id = compose('ps', '-q', service).trim();
  for (let i = 0; i < 120; i += 1) {
    const health = execFileSync('docker', ['inspect', '-f', '{{.State.Health.Status}}', id], { encoding: 'utf8' }).trim();
    if (health === 'healthy') return;
    await sleep(500);
  }
  throw new Error(`${service} did not become healthy`);
}

/** The proof lives in `file` (relative to `server/test`) under a test whose title holds `needle`. */
function proven(file: string, needle: string): void {
  const text = fs.readFileSync(path.resolve(HERE, '..', file), 'utf8');
  expect(text, `${file} no longer holds «${needle}»`).toContain(needle);
}

interface Answer {
  status: number;
  json: { ok: boolean; error?: { code: string; reason?: string }; value?: unknown };
}
async function answer(res: Response): Promise<Answer> {
  return { status: res.status, json: (await res.json()) as Answer['json'] };
}

describe('NFR-14 · Postgres', () => {
  it('proven in exclusive/deps-down (AC-72): needs-db route 503 unavailable, /api/time 200, a page alarm still reaches Telegram (SPEC-13b AC-9)', () => {
    proven('exclusive/deps-down.exclusive.test.ts', 'AC-72: Postgres stopped');
    proven('exclusive/deps-down.exclusive.test.ts', 'SPEC-13b AC-9: Postgres stopped');
  });
});

describe('NFR-14 · fast store (Redis stopped) — AC-21', { timeout: 300_000 }, () => {
  let p: PaymentsHarness;
  let version = 0;
  let accountJar = newJar();
  let guestJar = newJar();
  let order: Awaited<ReturnType<typeof startOrder>>;
  let stopped = false;
  const messageId = `nfr14-msg-${Date.now().toString(36)}`;

  beforeAll(async () => {
    p = await paymentsHarness();
    version = await selectPass(p.h);
    accountJar = await signedInJar(p, testEmail('nfr14'));
    guestJar = newJar();
    expect((await writeProbe(p.h, { jar: guestJar })).status).toBe(200);
    // Translate is a pass feature: give the guest's device a pass so the answer is the fast-store one, not 403.
    await rightsOf(p.h.deps).passes.grantPass({
      holder: { device: guestJar.get(DEVICE_COOKIE) ?? '', paymentEmail: `n14-${Date.now().toString(36)}@example.test` },
      source: 'purchase',
      grantRef: `nfr14-${Date.now().toString(36)}`,
    });
    order = await startOrder(p, version, testEmail('nfr14-pay'));
    // A published message of another author to translate (inserted before the stop, as chat-translate does).
    const createdAt = Date.now() - 60_000;
    await p.pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, system, moderation, deleted_at, published_at, held_at)
       VALUES ($1, 'world', 'regular', $2, 'nfr14-author', NULL, 'Nfr14', 'UA', '{}', 'uk', 'Вітаю з Новим роком', NULL, 'ok', NULL, $3, NULL)`,
      [messageId, createdAt, createdAt + 5],
    );
    compose('stop', 'redis');
    stopped = true;
    await sleep(800);
  }, 300_000);

  afterAll(async () => {
    try {
      if (stopped) await startAndWait('redis');
    } finally {
      await p?.pool.query('DELETE FROM chat_messages WHERE id = $1', [messageId]).catch(() => undefined);
      await p?.pool.query('DELETE FROM orders WHERE id = $1', [order?.orderId]).catch(() => undefined);
      await p?.close().catch(() => undefined);
    }
  }, 300_000);

  it('pulse: never lost and never a crash — written through Postgres (200) or `unavailable` + retry (the implementation keeps the proof in Postgres, SPEC-14 AC-3/AC-6)', async () => {
    const r = await answer(await p.h.call('/api/presence', { body: { eventIds: ['evt_nfr14'], source: 'tv' }, jar: guestJar }));
    if (r.status === 503) expect(r.json.error?.code).toBe('unavailable');
    else expect(r.status).toBe(200);
  });

  it('email code request → 503 unavailable', async () => {
    const r = await p.h.call('/api/auth/email-otp/send-verification-otp', { body: { email: testEmail('nfr14-code'), intent: 'signin' }, jar: newJar() });
    expect(r.status).toBe(503);
  });

  it('pass checkout start → 503 unavailable', async () => {
    const r = await answer(await p.h.call('/api/checkout', { body: startBody(version), jar: accountJar }));
    expect(r.status).toBe(503);
    expect(r.json.error?.code).toBe('unavailable');
  });

  it('translate keeps working: `chat-translate` is a `memory` rate row (SPEC-22a [А8]), so the translation is served (200)', async () => {
    const r = await answer(await p.h.call('/api/chat/translate', { body: { messageId, to: 'en' }, jar: guestJar }));
    expect(r.status).toBe(200);
  });

  it('chat send is still limited by the in-memory limiter: the 41st send of one subject in a minute → 429 rate_limited', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 41; i += 1) {
      const res = await p.h.call('/api/chat/send', { body: { clientId: `nfr14-${i}`, room: 'nfr14-room', text: 'hello' }, jar: guestJar });
      statuses.push(res.status);
      if (i === 40) expect(((await res.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
    }
    expect(statuses.slice(0, 40)).not.toContain(429);
    expect(statuses[40]).toBe(429);
  });

  it('Creem webhook is accepted (200) and the order becomes paid: webhooks do not depend on Redis', async () => {
    const res = await postWebhook(p.h, completedEvent({ orderId: order.orderId, checkoutId: order.checkoutId, eventId: `evt_nfr14_${Date.now().toString(36)}` }));
    expect(res.status).toBe(200);
    const paid = await until(async () => ((await orderRows(p.pool, { id: order.orderId }))[0]?.status === 'paid' ? true : undefined), 5_000);
    expect(paid).toBe(true);
  });

  it('Redis restarted → the same pulse path answers again (not 503)', async () => {
    await startAndWait('redis');
    stopped = false;
    await sleep(500);
    const r = await p.h.call('/api/presence', { body: { eventIds: ['evt_nfr14'], source: 'tv' }, jar: guestJar });
    expect(r.status).not.toBe(503);
  });
});

describe('NFR-14 · realtime', () => {
  it('proven in exclusive/realtime-recovery (AC-42 (b), AC-43): publishes and token still work, the client resyncs; the «chat unavailable» window and the polling fallback are client-side (FR-RT-08)', () => {
    proven('exclusive/realtime-recovery.exclusive.test.ts', 'AC-43: the centrifugo container restarted');
  });
});

describe('NFR-14 · AI (both providers or the ceiling)', () => {
  it('proven in integration/chat-translate (AC-39: provider down → unavailable) and integration/nfr14-deps (chat on the fallback filter)', () => {
    proven('integration/chat-translate.int.test.ts', 'provider down → unavailable');
    proven('integration/nfr14-deps.int.test.ts', 'AI down');
  });
});

describe('NFR-14 · mail provider', () => {
  it('proven in integration/mail-failover: a failing provider → failover/«unavailable» for the code request, reminders skipped', () => {
    expect(fs.existsSync(path.resolve(HERE, '../integration/mail-failover.int.test.ts'))).toBe(true);
    expect(fs.existsSync(path.resolve(HERE, '../support/mailChaos.ts'))).toBe(true);
  });
});

describe('NFR-14 · Creem', () => {
  it('proven in integration/payments-autopause (3 failures → payments-off, 5 min healthy → autoresume) and integration/nfr14-deps (over HTTP)', () => {
    proven('integration/payments-autopause.int.test.ts', '3 failures in 60 s → off with pause auto');
    proven('integration/nfr14-deps.int.test.ts', 'Creem down');
  });
});

describe('NFR-14 · YouTube API', () => {
  it('proven in integration/live-quota (statuses kept, stale alarm) and integration/nfr14-deps (chains served)', () => {
    proven('integration/live-quota.int.test.ts', 'statuses kept');
    proven('integration/nfr14-deps.int.test.ts', 'YouTube unreachable');
  });
});

describe('NFR-14 · the origin server as a whole', () => {
  it('proven in exclusive/stack-restart (AC-3) and exclusive/r2-down (AC-73); edge snapshots and the red button are covered by integration/edge*.int.test.ts, the per-device stamp wait is client-side (FR-STAMP-12)', () => {
    proven('exclusive/stack-restart.exclusive.test.ts', 'stack restart (AC-3)');
    proven('exclusive/r2-down.exclusive.test.ts', 'AC-73');
    expect(fs.existsSync(path.resolve(HERE, '../integration/edge.int.test.ts'))).toBe(true);
  });
});
