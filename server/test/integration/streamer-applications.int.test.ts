/**
 * Applications of `/apply/` on the test database (owner decision 2026-12-26): one Telegram message per application, the
 * owner's buttons, the dashboard's command over the same path, one code and one letter whatever happens in between, the
 * letter's failures, erasure. Fake Telegram on port 0, an object store in memory, a recording `sendInfo`; no network.
 */
import { Readable } from 'node:stream';
import { APPLY_KEYS, type StoredApplication } from '@time2fest/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFakeTelegram } from '../../../fakes/telegram/server.mjs';
import { createReviewTelegram } from '../../src/adapters/telegramReview';
import { rightsDbOf } from '../../src/auth/pool';
import type { ObjectStore } from '../../src/catalog/ports';
import { streamersOf } from '../../src/endpoints/paymentsWiring';
import type { Deps } from '../../src/endpoints/types';
import { createTapPoller } from '../../src/live/taps';
import type { LiveLease } from '../../src/live/ports';
import type { InfoMailResult, MailMessage, MailService } from '../../src/mail/ports';
import type { AlarmInput } from '../../src/ports';
import type { RightsDb } from '../../src/rights/ports';
import { applicationCallback, createApplicationBot } from '../../src/streamers/applicationBot';
import { createApplicationWork, MAIL_RETRY_MS, MAIL_STUCK_MS, type ApplicationAction, type ApplicationWork } from '../../src/streamers/applicationWork';
import { createStreamerApplicationsSubjectData } from '../../src/streamers/applications';
import { testEmail } from '../support/testEmail';
import { testDeps } from './helpers';
import { startStreamsReview } from '../../src/container';
import { startFakeYoutube } from '../../../fakes/youtube/server.mjs';

const MIN = 60_000;
const P = 'test/';
const CHAT = '700700701';
const TOKEN = '701:apply-fake-token'; // check-secrets: allow test fake
const run = Date.now().toString(16).padStart(12, '0');

type Call = { path: string; text?: string; body?: Record<string, unknown> & { message_id?: number; disable_notification?: boolean; reply_markup?: { inline_keyboard: { text: string; callback_data?: string; url?: string }[][] } } };

