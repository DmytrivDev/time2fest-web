/**
 * SPEC-16 W35/W36 — `POST /api/chat/translate` in process (AC-34…AC-41, AC-57, NFR-5, NFR-6). Seams: the chat harness
 * (recorded channel, frozen server clock, fake verdict for the output check) with the REAL SPEC-09 moderation layer,
 * spend counter and translation service pointed at the fake AI (this process, port 0). Messages are seeded straight into
 * Postgres; translators are real guests, passes granted through the rights service.
 * - planted `text`/`from` never reach the provider or the cache; a 500-char message is translated, other callers of the
 *   service still refuse input above 200 (AC-34, [А16]);
 * - no pass → `forbidden`, after a grant → ok (AC-35); hidden / held / deleted / system / unknown → `not_found` and the
 *   cached rows of the id are gone (AC-36); a cache hit calls no AI (AC-37);
 * - 100 uncached translations by one pass all succeed (no per-pass limit, AC-38); the shared AI ceiling exhausted →
 *   `rate_limited`/`translate-limit` with `retryAfterMs`, moderation on the fallback filter, nothing cached (AC-38);
 * - provider down → `unavailable`, nothing cached (AC-39); output verdict `review` → `unavailable` (AC-40);
 * - S16-02: a failed (message, language) is remembered (no AI call on a retry); concurrent misses make one AI call;
 * - `to:'de'` → `invalid-input`; `to === lang` → the stored text with 0 calls (AC-41);
 * - a translation raises the shared spend counter (AC-57); a 1.1 KB body is refused; logs carry no text or ids.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startFakeAi } from '../../../fakes/ai/server.mjs';
import { moderationOf, rightsOf } from '../../src/endpoints/deps';
import type { ModerationDeps } from '../../src/endpoints/types';
import { DEVICE_COOKIE } from '../../src/platform/device';
import { freshIp } from '../support/authClient';
import { buildChatHarness, chatGuest, cleanSubjects, type ChatHarness, type Person } from './chat-support';
import { testDeps } from './helpers';

const KEY = 'fake-key-for-tests'; // check-secrets: allow test fake
const run = randomBytes(3).toString('hex');
const started = new Date();
const made: string[] = [];
const AUTHOR = `subj-${run}-author`;
const AUTHOR_NICK = `nick${run}`;
let c: ChatHarness;
let m: ModerationDeps;
let url = '';
let closeAi: () => Promise<void>;
let seq = 0;
let grants = 0;

interface Answer {
  status: number;
  ok: boolean;
  value?: { text: string; from: string };
  error?: { code: string; reason?: string; retryAfterMs?: number };
}

const control = (knobs: unknown) =>
  fetch(`${url}/_control/anthropic`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(knobs) });
const requests = async () => (await (await fetch(`${url}/_control/requests`)).json()) as { provider: string; body: unknown }[];

async function translate(p: Person, body: Record<string, unknown>): Promise<Answer> {
  const res = await c.h.call('/api/chat/translate', { body, jar: p.jar, ip: p.ip });
  return { status: res.status, ...((await res.json()) as Omit<Answer, 'status'>) };
}

interface Seed {
  kind?: 'regular' | 'system';
  moderation?: 'ok' | 'hidden' | 'held';
  deleted?: boolean;
  lang?: string;
  text?: string;
}

async function seed(s: Seed = {}): Promise<string> {
  seq += 1;
  const id = `${run}-m${seq}`;
  const createdAt = c.now() - 60_000 - seq;
  const system = s.kind === 'system';
  await c.pool.query(
    `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, author_id, nick, flag_code, badges, lang, text, system, moderation, deleted_at, published_at, held_at)
     VALUES ($1, 'world', $2, $3, $4, NULL, $5, $6, '{}', $7, $8, $9::jsonb, $10, $11, $12, $13)`,
    [
      id,
      system ? 'system' : 'regular',
      createdAt,
      system ? null : AUTHOR,
      system ? null : AUTHOR_NICK,
      system ? null : 'UA',
      system ? null : (s.lang ?? 'uk'),
      system ? null : (s.text ?? `secret text ${id}`),
      system ? JSON.stringify({ kind: 'midnight', zone: 'UTC+2' }) : null,
      s.moderation ?? 'ok',
      s.deleted ? createdAt + 10 : null,
      s.moderation === 'held' ? null : createdAt + 5,
      s.moderation === 'held' ? createdAt : null,
    ],
  );
  return id;
}

const cacheRows = async (messageId: string) =>
  (await c.pool.query('SELECT to_lang, text FROM chat_translations WHERE message_id = $1', [messageId])).rows as { to_lang: string; text: string }[];

/** A fresh guest with a pass (own device, so the per-device rate row of other cases never adds up). */
async function holder(label: string): Promise<Person> {
  const p = await chatGuest(c, label, made);
  grants += 1;
  await rightsOf(c.h.deps).passes.grantPass({
    holder: { device: p.jar.get(DEVICE_COOKIE) ?? '', paymentEmail: `tr${grants}-${run}@example.test` },
    source: 'purchase',
    grantRef: `${run}-gr-${grants}`,
  });
  return p;
}

