/**
 * SPEC-19 W48, W49 — the event subscribers of the notifications (AC-53 … AC-55, AC-57, NFR-10) against the real Postgres:
 * the real subscriber rows are built over the harness's service and pool and handed the events the bus would deliver.
 * - 3 stamps of the passport → `stamp:<season>:<eventId>` each and `goal:<season>:countries:3` with the third (keys as is);
 *   a repeat adds nothing; `stamp` off → no stamp item, the goal stays (own toggle);
 * - `passport.merged` → goal/streak only, no stamp;
 * - `chat.reply`: no pass → nothing; pass → `reply:<season>:<messageId>` (text cut to 90); `reply` off → nothing; a held
 *   message gives nothing until it is released (the event is re-delivered), then one item;
 * - early `live`: main live at T−40 → one `live:<season>:<eventId>`, the T−15 job adds no second; main not live, an event
 *   after its midnight or without a pass → nothing;
 * - NFR-10: a failing first attempt is retried and logged without any text, nick or subject.
 * - S19-22: the stored reply row keeps no nick/text; a reply removed by moderation, deleted, or by an erased author
 *   leaves the list (and the export) with its text.
 * - A19-22: early live reads the chains once per message; the done-marker skips the holders scan on a repeat.
 */
import type { RightsQuery } from '../../src/rights/ports';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { notificationsOf, seasonCtxOf } from '../../src/endpoints/deps';
import { firstOpenSeason } from '../../src/domain/rights/passSeason';
import type { InternalEvent } from '../../src/events/ports';
import { createReplyNotifSubscriber } from '../../src/notifications/chat';
import { runLive, type LiveDeps } from '../../src/notifications/live';
import { createLiveEarlySubscriber, type LiveEarlyDeps } from '../../src/notifications/liveEarly';
import { createPassportNotifSubscribers, type PassportNotifDeps } from '../../src/notifications/passport';
import { LIVE_CHANGED_TOPIC } from '../../src/live/poller';
import { CHAT_REPLY_TOPIC } from '../../src/chat/events';
import { PASSPORT_MERGED_TOPIC } from '../../src/presence/links';
import { STAMP_GRANTED_TOPIC } from '../../src/presence/events';
import { bootHarness, captureLog, MIN, type Harness, type LogLine } from './scheduler-support';

const ev = (topic: string, payload: unknown): InternalEvent => ({ id: String(Date.now()), topic, version: 1, payload, committedAt: Date.now() });

