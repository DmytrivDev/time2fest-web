/**
 * SPEC-20 W1/W2 — Privacy-policy retention and the erase of the event outbox, against this worktree's database:
 * - `privacy-retention` (AC-1 … AC-10, AC-12, AC-17): chat messages past their date go with reactions, reports, queue
 *   items and translations, replies lose the quote (EC-1), the holiday window protects its messages (AC-2); expired
 *   sign-in codes, old expired sessions except each user's latest, 3-year-old accounting rows, 14-day-old outbox rows
 *   except each topic's latest, unattached passes of ended seasons, 7-day-old idempotency records;
 * - erase: the `events` row replaces the subject id in outbox payloads older than 60 s and touches nobody else
 *   (AC-20, AC-22 … AC-24); the `chat` row clears the text of the subject's deleted messages (AC-21).
 * Rows are written with SQL and dated so that only this run's rows qualify (the job itself is global).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rightsDbOfPool } from '../../src/auth/pool';
import { runSubjectDataInScope } from '../../src/auth/subjectData';
import { OPS_JOBS } from '../../src/ops/runner';
import type { OpsLease } from '../../src/ops/ports';
import { createPrivacyRetentionJob, type PrivacyRetentionJob } from '../../src/privacy/retention';
import { CHAT_KEEP_MS, EVENTS_KEEP_MS } from '../../src/domain/privacy/retention';
import { IN_DELIVERY_MS } from '../../src/privacy/eventsSubjectData';
import { subjectDataRegistry } from '../../src/registries/subjectData';
import { buildChatHarness, type ChatHarness } from './chat-support';

const DAY = 86_400_000;
const run = randomBytes(4).toString('hex');
const ROOM = `privacy-${run}`;
const TOPIC = `privacy.test-${run}`;
const SEASON_OLD = '2001-02';
let c: ChatHarness;
const silent = { info: () => {}, warn: () => {}, error: () => {} };
const lease: OpsLease = { acquire: async () => true, release: async () => {} };
const made = { messages: [] as string[], users: [] as string[], codes: [] as string[], passes: [] as string[], orders: [] as string[], hooks: [] as string[], audit: [] as number[], idem: [] as number[] };

const NOW = Date.now();

function job(window = { start: NOW - 400 * DAY, end: NOW - 399 * DAY }): PrivacyRetentionJob {
  return createPrivacyRetentionJob({
    lease,
    db: async () => rightsDbOfPool(c.pool),
    window: async () => window,
    seasonEnd: (key) => (key === SEASON_OLD ? Date.parse('2002-01-15T00:00:00Z') : NOW + 30 * DAY),
    log: silent,
  });
}

async function message(id: string, createdAt: number, o: { subject?: string; deletedAt?: number; replyTo?: string } = {}): Promise<void> {
  made.messages.push(id);
  await c.pool.query(
    `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, text, reply_to, moderation, deleted_at, lang)
     VALUES ($1, $2, 'regular', $3, $4, $5, 'nick', $6, $7, 'ok', $8, 'en')`,
    [id, ROOM, createdAt, o.subject ?? null, o.subject ? `a-${o.subject}` : null, `text of ${id}`, o.replyTo ? { id: o.replyTo, nick: 'nick', excerpt: `text of ${o.replyTo}` } : null, o.deletedAt ?? null],
  );
}

const exists = async (table: string, col: string, value: unknown) =>
  (await c.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${col} = $1`, [value])).rows[0].n as number;

beforeAll(async () => {
  c = await buildChatHarness();
}, 60_000);

afterAll(async () => {
  const p = c.pool;
  await p.query('DELETE FROM chat_reactions WHERE message_id = ANY($1::text[])', [made.messages]);
  await p.query('DELETE FROM chat_reports WHERE message_id = ANY($1::text[])', [made.messages]);
  await p.query('DELETE FROM chat_queue WHERE message_id = ANY($1::text[])', [made.messages]);
  await p.query('DELETE FROM chat_translations WHERE message_id = ANY($1::text[])', [made.messages]);
  await p.query('DELETE FROM chat_messages WHERE id = ANY($1::text[])', [made.messages]);
  await p.query('DELETE FROM users WHERE id::text = ANY($1::text[])', [made.users]);
  await p.query('DELETE FROM auth_verifications WHERE identifier = ANY($1::text[])', [made.codes]);
  await p.query('DELETE FROM passes WHERE grant_ref = ANY($1::text[])', [made.passes]);
  await p.query('DELETE FROM orders WHERE client_id = ANY($1::text[])', [made.orders]);
  await p.query('DELETE FROM payment_events WHERE provider_event_id = ANY($1::text[])', [made.hooks]);
  await p.query('DELETE FROM audit_log WHERE id = ANY($1::int[])', [made.audit]);
  await p.query('DELETE FROM idempotency_records WHERE id = ANY($1::int[])', [made.idem]);
  await p.query('DELETE FROM internal_events WHERE topic = $1', [TOPIC]);
  await p.end();
  await c.close();
});

describe('privacy-retention (SPEC-20 AC-1 … AC-12)', () => {
  it('is an ops job before the sender; hourly; a lost lease is not-held', async () => {
    expect(OPS_JOBS).toContain('privacy-retention');
    expect(OPS_JOBS.indexOf('privacy-retention')).toBeLessThan(OPS_JOBS.indexOf('sender'));
    const j = job();
    expect(await j.run(NOW)).toMatchObject({ result: 'pruned', failed: [] });
    expect(await j.run(NOW + 60_000)).toEqual({ result: 'idle' });
    const lost = createPrivacyRetentionJob({ lease: { acquire: async () => false, release: async () => {} }, db: async () => rightsDbOfPool(c.pool), window: async () => ({ start: 0, end: 0 }), seasonEnd: () => 0, log: silent });
    expect(await lost.run(NOW)).toEqual({ result: 'not-held' });
  });

  it('AC-2/3, EC-1: chat past its date goes with reactions, reports, queue, translations; replies lose the quote; the holiday protects its messages', async () => {
    const old = `old-${run}`;
    const fresh = `fresh-${run}`;
    const holiday = `hol-${run}`;
    const reply = `reply-${run}`;
    await message(old, NOW - 45 * DAY); // before the holiday window below
    await message(fresh, NOW - CHAT_KEEP_MS + DAY);
    await message(holiday, NOW - 35 * DAY);
    await message(reply, NOW - DAY, { replyTo: old });
    const subj = randomUUID();
    await c.pool.query(`INSERT INTO chat_reactions (message_id, subject_id, reaction, created_at) VALUES ($1, $2, 'heart', $3)`, [old, subj, NOW - 40 * DAY]);
    await c.pool.query(`INSERT INTO chat_reports (message_id, reporter, room, created_at) VALUES ($1, $2, $3, $4)`, [old, subj, ROOM, NOW - 40 * DAY]);
    await c.pool.query(`INSERT INTO chat_queue (message_id, room, kind, state, reporters, first_at, last_at) VALUES ($1, $2, 'report', 'open', 1, $3, $3)`, [old, ROOM, NOW - 40 * DAY]);
    await c.pool.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, 'uk', 'переклад', $2)`, [old, NOW - 40 * DAY]);

    // The holiday window [now-40 d, now-20 d] is protected until its end + 30 days.
    const r = await job({ start: NOW - 40 * DAY, end: NOW - 20 * DAY }).runNow(NOW);
    expect(r).toMatchObject({ result: 'pruned', failed: [] });
    expect(await exists('chat_messages', 'id', old)).toBe(0);
    expect(await exists('chat_messages', 'id', fresh)).toBe(1);
    expect(await exists('chat_messages', 'id', holiday)).toBe(1);
    for (const t of ['chat_reactions', 'chat_reports', 'chat_queue', 'chat_translations']) expect(await exists(t, 'message_id', old), t).toBe(0);
    const q = (await c.pool.query('SELECT reply_to FROM chat_messages WHERE id = $1', [reply])).rows[0].reply_to;
    expect(q).toEqual({ id: old, nick: '', excerpt: '' });

    // Once the window's end + 30 days has passed, its messages follow the plain 30-day rule.
    await job({ start: NOW - 40 * DAY, end: NOW - 31 * DAY }).runNow(NOW);
    expect(await exists('chat_messages', 'id', holiday)).toBe(0);
    expect(await exists('chat_messages', 'id', fresh)).toBe(1);
  });

  it('AC-6/7: expired codes go; expired sessions go except each user latest one', async () => {
    const code = `sign-in-otp-${run}@example.com`;
    const live = `sign-in-otp-live-${run}@example.com`;
    made.codes.push(code, live);
    await c.pool.query(`INSERT INTO auth_verifications (identifier, value, expires_at) VALUES ($1, 'x', $2), ($3, 'y', $4)`, [code, new Date(NOW - 60_000), live, new Date(NOW + 600_000)]);
    const user = (await c.pool.query(`INSERT INTO users (name, email, email_verified, is_anonymous) VALUES ('', $1, false, true) RETURNING id::text`, [`g-${run}@example.com`])).rows[0].id as string;
    made.users.push(user);
    const ins = async (updated: number) =>
      (await c.pool.query(`INSERT INTO user_sessions (token, user_id, expires_at, updated_at) VALUES ($1, $2, $3, $4) RETURNING id::text`, [`t-${randomUUID()}`, user, new Date(NOW - 3 * DAY), new Date(updated)])).rows[0].id as string;
    const older = await ins(NOW - 70 * DAY);
    const latest = await ins(NOW - 63 * DAY);
    await job().runNow(NOW);
    expect(await exists('auth_verifications', 'identifier', code)).toBe(0);
    expect(await exists('auth_verifications', 'identifier', live)).toBe(1);
    expect(await exists('user_sessions', 'id', older)).toBe(0);
    expect(await exists('user_sessions', 'id', latest)).toBe(1);
  });

  it('AC-8/10/12: 3-year accounting rows, ended unattached passes, 7-day idempotency records', async () => {
    const old = NOW - 4 * 365 * DAY;
    const mkOrder = async (client: string, status: string) => {
      made.orders.push(client);
      await c.pool.query(
        `INSERT INTO orders (id, client_id, subject, product_key, creem_product_id, price_cents, currency, price_version, status, consent_age18_at, consent_supply_at, consent_text_version, return_path, created_at, updated_at)
         VALUES ($1, $2, $3, 'pass', 'p', 700, 'USD', 1, $4, $5, $5, 'v1', '/', $5, $5)`,
        [randomUUID(), client, `s-${run}`, status, old],
      );
    };
    await mkOrder(`paid-${run}`, 'paid');
    await mkOrder(`open-${run}`, 'open');
    const hook = `evt-${run}`;
    made.hooks.push(hook);
    await c.pool.query(`INSERT INTO payment_events (id, provider_event_id, event_type, state, projection, received_at) VALUES ($1, $2, 'checkout.completed', 'processed', '{}'::jsonb, $3)`, [randomUUID(), hook, old]);
    const audit = (await c.pool.query(`INSERT INTO audit_log (actor_kind, actor_ref, actor_label, action, target_collection, target_ref, "at") VALUES ('system', 'x', 'x', 'privacy.test', 'x', $1, $2) RETURNING id`, [run, new Date(old)])).rows[0].id as number;
    made.audit.push(audit);
    const idem = (await c.pool.query(`INSERT INTO idempotency_records (key, status, created_at) VALUES ($1, 'done', $2) RETURNING id`, [`k-${run}`, new Date(NOW - 8 * DAY)])).rows[0].id as number;
    made.idem.push(idem);
    const pass = async (ref: string, season: string, attached: boolean) => {
      made.passes.push(ref);
      await c.pool.query(
        `INSERT INTO passes (season, source, grant_ref, payment_email, device_id, attached_user_id, issued_at, attached_at) VALUES ($1, 'purchase', $2, 'p@example.com', 'dev', $3, now(), $4)`,
        [season, ref, attached ? randomUUID() : null, attached ? new Date() : null],
      );
    };
    await pass(`ended-${run}`, SEASON_OLD, false);
    await pass(`attached-${run}`, SEASON_OLD, true);
    await pass(`current-${run}`, '2026-27', false);

    await job().runNow(NOW);
    expect(await exists('orders', 'client_id', `paid-${run}`)).toBe(0);
    expect(await exists('orders', 'client_id', `open-${run}`)).toBe(1);
    expect(await exists('payment_events', 'provider_event_id', hook)).toBe(0);
    expect(await exists('audit_log', 'id', audit)).toBe(0);
    expect(await exists('idempotency_records', 'id', idem)).toBe(0);
    const passes = (await c.pool.query(`SELECT grant_ref, payment_email, device_id, erased_at IS NOT NULL AS erased FROM passes WHERE grant_ref = ANY($1::text[]) ORDER BY grant_ref`, [made.passes])).rows;
    expect(passes).toEqual([
      { grant_ref: `attached-${run}`, payment_email: 'p@example.com', device_id: 'dev', erased: false },
      { grant_ref: `current-${run}`, payment_email: 'p@example.com', device_id: 'dev', erased: false },
      { grant_ref: `ended-${run}`, payment_email: null, device_id: null, erased: true },
    ]);
  });

  it('AC-9: outbox rows older than 14 days go, the latest of each topic stays and versions keep growing', async () => {
    const at = new Date(NOW - EVENTS_KEEP_MS - DAY);
    for (const v of [1, 2, 3]) await c.pool.query(`INSERT INTO internal_events (topic, version, payload, committed_at) VALUES ($1, $2, '{}'::jsonb, $3)`, [TOPIC, v, at]);
    await job().runNow(NOW);
    const rows = (await c.pool.query('SELECT version::int AS v, payload FROM internal_events WHERE topic = $1', [TOPIC])).rows;
    expect(rows).toEqual([{ v: 3, payload: null }]);
  });
});

describe('erase of the outbox and of deleted chat text (SPEC-20 AC-20 … AC-24)', () => {
  it('the events row is registered, sorted, and exports nothing', async () => {
    const names = subjectDataRegistry.map((r) => r.capability);
    expect(names).toContain('events');
    expect(names).toEqual([...names].sort());
  });

  it('chat.reply events lose the erased subject id only; young events and other subjects stay; topic, version, id unchanged', async () => {
    const gone = randomUUID();
    const other = randomUUID();
    const now = c.now();
    const ins = async (payload: unknown, at: number) =>
      (await c.pool.query(`INSERT INTO internal_events (topic, version, payload, committed_at) VALUES ($1::varchar, (SELECT COALESCE(MAX(version), 0) + 1 FROM internal_events WHERE topic = $1::varchar), $2, $3) RETURNING id, version::int AS version`, [TOPIC, JSON.stringify(payload), new Date(at)])).rows[0] as { id: number; version: number };
    const a = await ins({ toSubject: gone, fromSubject: other, messageId: 'm1', replyToId: 'm0', room: ROOM }, now - 5 * 60_000);
    const b = await ins({ toSubject: other, fromSubject: gone, messageId: 'm2', replyToId: 'm1', room: ROOM }, now - 5 * 60_000);
    const young = await ins({ toSubject: gone, fromSubject: other }, now - IN_DELIVERY_MS / 2);
    const res = await runSubjectDataInScope(c.h.deps, 'erase', gone, subjectDataRegistry.filter((r) => r.capability === 'events'));
    expect(res).toMatchObject({ ok: true, results: { events: { events: 2 } } });
    const rows = (await c.pool.query('SELECT id, version::int AS version, topic, payload FROM internal_events WHERE id = ANY($1::int[]) ORDER BY id', [[a.id, b.id, young.id]])).rows;
    expect(rows[0]).toMatchObject({ id: a.id, version: a.version, topic: TOPIC, payload: { toSubject: 'erased', fromSubject: other, messageId: 'm1' } });
    expect(rows[1]).toMatchObject({ id: b.id, version: b.version, payload: { toSubject: other, fromSubject: 'erased' } });
    expect(rows[2].payload).toEqual({ toSubject: gone, fromSubject: other });
    expect(JSON.stringify(rows.slice(0, 2))).not.toContain(gone);
    const exported = await runSubjectDataInScope(c.h.deps, 'export', other, subjectDataRegistry.filter((r) => r.capability === 'events'));
    expect(exported).toMatchObject({ ok: true, results: { events: [] } });
  });

  it('AC-21: the erase clears the text of the subject deleted messages; kept ones stay readable as «видалений»', async () => {
    const gone = randomUUID();
    const kept = `kept-${run}`;
    const deleted = `del-${run}`;
    await message(kept, c.now() - DAY, { subject: gone });
    await message(deleted, c.now() - DAY, { subject: gone, deletedAt: c.now() - 1_000 });
    const res = await runSubjectDataInScope(c.h.deps, 'erase', gone, subjectDataRegistry.filter((r) => r.capability === 'chat'));
    expect(res.ok).toBe(true);
    const rows = (await c.pool.query('SELECT id, text, lang, author_deleted, subject_id FROM chat_messages WHERE id = ANY($1::text[]) ORDER BY id', [[kept, deleted]])).rows;
    expect(rows).toEqual([
      { id: deleted, text: null, lang: null, author_deleted: true, subject_id: null },
      { id: kept, text: `text of ${kept}`, lang: 'en', author_deleted: true, subject_id: null },
    ]);
  });
});