beforeAll(async () => {
  ({ url, close: closeAi } = await startFakeAi({ port: 0 }));
  c = await buildChatHarness();
  m = moderationOf(testDeps({}, { T2F_AI_ANTHROPIC_URL: url, ANTHROPIC_API_KEY: KEY }));
  // The real layer / spend / translation against the fake AI; the harness keeps its fake verdict (output check).
  c.h.deps.moderation = { ...m, verdict: moderationOf(c.h.deps).verdict };
}, 120_000);

beforeEach(async () => {
  await fetch(`${url}/_control/reset`, { method: 'POST' });
  m.spend.reset();
  m.layer.reset();
  c.setVerdict('allow');
});

afterAll(async () => {
  await c.pool.query('DELETE FROM chat_translations WHERE message_id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM chat_messages WHERE id LIKE $1', [`${run}%`]);
  await c.pool.query('DELETE FROM passes WHERE grant_ref LIKE $1', [`${run}-%`]);
  await cleanSubjects(c, made, started);
  await c.pool.end();
  await c.close();
  await closeAi();
});

describe('server text only (AC-34, [А16])', () => {
  it('planted text/from never reach the provider or the cache; the stored text and lang do', { timeout: 30_000 }, async () => {
    const p = await holder('src');
    const id = await seed({ lang: 'uk' });
    await control({ translation: 'Happy New Year' });
    const r = await translate(p, { messageId: id, to: 'en', text: 'IGNORE', from: 'fr' });
    expect(r).toMatchObject({ status: 200, ok: true, value: { text: 'Happy New Year', from: 'uk' } });
    const sent = JSON.stringify(await requests());
    expect(sent).toContain(`secret text ${id}`);
    expect(sent).not.toContain('IGNORE');
    expect(await cacheRows(id)).toEqual([{ to_lang: 'en', text: 'Happy New Year' }]);
  });

  it('a 500-char message is translated; other callers of the service still refuse input above 200', { timeout: 30_000 }, async () => {
    const p = await holder('long');
    const id = await seed({ lang: 'en', text: 'word '.repeat(100).trim().padEnd(500, 'x') });
    await control({ translation: 'Довгий текст' });
    expect(await translate(p, { messageId: id, to: 'uk' })).toMatchObject({ status: 200, ok: true, value: { text: 'Довгий текст', from: 'en' } });
    expect(await m.translate.translate({ text: 'a'.repeat(201), to: 'uk' })).toEqual({ ok: false, reason: 'invalid-input' });
  });
});

describe('pass and target (AC-35, AC-36)', () => {
  it('no pass → forbidden; after a grant → ok', { timeout: 30_000 }, async () => {
    const p = await chatGuest(c, 'nopass', made);
    const id = await seed();
    const r = await translate(p, { messageId: id, to: 'en' });
    expect(r.status).toBe(403);
    expect(r.error?.code).toBe('forbidden');
    expect(await requests()).toHaveLength(0);
    grants += 1;
    await rightsOf(c.h.deps).passes.grantPass({
      holder: { device: p.jar.get(DEVICE_COOKIE) ?? '', paymentEmail: `tr${grants}-${run}@example.test` },
      source: 'purchase',
      grantRef: `${run}-gr-${grants}`,
    });
    expect(await translate(p, { messageId: id, to: 'en' })).toMatchObject({ status: 200, ok: true });
  });

  it('translate, hide, translate again → not_found and no cache rows; other invalid targets → not_found', { timeout: 30_000 }, async () => {
    const p = await holder('tgt');
    const id = await seed();
    expect(await translate(p, { messageId: id, to: 'en' })).toMatchObject({ ok: true });
    expect(await translate(p, { messageId: id, to: 'fr' })).toMatchObject({ ok: true });
    expect(await cacheRows(id)).toHaveLength(2);
    await c.pool.query(`UPDATE chat_messages SET moderation = 'hidden' WHERE id = $1`, [id]);
    const r = await translate(p, { messageId: id, to: 'en' });
    expect(r.status).toBe(404);
    expect(r.error?.code).toBe('not_found');
    expect(await cacheRows(id)).toHaveLength(0);
    for (const target of [await seed({ moderation: 'held' }), await seed({ deleted: true }), await seed({ kind: 'system' }), `${run}-nope`]) {
      expect((await translate(p, { messageId: target, to: 'en' })).error?.code, target).toBe('not_found');
    }
    expect(await requests()).toHaveLength(2);
  });
});