describe('notifications: event subscribers', { timeout: 300_000 }, () => {
  let h: Harness;
  let season = '';
  const lines: LogLine[] = [];
  const made: string[] = [];
  const messages: string[] = [];
  const NOW = Date.now();

  const svc = () => notificationsOf(h.deps).service;
  const items = async (subject: string) =>
    (await h.pool.query<{ key: string; kind: string; params: Record<string, unknown>; href: string }>('SELECT key, kind, params, href FROM notifications WHERE subject = $1 ORDER BY key', [subject])).rows;
  const keys = async (subject: string) => (await items(subject)).map((i) => i.key);

  async function subject(opts: { pass?: boolean; schedule?: string[] } = {}): Promise<string> {
    const id = randomUUID();
    made.push(id);
    if (opts.pass !== false) {
      await h.pool.query(
        `INSERT INTO passes (season, source, grant_ref, attached_user_id, issued_at, attached_at) VALUES ($1, 'purchase', $2, $3::uuid, now(), now())`,
        [season, `ev-${id}`, id],
      );
    }
    await h.pool.query(`INSERT INTO profiles (subject_id, schedule, updated_at) VALUES ($1, $2::text[], now())`, [id, opts.schedule ?? []]);
    return id;
  }
  const toggles = (s: string, kinds: Record<string, boolean>) =>
    h.pool.query(
      `INSERT INTO notif_settings (subject, enabled, kinds, updated_at) VALUES ($1, true, $2::jsonb, 0)
       ON CONFLICT (subject) DO UPDATE SET enabled = true, kinds = EXCLUDED.kinds`,
      [s, JSON.stringify({ live: true, stamp: true, reply: true, goal: true, streak: true, ...kinds })],
    );

  beforeAll(async () => {
    h = await bootHarness();
    season = firstOpenSeason(NOW, seasonCtxOf(h.deps));
  }, 120_000);

  afterAll(async () => {
    if (h) {
      await h.pool.query('DELETE FROM notifications WHERE subject = ANY($1::text[])', [made]);
      await h.pool.query('DELETE FROM notif_settings WHERE subject = ANY($1::text[])', [made]);
      await h.pool.query('DELETE FROM profiles WHERE subject_id = ANY($1::text[])', [made]);
      await h.pool.query('DELETE FROM passes WHERE attached_user_id = ANY($1::uuid[])', [made]);
      await h.pool.query('DELETE FROM chat_messages WHERE id = ANY($1::text[])', [messages]);
    }
    await h?.close();
  }, 120_000);

  // ---- passport (W48)
  const passportDeps = (extra: Partial<PassportNotifDeps> = {}): PassportNotifDeps => ({
    service: svc(),
    flagOf: async (eventId) => (eventId.startsWith('none') ? null : 'UA'),
    now: () => NOW,
    log: captureLog(lines).log,
    ...extra,
  });

  it('AC-53: three stamps → a stamp each and goal:countries:3 with the third; a repeat adds nothing; stamp off keeps the goal', async () => {
    const [stamp] = createPassportNotifSubscribers(async () => passportDeps());
    const s = await subject();
    const e = [`e1-${randomUUID()}`, `e2-${randomUUID()}`, `e3-${randomUUID()}`];
    for (const [i, eventId] of e.entries()) {
      const newKeys = i === 2 ? [`goal:${season}:countries:3`] : [];
      await stamp!.handle(ev(STAMP_GRANTED_TOPIC, { subject: s, season, eventId, grantKind: 'presence', newKeys }));
    }
    expect(await keys(s)).toEqual([`goal:${season}:countries:3`, ...e.map((x) => `stamp:${season}:${x}`)].sort());
    const goal = (await items(s)).find((i) => i.kind === 'goal');
    expect(goal).toMatchObject({ params: { count: 3, what: 'countries' }, href: '/passport/' });
    expect((await items(s)).find((i) => i.kind === 'stamp')).toMatchObject({ params: { flagCode: 'UA' }, href: '/passport/' });
    await stamp!.handle(ev(STAMP_GRANTED_TOPIC, { subject: s, season, eventId: e[2], grantKind: 'presence', newKeys: [`goal:${season}:countries:3`] }));
    expect(await items(s)).toHaveLength(4);

    const off = await subject();
    await toggles(off, { stamp: false });
    await stamp!.handle(ev(STAMP_GRANTED_TOPIC, { subject: off, season, eventId: e[0], grantKind: 'presence', newKeys: [`streak:${season}:3`, `goal:${season}:zones:5`] }));
    expect(await keys(off)).toEqual([`goal:${season}:zones:5`, `streak:${season}:3`]);
  });

  it('AC-54: passport.merged → goal/streak only, no stamp; a foreign key shape is ignored', async () => {
    const [, merged] = createPassportNotifSubscribers(async () => passportDeps());
    const s = await subject();
    await merged!.handle(ev(PASSPORT_MERGED_TOPIC, { subject: s, season, newKeys: [`goal:${season}:countries:5`, `streak:${season}:5`, 'bogus:x', `goal:${season}:cities:3`] }));
    expect(await keys(s)).toEqual([`goal:${season}:countries:5`, `streak:${season}:5`]);
    expect((await items(s)).find((i) => i.kind === 'streak')?.params).toEqual({ count: 5 });
  });

  // ---- reply (W48)
  const replyDeps = (extra: Record<string, unknown> = {}) => ({
    service: svc(),
    db: async () => h.pool as unknown as RightsQuery,
    season: () => seasonCtxOf(h.deps),
    hrefOf: async (room: string) => (room === 'world' ? '/' : '/country/x/'),
    now: () => NOW,
    log: captureLog(lines).log,
    ...extra,
  });
  async function message(moderation: 'ok' | 'hidden', text: string): Promise<string> {
    const id = `m-${randomUUID()}`;
    messages.push(id);
    await h.pool.query(
      `INSERT INTO chat_messages (id, room, kind, created_at, subject_id, nick, text, moderation) VALUES ($1, 'world', 'regular', $2, $3, 'Replier', $4, $5)`,
      [id, NOW, `from-${id}`, text, moderation],
    );
    return id;
  }
  const reply = (to: string, messageId: string) => ev(CHAT_REPLY_TOPIC, { toSubject: to, fromSubject: 'someone', messageId, replyToId: 'orig', room: 'world' });

  it('AC-55, EC-15: no pass → nothing; pass → one item with the text cut to 90; reply off → nothing; held → item only after release', async () => {
    const row = createReplyNotifSubscriber(async () => replyDeps());
    const long = 'я'.repeat(200);
    const m1 = await message('ok', long);
    const free = await subject({ pass: false });
    await row.handle(reply(free, m1));
    expect(await items(free)).toEqual([]);

    const holder = await subject();
    await row.handle(reply(holder, m1));
    await row.handle(reply(holder, m1));
    const got = await items(holder);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ key: `reply:${season}:${m1}`, kind: 'reply', href: '/', params: { messageId: m1 } });
    expect(got[0]!.params).toEqual({ messageId: m1 });
    expect((await svc().list(holder))[0]).toMatchObject({ id: `reply:${season}:${m1}`, kind: 'reply', params: { messageId: m1, nick: 'Replier', text: 'я'.repeat(90) } });

    const muted = await subject();
    await toggles(muted, { reply: false });
    await row.handle(reply(muted, m1));
    expect(await items(muted)).toEqual([]);

    const m2 = await message('hidden', 'held text');
    const author = await subject();
    await row.handle(reply(author, m2));
    expect(await items(author)).toEqual([]);
    await h.pool.query(`UPDATE chat_messages SET moderation = 'ok' WHERE id = $1`, [m2]);
    await row.handle(reply(author, m2));
    expect(await keys(author)).toEqual([`reply:${season}:${m2}`]);
  });

  it('NFR-10: a failing first attempt is retried; no log line holds the text, the nick or a subject', async () => {
    let fail = 1;
    const m = await message('ok', 'secret words in a reply');
    const to = await subject();
    const own: LogLine[] = [];
    const flaky = { create: async (...a: Parameters<ReturnType<typeof svc>['create']>) => (fail-- > 0 ? Promise.reject(new Error('boom')) : svc().create(...a)) };
    const row = createReplyNotifSubscriber(async () => replyDeps({ service: flaky, log: captureLog(own).log, retryDelaysMs: [20] }));
    await row.handle(reply(to, m));
    for (let i = 0; i < 50 && (await items(to)).length === 0; i += 1) await new Promise((r) => setTimeout(r, 40));
    expect(await keys(to)).toEqual([`reply:${season}:${m}`]);
    const text = JSON.stringify(own);
    expect(own.length).toBeGreaterThan(0);
    for (const secret of ['secret words', 'Replier', to, 'someone']) expect(text).not.toContain(secret);
    expect(JSON.stringify(lines)).not.toContain('secret words');
  });

  it('S19-22: a reply removed by moderation, deleted, or by an erased author leaves the list and the export', async () => {
    const row = createReplyNotifSubscriber(async () => replyDeps());
    const to = await subject();
    const ids = [await message('ok', 'abuse one'), await message('ok', 'abuse two'), await message('ok', 'abuse three'), await message('ok', 'kept words')];
    for (const id of ids) await row.handle(reply(to, id));
    const listed = async () => (await svc().list(to)).filter((n) => n.kind === 'reply');
    expect(await listed()).toHaveLength(4);
    expect(JSON.stringify(await items(to))).not.toContain('abuse');
    await h.pool.query(`UPDATE chat_messages SET moderation = 'hidden' WHERE id = $1`, [ids[0]]);
    await h.pool.query(`UPDATE chat_messages SET deleted_at = $2 WHERE id = $1`, [ids[1], NOW]);
    await h.pool.query(`UPDATE chat_messages SET author_deleted = true WHERE id = $1`, [ids[2]]);
    const left = await listed();
    expect(left.map((n) => (n.params as { messageId: string }).messageId)).toEqual([ids[3]]);
    expect(left[0]!.params).toMatchObject({ nick: 'Replier', text: 'kept words' });
    const exported = await notificationsOf(h.deps).store.exportFor(to);
    expect(JSON.stringify(exported)).not.toContain('abuse');
  });

  it('A19-22: early live reads the chains once per message; a repeat after success skips the holders scan', async () => {
    const ids = [`evt-${randomUUID()}`, `evt-${randomUUID()}`];
    const holder = await subject({ schedule: ids });
    const marks = new Map<string, string>();
    let chainReads = 0;
    let scans = 0;
    const deps = (): LiveEarlyDeps => ({
      db: async () => h.pool as unknown as RightsQuery,
      createMany: (rows) => svc().createMany(rows),
      season: () => seasonCtxOf(h.deps),
      eventOf: async (id) => (ids.includes(id) ? { countryIso: 'ua', moment } : null),
      mainLiveOf: async () => ((chainReads += 1), () => true),
      marks: () => ({ get: async (k) => marks.get(k) ?? null, set: async (k, v) => void marks.set(k, v) }),
      countryOf: async () => ({ slug: 'ukraine', flagCode: 'UA' }),
      now: () => NOW,
      log: captureLog(lines).log,
    });
    const counting = async (): Promise<LiveEarlyDeps> => {
      const d = deps();
      const db = d.db;
      return { ...d, db: async () => ((scans += 1), db()) };
    };
    const row = createLiveEarlySubscriber(counting);
    await row.handle(ev(LIVE_CHANGED_TOPIC, { version: 1, eventIds: ids }));
    expect(chainReads).toBe(1);
    expect(await keys(holder)).toEqual(ids.map((id) => `live:${season}:${id}`).sort());
    expect(marks.size).toBe(2);
    const scansAfterFirst = scans;
    await row.handle(ev(LIVE_CHANGED_TOPIC, { version: 2, eventIds: ids }));
    expect(chainReads).toBe(1);
    expect(scans).toBe(scansAfterFirst);
  });

  // ---- early live (W49)
  const moment = NOW + 40 * MIN;
  it('AC-57: main live at T−40 → one live item; the T−15 job adds no second; no pass / not live / after midnight → nothing', async () => {
    const eventId = `evt-${randomUUID()}`;
    let mainLive = true;
    let clock = NOW;
    const country = { slug: 'ukraine', flagCode: 'UA' };
    const deps = (): LiveEarlyDeps => ({
      db: async () => h.pool as unknown as RightsQuery,
      createMany: (rows) => svc().createMany(rows),
      season: () => seasonCtxOf(h.deps),
      eventOf: async (id) => (id === eventId ? { countryIso: 'ua', moment } : null),
      mainLiveOf: async () => () => mainLive,
      countryOf: async () => country,
      now: () => clock,
      log: captureLog(lines).log,
    });
    const row = createLiveEarlySubscriber(async () => deps());
    const holder = await subject({ schedule: [eventId] });
    const free = await subject({ pass: false, schedule: [eventId] });
    const other = await subject({ schedule: ['another-event'] });

    mainLive = false;
    await row.handle(ev(LIVE_CHANGED_TOPIC, { version: 1, eventIds: [eventId] }));
    expect(await items(holder)).toEqual([]);

    mainLive = true;
    await row.handle(ev(LIVE_CHANGED_TOPIC, { version: 2, eventIds: [eventId] }));
    await row.handle(ev(LIVE_CHANGED_TOPIC, { version: 3, eventIds: [eventId] }));
    const got = await items(holder);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ key: `live:${season}:${eventId}`, kind: 'live', href: `/country/ukraine/?e=${encodeURIComponent(eventId)}`, params: { eventId, flagCode: 'UA', midnight: moment } });
    expect(await items(free)).toEqual([]);
    expect(await items(other)).toEqual([]);

    // The T−15 job of the same event: the same key, nothing new.
    const liveDeps: LiveDeps = {
      db: async () => h.pool as unknown as RightsQuery,
      createMany: (rows) => svc().createMany(rows),
      season: () => seasonCtxOf(h.deps),
      countryOf: async () => () => country,
      log: captureLog(lines).log,
    };
    const at = moment - 15 * MIN;
    const job = await runLive(
      { action: 'notif-live', at, moments: [{ key: `reminder:${eventId}`, kind: 'event-reminder', at, eventId, countryIso: 'UA' } as never], consequenceId: 'c', now: at, lateMs: 0, runEpoch: 0 },
      liveDeps,
    );
    expect(job.created).toBe(0);
    expect(await items(holder)).toHaveLength(1);

    // After the event's midnight nothing is created.
    const late = await subject({ schedule: [eventId] });
    clock = moment + MIN;
    await row.handle(ev(LIVE_CHANGED_TOPIC, { version: 4, eventIds: [eventId] }));
    expect(await items(late)).toEqual([]);
  });
});