describe('streamer applications', { timeout: 60_000 }, () => {
  let deps: Deps;
  let db: RightsDb;
  let telegram: Awaited<ReturnType<typeof startFakeTelegram>>;
  let now = Date.UTC(2041, 0, 1);
  let seq = 0;
  let files = new Map<string, { body: string; at: number }>();
  let letters: MailMessage[] = [];
  let answer: () => InfoMailResult | Promise<InfoMailResult> = () => ({ ok: true });
  let alarms: AlarmInput[] = [];
  const logs: string[] = [];
  const ids: string[] = [];

  const objects = {
    get: async (k: string) => (files.has(k) ? Readable.from([Buffer.from(files.get(k)!.body)]) : null),
    put: async (k: string, body: string) => void files.set(k, { body, at: now }),
    delete: async (k: string) => void files.delete(k),
    list: async (prefix: string) => [...files].filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, size: v.body.length, lastModified: v.at })),
  } as unknown as ObjectStore;
  const bucket = { objects, prefix: P };
  const lease = { acquire: async () => true, release: async () => {} } as unknown as LiveLease;
  const alarm = { raise: (a: AlarmInput) => void alarms.push(a) } as Deps['alarm'];

  const work = (over: Partial<Parameters<typeof createApplicationWork>[0]> = {}): ApplicationWork =>
    createApplicationWork({
      db: async () => db,
      bucket: () => bucket,
      streamers: streamersOf(deps),
      mail: () => ({ sendInfo: async (m: MailMessage) => (letters.push(m), answer()) }) as unknown as MailService,
      siteUrl: () => 'https://time2fest.com',
      alarm,
      log: { info: (f) => void logs.push(JSON.stringify(f)), warn: (f) => void logs.push(JSON.stringify(f)) },
      wall: () => now,
      ...over,
    });
  /** One server process: the bot and the poll of the taps. */
  function server(w = work(), chatId = CHAT) {
    const api = createReviewTelegram({ apiBase: telegram.url, token: TOKEN, log: deps.log });
    const sleep = async (ms: number) => void (now += ms);
    const bot = createApplicationBot({ work: w, lease, alarm, telegram: { api, chatId }, wall: () => now, sleep });
    return { bot, poll: createTapPoller({ telegram: { api, chatId }, lease, alarm, handlers: [bot], signal: new AbortController().signal, sleep }) };
  }
  const control = async (path: string, body: unknown) =>
    expect((await fetch(`${telegram.url}/_control/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })).status).toBe(200);
  const calls = async (method: string): Promise<Call[]> => ((await (await fetch(`${telegram.url}/_control/calls`)).json()) as { calls: Call[] }).calls.filter((c) => c.path.endsWith(`/${method}`));
  const buttons = (c: Call | undefined) => (c?.body?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.text);

  function apply(over: Partial<StoredApplication> = {}): StoredApplication {
    seq += 1;
    const id = `${run}${String(seq).padStart(20, '0')}`;
    ids.push(id);
    const app: StoredApplication = { id, locale: 'uk', at: now, channelUrl: `https://twitch.tv/t${run}${seq}`, platform: 'twitch', name: 'Олена', channelName: `Nova ${seq}`, email: testEmail(`apply${seq}`), ...over };
    files.set(`${P}${APPLY_KEYS.app}${id}.json`, { body: JSON.stringify(app), at: now });
    return app;
  }
  const tap = (app: StoredApplication, action: ApplicationAction, who: { from?: string; type?: string; message?: number } = {}) => ({
    callback_query: {
      id: `cb${Math.random()}`,
      from: { id: Number(who.from ?? CHAT) },
      message: { message_id: who.message ?? 1, chat: { id: Number(who.from ?? CHAT), type: who.type ?? 'private' } },
      data: applicationCallback(action, app),
    },
  });
  const decision = (id: string) => JSON.parse(files.get(`${P}${APPLY_KEYS.decision}${id}.json`)?.body ?? 'null') as { state: string; by?: string; code?: string; link?: string; mail?: { state: string; reason?: string } } | null;
  const invitesOf = async (app: StoredApplication) => (await db.query<{ code: string; origin: string }>('SELECT code, origin FROM streamer_invites WHERE channel_url = $1', [app.channelUrl])).rows;

  beforeAll(async () => {
    telegram = await startFakeTelegram({ port: 0, token: TOKEN });
    deps = testDeps();
    db = await rightsDbOf(deps as never);
    await db.query('DELETE FROM streamer_application_work');
  });
  beforeEach(async () => {
    await db.query('DELETE FROM streamer_application_work');
    now += 24 * 60 * MIN;
    files = new Map();
    letters = [];
    alarms = [];
    answer = () => ({ ok: true });
    await control('reset', {});
  });
  afterAll(async () => {
    await db?.query('DELETE FROM streamer_application_work');
    await db?.query('DELETE FROM streamer_invites WHERE channel_url LIKE $1', [`https://twitch.tv/t${run}%`]);
    await telegram?.close();
  });

  it('one message without the email; a tap gives the pass, sends the letter and changes the message; a restart repeats nothing', async () => {
    const app = apply({ name: 'Олена olena@mail.example', also: [{ at: 1, channelUrl: 'https://kick.com/x', platform: 'kick', name: 'Б', channelName: 'Б', email: testEmail('other') }] });
    const a = server();
    expect((await a.bot.tick()).sent).toBe(1);
    const [asked] = await calls('sendMessage');
    expect(asked?.text).toContain('Nova');
    expect(asked?.text).toContain('Twitch');
    expect(asked?.text).toContain(app.channelUrl);
    expect(asked?.text).toContain('є ще одна заявка');
    expect(JSON.stringify(asked)).not.toMatch(/[^\s"]+@[^\s"]+\.[a-z]/i);
    expect(asked?.text).not.toContain('—');
    expect(buttons(asked)).toEqual(['✅ Видати пас', '✖️ Відхилити', 'Відкрити канал']);

    now += 2 * MIN;
    const b = server(); // the process restarted
    expect((await b.bot.tick()).sent).toBe(0);
    await control('updates', { updates: [tap(app, 'approve')] });
    expect(await b.poll()).toBe(1);
    expect(letters).toHaveLength(1);
    expect(letters[0]).toMatchObject({ to: app.email, class: 'other', headers: { From: 'Time2Fest <info@time2fest.com>', 'Reply-To': 'info@time2fest.com' } });
    const [invite] = await invitesOf(app);
    expect(invite?.origin).toBe('application');
    expect(letters[0]?.text).toContain(`https://time2fest.com/uk/streamer/${invite?.code}`);
    const last = (await calls('editMessageText')).at(-1);
    expect(last?.text).toContain('✅ Пас стримера видано');
    expect(last?.text).toContain('Лист із посиланням надіслано');
    expect(buttons(last)).toEqual(['Відкрити канал']);
    expect(JSON.stringify(await calls('editMessageText'))).not.toContain(invite?.code);
    expect(decision(app.id)).toMatchObject({ state: 'approved', by: 'telegram', code: invite?.code, link: `https://time2fest.com/uk/streamer/${invite?.code}`, mail: { state: 'sent' } });

    now += 2 * MIN;
    await server().bot.tick();
    expect(letters).toHaveLength(1);
    expect(await calls('sendMessage')).toHaveLength(1);
    expect(logs.join()).not.toMatch(new RegExp(`${app.email}|${invite?.code}|Nova`));
  });

  it('a double tap, the dashboard at the same moment and two processes: one code, one letter', async () => {
    const app = apply();
    const [a, b] = [server(), server()];
    await a.bot.tick();
    await control('updates', { updates: [tap(app, 'approve'), tap(app, 'approve')] });
    const panel = work();
    const out = await Promise.all([a.poll(), panel.decide({ id: app.id, action: 'approve', by: 'dashboard' }), panel.decide({ id: app.id, action: 'approve', by: 'dashboard' }), b.bot.tick(), work().sendMail(), work().sendMail()]);
    expect([out[1], out[2]].every((r) => r.ok && r.state === 'approved')).toBe(true);
    now += MIN;
    await b.bot.tick();
    expect(await invitesOf(app)).toHaveLength(1);
    expect(letters).toHaveLength(1);
  });

  it('a stranger, a group and a button of another applicant change nothing', async () => {
    const app = apply();
    const { bot, poll } = server();
    await bot.tick();
    await control('updates', { updates: [tap(app, 'approve', { from: '999' }), tap(app, 'approve', { type: 'group' }), tap({ ...app, at: app.at - 1 }, 'approve')] });
    expect(await poll()).toBe(0);
    expect(decision(app.id)).toBeNull();
    expect(await calls('answerCallbackQuery')).toHaveLength(1); // only the owner's own outdated button gets an answer
    const group = server(work(), '-100700');
    apply();
    now += 2 * MIN;
    await group.bot.tick();
    expect(buttons((await calls('sendMessage')).at(-1))).toEqual(['Відкрити канал']);
    expect(await group.poll()).toBe(0);
  });

  it('reject sends no letter, can be taken back; an issued pass cannot be rejected', async () => {
    const app = apply();
    const { bot, poll } = server();
    await bot.tick();
    await control('updates', { updates: [tap(app, 'reject')] });
    await poll();
    expect((await calls('editMessageText')).at(-1)?.text).toContain('Заявку відхилено');
    expect(buttons((await calls('editMessageText')).at(-1))).toEqual(['Повернути в нові', 'Відкрити канал']);
    expect(decision(app.id)).toMatchObject({ state: 'rejected' });
    const w = work();
    expect(await w.decide({ id: app.id, action: 'approve', by: 'dashboard' })).toEqual({ ok: false, refusal: 'rejected' });
    expect(await w.decide({ id: app.id, action: 'reopen', by: 'dashboard' })).toMatchObject({ ok: true, state: 'new' });
    expect(decision(app.id)).toBeNull();
    await w.decide({ id: app.id, action: 'approve', by: 'dashboard' });
    expect(await w.decide({ id: app.id, action: 'reject', by: 'telegram' })).toEqual({ ok: false, refusal: 'approved' });
    now += 2 * MIN;
    await bot.tick(); // the dashboard's decision reaches the same message, no second one
    expect((await calls('editMessageText')).at(-1)?.text).toContain('Пас стримера видано');
    expect(await calls('sendMessage')).toHaveLength(1);
    expect(letters).toHaveLength(1);
  });

  it('a failure in the middle of the approval leaves nothing; the repeat gives one code and one letter', async () => {
    const app = apply();
    const real = streamersOf(deps);
    const broken = work({ streamers: { issueForApplication: async (q, i) => (await real.issueForApplication(q, i), Promise.reject(new Error('down'))) } });
    await expect(broken.decide({ id: app.id, action: 'approve', by: 'telegram' })).rejects.toThrow('down');
    expect(await invitesOf(app)).toHaveLength(0);
    // The copy for the dashboard fails after the decision: the decision stands, the worker writes the copy later.
    let fail = true;
    const flaky = work({ bucket: () => ({ prefix: P, objects: { ...objects, put: async (...x: Parameters<ObjectStore['put']>) => (fail ? Promise.reject(new Error('r2')) : objects.put(...x)) } as ObjectStore }) });
    expect(await flaky.decide({ id: app.id, action: 'approve', by: 'telegram' })).toMatchObject({ ok: true });
    expect(decision(app.id)).toBeNull();
    fail = false;
    await flaky.decide({ id: app.id, action: 'approve', by: 'telegram' });
    await server(flaky).bot.tick();
    expect(await invitesOf(app)).toHaveLength(1);
    expect(letters).toHaveLength(1);
    expect(decision(app.id)).toMatchObject({ state: 'approved', mail: { state: 'sent' } });
  });

  it('a refused letter is tried again, then the owner is told and can send it once more', async () => {
    const app = apply();
    const { bot, poll } = server();
    await bot.tick();
    answer = () => ({ ok: false, reason: 'refused' });
    await control('updates', { updates: [tap(app, 'approve')] });
    await poll();
    expect((await calls('editMessageText')).at(-1)?.text).toContain('сервер спробує знову сам');
    for (const wait of MAIL_RETRY_MS) {
      now += wait;
      await bot.tick();
    }
    now += 24 * 60 * MIN;
    await bot.tick();
    expect(letters).toHaveLength(1 + MAIL_RETRY_MS.length);
    expect(alarms.map((a) => a.code)).toEqual(['streamers/application-mail-failed']);
    const failed = (await calls('editMessageText')).at(-1);
    expect(failed?.text).toContain('Лист не надіслано');
    expect(buttons(failed)).toEqual(['Надіслати лист ще раз', 'Відкрити канал']);
    expect(decision(app.id)).toMatchObject({ code: expect.any(String), mail: { state: 'failed', reason: 'refused' } });
    answer = () => ({ ok: true });
    await control('updates', { updates: [tap(app, 'resend'), tap(app, 'resend')] });
    await poll();
    expect(letters).toHaveLength(2 + MAIL_RETRY_MS.length);
    expect(new Set(letters.map((l) => l.text)).size).toBe(1); // the same link every time
    expect(decision(app.id)).toMatchObject({ mail: { state: 'sent' } });
  });

  it('a letter without a clear answer, or a process that died while sending, is never repeated by itself', async () => {
    const a = apply();
    const w = work();
    answer = () => Promise.reject(new Error('timeout'));
    await w.decide({ id: a.id, action: 'approve', by: 'dashboard' });
    await w.sendMail();
    const b = apply();
    await w.decide({ id: b.id, action: 'approve', by: 'dashboard' });
    await db.query(`UPDATE streamer_application_work SET mail_state = 'sending' WHERE id = $1`, [b.id]);
    now += MAIL_STUCK_MS + MIN;
    await server(w).bot.tick();
    for (const id of [a.id, b.id]) expect(decision(id)?.mail).toMatchObject({ state: 'failed', reason: 'unknown' });
    expect(letters).toHaveLength(1);
  });

  it('no room today: waits; no channel: told at once', async () => {
    const app = apply();
    const w = work();
    answer = () => ({ ok: false, reason: 'no-room' });
    await w.decide({ id: app.id, action: 'approve', by: 'dashboard' });
    await w.sendMail();
    expect(decision(app.id)?.mail).toMatchObject({ state: 'due', reason: 'no-room' });
    answer = () => ({ ok: true });
    now += 31 * MIN;
    await w.sendMail();
    expect(decision(app.id)?.mail).toMatchObject({ state: 'sent' });
    const other = apply();
    const bare = work({ mail: () => undefined });
    await bare.decide({ id: other.id, action: 'approve', by: 'dashboard' });
    await bare.sendMail();
    expect(decision(other.id)?.mail).toMatchObject({ state: 'failed', reason: 'no-channel' });
  });

  it('Telegram says «later»: stops for as long as it asks, then sends the rest once; an unanswered message is not repeated', async () => {
    for (let i = 0; i < 30; i += 1) apply();
    const { bot } = server();
    await control('mode', { mode: 'rate-limit', retryAfter: 40 });
    await bot.tick();
    expect(await calls('sendMessage')).toHaveLength(1);
    await control('mode', { mode: 'ok' });
    await bot.tick();
    expect(await calls('sendMessage')).toHaveLength(1); // still inside the pause
    now += 45_000;
    expect((await bot.tick()).sent).toBe(20);
    expect((await bot.tick()).sent).toBe(10);
    now += 2 * MIN;
    expect((await bot.tick()).sent).toBe(0);
    const sent = (await calls('sendMessage')).slice(1);
    expect(new Set(sent.map((c) => c.text)).size).toBe(30);
    expect(sent.slice(0, 20).filter((c) => !c.body?.disable_notification)).toHaveLength(3);

    apply();
    await control('mode', { mode: 'error' });
    now += 2 * MIN;
    await bot.tick();
    await control('mode', { mode: 'ok' });
    const before = (await calls('sendMessage')).length;
    now += 5 * MIN;
    await bot.tick();
    expect(await calls('sendMessage')).toHaveLength(before);
    expect(alarms.map((a) => a.code)).toEqual(['streamers/application-notice-lost']);
  });

  it('a decision the dashboard made before this code is taken over: no message, no second code, no letter', async () => {
    const app = apply();
    const [made] = await streamersOf(deps).importInvites([{ nick: 'N', platform: 'twitch', channelName: 'N', channelUrl: app.channelUrl, locale: 'uk' }], true);
    files.set(`${P}${APPLY_KEYS.decision}${app.id}.json`, { body: JSON.stringify({ state: 'approved', at: 5, code: made?.code, link: 'x' }), at: now });
    expect((await server().bot.tick()).sent).toBe(0);
    expect(await work().decide({ id: app.id, action: 'approve', by: 'telegram' })).toEqual({ ok: true, state: 'approved', repeated: true });
    now += 2 * MIN;
    await server().bot.tick();
    expect(letters).toHaveLength(0);
    expect(await calls('sendMessage')).toHaveLength(0);
    expect(await invitesOf(app)).toEqual([{ code: made?.code, origin: 'gift' }]);
    expect(decision(app.id)).toMatchObject({ code: made?.code, link: 'x' });
  });

  it('the first start: applications that waited before it are told once each, the ones decided on the dashboard are left alone', async () => {
    const waiting = [apply({ utm: { source: 'meta', campaign: 'streamers_nye27' } }), apply(), apply()];
    const approved = apply({ at: Date.now() - 1_000 });
    const [made] = await streamersOf(deps).importInvites([{ nick: 'N', platform: 'twitch', channelName: 'N', channelUrl: approved.channelUrl, locale: 'uk' }], true);
    const before = JSON.stringify({ state: 'approved', at: 5, code: made?.code, link: 'x' });
    files.set(`${P}${APPLY_KEYS.decision}${approved.id}.json`, { body: before, at: now });
    const rejected = apply();
    files.set(`${P}${APPLY_KEYS.decision}${rejected.id}.json`, { body: JSON.stringify({ state: 'rejected', at: 5 }), at: now });
    for (let i = 0; i < 3; i += 1) {
      await server().bot.tick(); // every pass is a restarted process
      now += 2 * MIN;
    }
    const sent = await calls('sendMessage');
    expect(sent.map((c) => waiting.findIndex((w) => c.text?.includes(w.channelUrl))).sort()).toEqual([0, 1, 2]);
    expect(letters).toHaveLength(0);
    expect(files.get(`${P}${APPLY_KEYS.decision}${approved.id}.json`)?.body).toBe(before);
    // The same code; issued for the application, so the page says «approved».
    expect(await invitesOf(approved)).toEqual([{ code: made?.code, origin: 'application' }]);
  });

  it('the channel already has a gift invitation: the same code, still a gift; a used or revoked one is refused', async () => {
    const app = apply();
    const issue = () => streamersOf(deps).importInvites([{ nick: 'N', platform: 'twitch', channelName: 'N', channelUrl: app.channelUrl, locale: 'uk' }], true);
    const [made] = await issue();
    expect(await work().decide({ id: app.id, action: 'approve', by: 'telegram' })).toMatchObject({ ok: true });
    expect(await invitesOf(app)).toEqual([{ code: made?.code, origin: 'gift' }]);
    const used = apply();
    await streamersOf(deps).importInvites([{ nick: 'N', platform: 'twitch', channelName: 'N', channelUrl: used.channelUrl, locale: 'uk' }], true);
    await db.query('UPDATE streamer_invites SET revoked_at = 1 WHERE channel_url = $1', [used.channelUrl]);
    expect(await work().decide({ id: used.id, action: 'approve', by: 'telegram' })).toEqual({ ok: false, refusal: 'invite-revoked' });
    expect(decision(used.id)).toBeNull();
  });

  it('erasure from the dashboard and by age: nothing about the person is left in the bucket, the base and Telegram', async () => {
    const [a, b] = [apply(), apply()];
    const w = work();
    const { bot } = server(w);
    await bot.tick();
    answer = () => ({ ok: false, reason: 'recipient' });
    await w.decide({ id: a.id, action: 'approve', by: 'dashboard' });
    expect(await w.erase(a.id)).toBe(true);
    expect(await w.erase(a.id)).toBe(false);
    expect([...files.keys()].filter((k) => k.includes(a.id))).toEqual([]);
    expect(await invitesOf(a)).toEqual([]); // an unused code goes too
    files.delete(`${P}${APPLY_KEYS.app}${b.id}.json`); // the edge removed it after 60 days
    now += 2 * MIN;
    await bot.tick();
    const edits = await calls('editMessageText');
    expect(edits.map((e) => e.text)).toEqual(['Заявка на пас стримера: дані стерто.', 'Заявка на пас стримера: дані стерто.']);
    expect((await db.query('SELECT 1 FROM streamer_application_work')).rowCount).toBe(0);
    expect(letters).toHaveLength(0);
    expect(await w.decide({ id: a.id, action: 'approve', by: 'telegram' })).toEqual({ ok: false, refusal: 'gone' });
  });

  it.each([false, true])('the process: one poll per bot, with the stream search %s', async (search) => {
    const youtube = await startFakeYoutube({ port: 0 });
    const app = apply();
    // The process has real time.
    now = Date.now();
    const own = testDeps({}, { T2F_TELEGRAM_BOT_TOKEN: TOKEN, T2F_TELEGRAM_CHAT_ID: CHAT, T2F_TELEGRAM_TEST_CHAT_ID: CHAT, T2F_TELEGRAM_API_BASE: telegram.url, T2F_YOUTUBE_BASE_URL: youtube.url });
    Object.assign(own, { catalogCopy: () => bucket });
    if (!search && own.live) Object.assign(own.live, { statuses: undefined });
    await own.live!.lease.release('live-review');
    const since = Date.now();
    const fetched = vi.spyOn(globalThis, 'fetch');
    const t = startStreamsReview(own);
    try {
      expect(t).toBeDefined();
      await expect.poll(async () => (await calls('sendMessage')).length, { timeout: 20_000 }).toBe(1);
      await control('updates', { updates: [tap(app, 'reject')] });
      await expect.poll(() => decision(app.id)?.state, { timeout: 10_000 }).toBe('rejected');
      await new Promise((r) => setTimeout(r, 4_000));
      const polls = fetched.mock.calls.filter(([u]) => String(u).endsWith('/getUpdates')).length;
      expect(polls).toBeGreaterThan(2);
      expect(polls).toBeLessThanOrEqual(Math.ceil((Date.now() - since) / 1_000) + 1);
    } finally {
      fetched.mockRestore();
      await t?.stop();
      await youtube.close();
    }
  });

  it('an account is erased: the next applicant of the channel is judged anew, the unused code is gone', async () => {
    const mine = testEmail('erase-me');
    const other = testEmail('erase-other');
    const app = apply({ email: mine });
    const also = { at: 7, channelUrl: app.channelUrl, platform: 'twitch' as const, name: 'Інша', channelName: 'Other', email: other };
    files.set(`${P}${APPLY_KEYS.app}${app.id}.json`, { body: JSON.stringify({ ...app, also: [also] }), at: now });
    const { createHash } = await import('node:crypto');
    files.set(`${P}${APPLY_KEYS.mail}${createHash('sha256').update(mine).digest('hex')}`, { body: app.id, at: now });
    const w = work();
    const { bot } = server(w);
    await bot.tick();
    await w.decide({ id: app.id, action: 'approve', by: 'telegram' });
    const asUser: RightsDb = { ...db, tx: db.tx.bind(db), query: (async (sql: string, v?: unknown[]) => (sql.includes('FROM users') ? { rows: [{ email: mine, is_anonymous: false }], rowCount: 1 } : db.query(sql, v))) as RightsDb['query'] };
    const h = createStreamerApplicationsSubjectData(async () => asUser, () => bucket);
    expect(await h.export('u')).toMatchObject([{ email: mine, decision: { state: 'approved' } }]);
    await h.erase('u');
    expect(await invitesOf(app)).toEqual([]);
    expect(decision(app.id)).toBeNull();
    now += 2 * MIN;
    await bot.tick();
    const last = (await calls('editMessageText')).at(-1);
    expect(last?.text).toContain('Other');
    expect(last?.text).toContain('Нова заявка');
    expect(letters).toHaveLength(0);
    expect(JSON.stringify([...files])).not.toContain(mine);
  });
});