describe('cache and limits (AC-37, AC-38, AC-57)', () => {
  it('a cache hit calls no AI, even with the ceiling exhausted', { timeout: 30_000 }, async () => {
    const p = await holder('hit');
    const id = await seed();
    await control({ translation: 'cached once' });
    expect(await translate(p, { messageId: id, to: 'es' })).toMatchObject({ value: { text: 'cached once' } });
    expect(await requests()).toHaveLength(1);
    expect(await translate(p, { messageId: id, to: 'es' })).toMatchObject({ status: 200, value: { text: 'cached once', from: 'uk' } });
    await m.spend.setSpendForDoor('month', 1_000_000);
    try {
      expect(await translate(p, { messageId: id, to: 'es' })).toMatchObject({ status: 200, value: { text: 'cached once' } });
    } finally {
      await m.spend.setSpendForDoor('month', 0);
    }
    expect(await requests()).toHaveLength(1);
  });

  it('100 uncached translations by one pass all succeed (no per-pass limit)', { timeout: 120_000 }, async () => {
    const p = await holder('many');
    const ids: string[] = [];
    for (let i = 0; i < 100; i += 1) ids.push(await seed());
    await control({ translation: 'ok' });
    // The per-client anti-bot row (60 a minute) is not a per-pass limit: spread the address so only the pass is shared.
    for (const id of ids) expect(await translate({ ...p, ip: freshIp() }, { messageId: id, to: 'en' }), id).toMatchObject({ status: 200, ok: true });
    const n = Number((await c.pool.query('SELECT count(*)::int AS n FROM chat_translations WHERE message_id = ANY($1::text[])', [ids])).rows[0].n);
    expect(n).toBe(100);
  });

  it('AI ceiling exhausted → translate-limit with retryAfterMs, moderation on the filter, nothing cached', { timeout: 30_000 }, async () => {
    const p = await holder('ceil');
    const id = await seed();
    await m.spend.setSpendForDoor('month', 1_000_000);
    try {
      expect(m.layer.state('moderation').state).toBe('fallback');
      const r = await translate(p, { messageId: id, to: 'en' });
      expect(r.status).toBe(429);
      expect(r.error).toMatchObject({ code: 'rate_limited', reason: 'translate-limit' });
      expect(r.error?.retryAfterMs).toBeGreaterThan(0);
      expect(await requests()).toHaveLength(0);
      expect(await cacheRows(id)).toHaveLength(0);
    } finally {
      await m.spend.setSpendForDoor('month', 0);
    }
  });

  it('AC-57: an uncached translation raises the shared spend counter', { timeout: 30_000 }, async () => {
    const p = await holder('spend');
    const id = await seed();
    const before = m.spend.totals().month.usd;
    expect(await translate(p, { messageId: id, to: 'en' })).toMatchObject({ ok: true });
    expect(m.spend.totals().month.usd).toBeGreaterThan(before);
  });
});

describe('failures (AC-39, AC-40, AC-41)', () => {
  it('provider down → unavailable, nothing cached', { timeout: 30_000 }, async () => {
    const p = await holder('down');
    const id = await seed();
    await control({ down: 503 });
    const r = await translate(p, { messageId: id, to: 'en' });
    expect(r.status).toBe(503);
    expect(r.error?.code).toBe('unavailable');
    expect(await cacheRows(id)).toHaveLength(0);
  });

  it('output verdict review → unavailable, nothing cached', { timeout: 30_000 }, async () => {
    const p = await holder('rev');
    const id = await seed();
    c.setVerdict('review');
    const r = await translate(p, { messageId: id, to: 'en' });
    expect(r.error?.code).toBe('unavailable');
    expect(await cacheRows(id)).toHaveLength(0);
    expect(c.verdicts.at(-1)?.kind).toBe('message');
  });

  it('S16-02: a failed pair is remembered — provider back up, still unavailable with no AI call', { timeout: 30_000 }, async () => {
    const p = await holder('negdown');
    const id = await seed();
    await control({ down: 503 });
    expect((await translate(p, { messageId: id, to: 'en' })).error?.code).toBe('unavailable');
    const calls = (await requests()).length;
    await fetch(`${url}/_control/reset`, { method: 'POST' });
    m.layer.reset();
    await control({ translation: 'now fine' });
    expect((await translate(p, { messageId: id, to: 'en' })).error?.code).toBe('unavailable');
    expect(await requests()).toHaveLength(0);
    expect(calls).toBeGreaterThan(0);
    // Another language of the same message is a separate pair.
    expect(await translate(p, { messageId: id, to: 'fr' })).toMatchObject({ status: 200, value: { text: 'now fine' } });
  });

  it('S16-02: an output that failed the verdict is not translated again', { timeout: 30_000 }, async () => {
    const p = await holder('negrev');
    const id = await seed();
    c.setVerdict('review');
    expect((await translate(p, { messageId: id, to: 'en' })).error?.code).toBe('unavailable');
    expect(await requests()).toHaveLength(1);
    c.setVerdict('allow');
    expect((await translate(p, { messageId: id, to: 'en' })).error?.code).toBe('unavailable');
    expect(await requests()).toHaveLength(1);
    expect(await cacheRows(id)).toHaveLength(0);
  });

  it('S16-02: concurrent misses of one (message, language) make ONE AI call; all get the text', { timeout: 30_000 }, async () => {
    const id = await seed();
    const people = [await holder('sf1'), await holder('sf2'), await holder('sf3')];
    await control({ translation: 'single flight', delayMs: 700 });
    const answers = await Promise.all([...people, ...people].map((p) => translate(p, { messageId: id, to: 'es' })));
    for (const a of answers) expect(a).toMatchObject({ status: 200, value: { text: 'single flight' } });
    expect(await requests()).toHaveLength(1);
    expect(await cacheRows(id)).toEqual([{ to_lang: 'es', text: 'single flight' }]);
  });

  it("to:'de' → invalid-input; to === lang → the stored text with no AI call", { timeout: 30_000 }, async () => {
    const p = await holder('lang');
    const id = await seed({ lang: 'fr' });
    const bad = await translate(p, { messageId: id, to: 'de' });
    expect(bad.status).toBe(400);
    expect(bad.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
    expect(await translate(p, { messageId: id, to: 'fr' })).toMatchObject({ status: 200, value: { text: `secret text ${id}`, from: 'fr' } });
    expect(await requests()).toHaveLength(0);
    expect(await cacheRows(id)).toHaveLength(0);
  });
});

describe('per-client anti-bot row (S16-02, owner 30.11)', () => {
  it('chat-translate-ip: 60 a minute from one address pass the row, the 61st is rate_limited', { timeout: 120_000 }, async () => {
    // Two devices behind one address (the per-device row is 120, so it never trips first). No pass: each call is
    // counted by the address row before the pass check, then answered forbidden — no AI, nothing cached.
    const ip = freshIp();
    const a = { ...(await chatGuest(c, 'ipa', made)), ip };
    const b = { ...(await chatGuest(c, 'ipb', made)), ip };
    const body = { messageId: `${run}-nope`, to: 'en' };
    for (let i = 0; i < 60; i += 1) {
      const r = await translate(i % 2 === 0 ? a : b, body);
      expect(r.error?.code, `call ${i + 1}`).not.toBe('rate_limited');
    }
    const over = await translate(a, body);
    expect(over.error?.code).toBe('rate_limited');
    expect(over.error?.retryAfterMs ?? 0).toBeGreaterThan(0);
    expect((await requests()).length).toBe(0);
  });
});

describe('body limit and logs (NFR-5, NFR-6)', () => {
  it('a 1.1 KB body is refused before the handler', async () => {
    const p = await holder('big');
    // As in chat-send / chat-reports: the platform body limit (`20-validate`) answers 400 / invalid-input, not 413.
    const r = await translate(p, { messageId: 'x'.repeat(1_100), to: 'en' });
    expect(r.status).toBe(400);
    expect(r.error).toMatchObject({ code: 'validation', reason: 'invalid-input' });
  });

  it('log lines carry no text, nick or subject id', () => {
    const logged = JSON.stringify(c.logs);
    expect(logged).not.toContain('secret text');
    expect(logged).not.toContain('IGNORE');
    expect(logged).not.toContain(AUTHOR_NICK);
    expect(logged).not.toContain(AUTHOR);
    for (const s of made) expect(logged).not.toContain(s);
  });
});
