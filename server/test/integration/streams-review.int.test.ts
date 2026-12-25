/**
 * The stream review on the worktree's test database (SPEC-21b): the owner's taps in Telegram, the admin's decisions, the
 * cloud and API judges and the setting «сам»/«ніч». Fake YouTube and fake Telegram on port 0, a fake judge, a test clock,
 * events of this run; the store is scoped to the ids of the run and never writes the shared settings row.
 */
import type { ReviewOpinion, StreamsDecider, StreamsMode } from '@time2fest/contracts';
import type { Payload } from 'payload';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startFakeTelegram } from '../../../fakes/telegram/server.mjs';
import { startFakeYoutube } from '../../../fakes/youtube/server.mjs';
import { createPayloadStreamsStore } from '../../src/adapters/payloadStreams';
import { createReviewTelegram } from '../../src/adapters/telegramReview';
import { worldCities } from '../../src/adapters/worldCities';
import { payloadOf, reviewDepsOf, streamsReviewOf } from '../../src/container';
import type { LiveEvent } from '../../src/domain/live/moment';
import { liveOf } from '../../src/endpoints/deps';
import type { Deps, LiveWiring } from '../../src/endpoints/types';
import type { StoredCandidate, StreamsStore } from '../../src/live/ports';
import type { ReviewWorker, ReviewWorkerDeps } from '../../src/live/review';
import { applyVerdict, claimQueue, decideByOwner, reviewQueue, streamGaps, type ReviewDeps } from '../../src/live/reviewDecide';
import { callbackData } from '../../src/live/reviewMessages';
import type { AlarmInput } from '../../src/ports';
import { testDeps } from './helpers';
import { apiKeyHeader, makeAdmin, personMark, removeAdmins, rest, serviceMark, sessionCookie } from './payload-rest';

const MIN = 60_000;
const R = Math.random().toString(36).slice(2, 6).padEnd(4, 'x');
const vid = (n: number) => `${R}r${String(n).padStart(6, '0')}`;
const CHAT = '700700700';
const TOKEN = `700:${R}-fake-token`; // check-secrets: allow test fake
const START = Date.UTC(2040 + (Date.now() % 50), 0, 5, 12);

type Row = Record<string, unknown> & { id: number };
type Call = { path: string; text?: string; body?: Record<string, unknown> & { message_id?: number; reply_markup?: { inline_keyboard: { text: string; callback_data?: string; url?: string }[][] } } };
interface Fake {
  url: string;
  close(): Promise<void>;
}
const FIT: ReviewOpinion = { verdict: 'fit', picture: 'frame', shows: 'Площа, люди чекають опівночі', confidence: 0.95 };
const NOT: ReviewOpinion = { verdict: 'not', picture: 'frame', shows: 'Гра', confidence: 0.95 };

describe('stream review', { timeout: 120_000 }, () => {
  let deps: Deps;
  let payload: Payload;
  let live: LiveWiring;
  let youtube: Fake;
  let telegram: Fake;
  let streams: StreamsStore;
  let review: ReviewDeps;
  let now = START;
  let n = 0;
  let mode: StreamsMode = 'review';
  let decider: StreamsDecider = 'self';
  let events: LiveEvent[] = [];
  let scope = new Set<string>();
  const all = new Set<string>();
  const alarms: AlarmInput[] = [];
  const logs: unknown[] = [];

  const control = async (fake: Fake, path: string, body: unknown) =>
    expect((await fetch(`${fake.url}/_control/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })).status).toBe(200);
  const calls = async (method?: string): Promise<Call[]> =>
    ((await (await fetch(`${telegram.url}/_control/calls`)).json()) as { calls: Call[] }).calls.filter((c) => !method || c.path.endsWith(`/${method}`));
  const candidate = async (id: string) => (await streams.candidates({ videoIds: [id] }))[0] as StoredCandidate;
  const eventOf = (id: string) => `evt_${id}`;

  /** A waiting live video of its own event, midnight in `inMin` minutes. */
  async function seed(inMin = 30, extra: Partial<StoredCandidate> = {}): Promise<string> {
    n += 1;
    const videoId = vid(n);
    scope.add(videoId);
    all.add(videoId);
    events.push({ eventId: eventOf(videoId), zoneId: `Z${R}${n}`, moment: now + inMin * MIN, nonMidnight: false, hidden: false });
    const row = {
      videoId,
      channelId: null,
      foundBy: ['search'],
      state: 'proposed',
      reason: null,
      eventId: eventOf(videoId),
      sourceId: null,
      title: `New Year ${n}`,
      channelTitle: 'City TV',
      startedAt: now - 20 * MIN,
      liveBroadcastContent: 'live',
      scheduledStartTime: null,
      embeddable: true,
      privacyStatus: 'public',
      ytFetchedAt: now,
      checkedAt: now,
      stateChangedAt: now,
      stateChangedBy: 'system:streams',
      evidenceUrl: null,
      note: null,
      ...extra,
    } as StoredCandidate;
    await live.store.inTransaction(null, (tx) => streams.saveCandidate(tx, row, 'system:streams', now));
    return videoId;
  }
  const onAir = () => control(youtube, 'videos', { videos: [...scope].map((id) => ({ id, state: 'live', embeddable: true, title: `New Year ${Number(id.slice(5))}` })) });

  function worker(extra: Partial<ReviewWorkerDeps> = {}): ReviewWorker {
    const made = streamsReviewOf(deps, {
      ...review,
      lease: { acquire: async () => true, release: async () => {} } as ReviewWorkerDeps['lease'],
      adminUrl: 'https://admin.example.test/admin?tab=live',
      telegram: { api: createReviewTelegram({ apiBase: telegram.url, token: TOKEN, log: deps.log }), chatId: CHAT },
      wall: () => now,
      sleep: async (ms) => void (now += ms),
      ...extra,
    });
    if (!made) throw new Error('no worker');
    return made;
  }
  const tap = (videoId: string, choice: 'yes' | 'no' | 'undo', who: { from?: string; chat?: string; type?: string; message?: number } = {}) =>
    control(telegram, 'updates', {
      updates: [
        {
          callback_query: {
            id: `cb${Math.random()}`,
            from: { id: Number(who.from ?? CHAT) },
            message: { message_id: who.message ?? 1, chat: { id: Number(who.chat ?? CHAT), type: who.type ?? 'private' } },
            data: callbackData(choice, videoId, eventOf(videoId)),
          },
        },
      ],
    });
  const journalOf = async (id: string) =>
    ((await payload.find({ collection: 'audit-log', sort: '-id', limit: 60, overrideAccess: true, depth: 0 })).docs as unknown as Row[])
      .filter((r) => JSON.stringify(r).includes(id))
      .reverse()
      .map((r) => r.actor as { kind: string; label: string });
  /** The cloud agent's part: takes the queue and answers. */
  async function judged(id: string, opinion: ReviewOpinion) {
    const { items } = await claimQueue(review, 'agent:1');
    expect(items.map((i) => i.videoId)).toContain(id);
    return applyVerdict(review, { videoId: id, opinion, holder: 'agent:1' });
  }

  beforeAll(async () => {
    youtube = (await startFakeYoutube({ port: 0 })) as Fake;
    telegram = await startFakeTelegram({ port: 0, token: TOKEN });
    const log = { info: (...a: unknown[]) => void logs.push(a), warn: (...a: unknown[]) => void logs.push(a), error: (...a: unknown[]) => void logs.push(a) };
    deps = testDeps({ log }, { T2F_YOUTUBE_BASE_URL: youtube.url });
    payload = await payloadOf(deps)();
    live = liveOf(deps);
    const real = createPayloadStreamsStore({ payload: payloadOf(deps), clock: { now: () => now } });
    streams = {
      ...real,
      mode: async () => mode,
      decider: async () => decider,
      candidates: async (filter, tx) => (await real.candidates(filter, tx)).filter((c) => scope.has(c.videoId)),
    };
    const clock = { now: () => now };
    review = { ...reviewDepsOf(deps), streams, clock, events: { events: async () => events } as ReviewDeps['events'], alarm: { raise: (a) => void alarms.push(a) } as ReviewDeps['alarm'], places: async () => new Map(events.map((e) => [e.eventId, { city: 'Дакар', country: 'Сенегал', iso: 'SN', midnightUtc: e.moment }])) };
  });

  beforeEach(async () => {
    now += 24 * 60 * MIN;
    scope = new Set();
    events = [];
    mode = 'review';
    decider = 'self';
    alarms.length = 0;
    await control(youtube, 'reset', {});
    await control(telegram, 'reset', {});
  });

  afterAll(async () => {
    const ids = [...all];
    if (payload && ids.length) {
      await payload.delete({ collection: 'stream-sources' as never, where: { videoId: { in: ids } }, overrideAccess: true });
      await payload.delete({ collection: 'stream-candidates' as never, where: { videoId: { in: ids } }, overrideAccess: true });
    }
    if (payload) await payload.delete({ collection: 'live-quota', where: { day: { like: `${new Date(START).getUTCFullYear()}-` } }, overrideAccess: true });
    await youtube?.close();
    await telegram?.close();
  });

  it('asks once with place, title, link and buttons; one tap publishes, the message shows it, undo takes it off', async () => {
    const id = await seed();
    await onAir();
    const w = worker();
    expect((await w.tick()).sent).toBe(1);
    expect((await w.tick()).sent).toBe(0);
    const [asked] = await calls('sendMessage');
    expect(asked?.text).toContain('🇸🇳 Дакар, Сенегал');
    expect(asked?.text).toContain('До півночі там 30 хв');
    expect(asked?.text).toContain('City TV · в ефірі 20 хв');
    expect(asked?.text).toContain(`https://www.youtube.com/watch?v=${id}`);
    expect(asked?.text).not.toContain('—');
    const keys = asked?.body?.reply_markup?.inline_keyboard.flat() ?? [];
    expect(keys.map((k) => k.text)).toEqual(['✅ На сайт', '✖️ Ні', 'Відкрити в адмінці']);
    expect(keys[2]?.url).toBe(`https://admin.example.test/admin?tab=live&video=${id}`);
    for (const k of keys) expect(Buffer.byteLength(k.callback_data ?? '')).toBeLessThanOrEqual(64);

    await tap(id, 'yes');
    expect(await w.poll()).toBe(1);
    expect((await candidate(id)).state).toBe('approved');
    const [edited] = await calls('editMessageText');
    expect(edited?.text).toContain('✅ На сайті');
    expect(edited?.body?.reply_markup?.inline_keyboard[0]?.map((k) => k.text)).toEqual(['Скасувати']);
    expect((await journalOf(id)).at(-1)).toMatchObject({ kind: 'owner', label: 'telegram' });

    const before = (await journalOf(id)).length;
    await tap(id, 'yes');
    await w.poll();
    expect((await candidate(id)).state).toBe('approved');
    expect((await journalOf(id)).length).toBe(before);

    await tap(id, 'undo');
    await w.poll();
    expect((await candidate(id)).state).toBe('proposed');
    expect((await candidate(id)).sourceId).toBeNull();
  });

  it('a foreign user, a foreign chat and a group are ignored without an answer; a group has no buttons', async () => {
    const id = await seed();
    await onAir();
    const w = worker();
    await tap(id, 'yes', { from: '5' });
    await tap(id, 'yes', { chat: '5' });
    await tap(id, 'yes', { type: 'group' });
    expect(await w.poll()).toBe(0);
    expect((await candidate(id)).state).toBe('proposed');
    expect(await calls('answerCallbackQuery')).toHaveLength(0);

    const group = worker({ telegram: { api: createReviewTelegram({ apiBase: telegram.url, token: TOKEN, log: deps.log }), chatId: '-100700' } });
    await group.tick();
    const [m] = await calls('sendMessage');
    expect(m?.body?.reply_markup?.inline_keyboard.flat().map((k) => k.text)).toEqual(['Відкрити в адмінці']);
    await tap(id, 'yes', { from: '-100700', chat: '-100700' });
    expect(await group.poll()).toBe(0);
  });

  it('old and broken taps are safe: another event, a finished stream, a midnight long past, «Ні» after «На сайт»', async () => {
    const [moved, ended, late, taken] = [await seed(), await seed(), await seed(), await seed()];
    await control(youtube, 'videos', { videos: [{ id: ended, state: 'ended' }, { id: late, state: 'live', embeddable: true }, { id: taken, state: 'live', embeddable: true }] });
    const owner = { kind: 'owner', id: '1', label: 'owner' } as const;
    const decide = (videoId: string, choice: 'yes' | 'no' | 'undo', eventId = eventOf(videoId)) => decideByOwner(review, { videoId, eventId, choice, actor: owner });
    expect(await decide(moved, 'yes', 'evt_other')).toEqual({ ok: false, refusal: 'changed' });
    expect(await decide(vid(999_999), 'yes')).toEqual({ ok: false, refusal: 'not-found' });
    expect(await decide(ended, 'yes')).toEqual({ ok: false, refusal: 'ended' });
    expect(await decide(taken, 'yes')).toEqual({ ok: true, state: 'approved' });
    expect(await decide(taken, 'no')).toEqual({ ok: true, state: 'approved' });
    now += 10 * 60 * MIN;
    expect(await decide(late, 'yes')).toEqual({ ok: false, refusal: 'late' });
    expect(await decide(late, 'no')).toEqual({ ok: true, state: 'rejected' });
    expect(await decide(late, 'undo')).toEqual({ ok: true, state: 'proposed' });
  });

  it('nearest midnight first, ≤ 1 message per 3 s; more than 8 go as one message', async () => {
    const far = await seed(50);
    const near = await seed(10);
    await onAir();
    const t = now;
    await worker().tick();
    const sent = await calls('sendMessage');
    expect(sent.map((c) => [far, near].findIndex((id) => c.text?.includes(id)))).toEqual([1, 0]);
    expect(now - t).toBeGreaterThanOrEqual(3_000);

    await control(telegram, 'reset', {});
    for (let i = 0; i < 9; i++) await seed(20 + i);
    await onAir();
    await worker().tick();
    const grouped = await calls('sendMessage');
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.text).toContain('Чекають твого рішення: 9');
  });

  it('the cloud agent is woken once for a batch; a verdict is edited into the question; «сам» never publishes', async () => {
    const id = await seed(40);
    await onAir();
    let fired = 0;
    const w = worker({ cloud: async () => ((fired += 1), { ok: true }) });
    await w.tick();
    expect([fired, (await calls('sendMessage')).length]).toEqual([0, 0]);
    now += MIN;
    await w.tick();
    expect(fired).toBe(1);
    now += 2.5 * MIN;
    await w.tick();
    expect(fired).toBe(1);
    expect(await calls('sendMessage')).toHaveLength(1);

    expect(await judged(id, FIT)).toBe('recorded');
    expect((await candidate(id)).state).toBe('proposed');
    await w.tick();
    expect((await calls('editMessageText')).at(-1)?.text).toContain('Claude: підходить, 95 % - Площа');
    const q = await reviewQueue(review, 'cloud');
    expect(q.waiting).toMatchObject([{ videoId: id, place: 'Дакар, Сенегал', countryIso: 'SN', opinion: FIT }]);
  });

  it('a cloud that does not start: nothing waits for it, the third failure in a row pages', async () => {
    await seed(15);
    await onAir();
    const w = worker({ cloud: async () => ({ ok: false, status: 401 }) });
    await w.tick();
    expect(await calls('sendMessage')).toHaveLength(1);
    for (let i = 0; i < 3; i++) {
      now += 11 * MIN;
      events.forEach((e) => (e.moment = now + 15 * MIN));
      await w.tick();
    }
    expect(alarms.map((a) => a.code).filter((c) => c.startsWith('live/review'))).toEqual(['live/review-fire-failed', 'live/review-fire-failed', 'live/review-judge-down']);
  });

  it('a verdict counts only from the holder of a live claim', async () => {
    const id = await seed();
    decider = 'night';
    expect(await applyVerdict(review, { videoId: id, opinion: FIT, holder: 'agent:1' })).toBe('not-claimed');
    await claimQueue(review, 'agent:1');
    expect((await claimQueue(review, 'agent:2')).items).toEqual([]);
    expect(await applyVerdict(review, { videoId: id, opinion: FIT, holder: 'agent:2' })).toBe('not-claimed');
    now += 7 * MIN;
    expect(await applyVerdict(review, { videoId: id, opinion: FIT, holder: 'agent:1' })).toBe('not-claimed');
    expect((await candidate(id)).state).toBe('proposed');
  });

  it('«ніч»: a sure frame goes on the site and is told silently; a cover or a doubt is asked; a sure «no» is rejected', async () => {
    decider = 'night';
    const [fit, cover, unsure, no] = [await seed(), await seed(), await seed(), await seed()];
    await onAir();
    const { items } = await claimQueue(review, 'agent:1');
    expect(items).toHaveLength(4);
    const say = (videoId: string, opinion: ReviewOpinion) => applyVerdict(review, { videoId, opinion, holder: 'agent:1' });
    expect(await say(fit, FIT)).toBe('published');
    expect(await say(cover, { ...FIT, picture: 'cover' })).toBe('recorded');
    expect(await say(unsure, { ...FIT, confidence: 0.6 })).toBe('recorded');
    expect(await say(no, NOT)).toBe('rejected');
    expect((await candidate(fit)).state).toBe('approved');
    expect(await candidate(no)).toMatchObject({ state: 'rejected', reason: 'claude' });
    expect((await journalOf(fit)).at(-1)).toMatchObject({ kind: 'system', label: 'Claude' });

    const w = worker();
    await w.tick();
    const sent = await calls('sendMessage');
    expect(sent).toHaveLength(4);
    const about = (id: string) => sent.find((c) => c.text?.includes(id));
    expect(about(fit)?.text).toContain('поставив Claude');
    expect(about(fit)?.body?.disable_notification).toBe(true);
    expect(about(cover)?.text).toContain('обкладинка');
    expect(about(no)?.body?.reply_markup?.inline_keyboard[0]?.[0]?.text).toBe('Все одно на сайт');

    await tap(fit, 'undo');
    await tap(no, 'yes');
    expect(await w.poll()).toBe(2);
    expect((await candidate(fit)).state).toBe('proposed');
    expect((await candidate(no)).state).toBe('approved');
  });

  it('«ніч»: a later look that clearly refuses takes the video off and tells the owner', async () => {
    decider = 'night';
    const id = await seed(30);
    await onAir();
    expect(await judged(id, FIT)).toBe('published');
    const w = worker();
    await w.tick();
    expect((await claimQueue(review, 'agent:1')).items).toEqual([]);
    now += 11 * MIN;
    expect(await judged(id, NOT)).toBe('removed');
    expect(await candidate(id)).toMatchObject({ state: 'rejected', reason: 'claude', sourceId: null });
    await w.tick();
    expect((await calls('sendMessage')).at(-1)?.text).toContain('Claude зняв із сайту');
  });

  it('the mode «стоп»: nothing is judged, asked or published', async () => {
    decider = 'night';
    const id = await seed();
    await onAir();
    await claimQueue(review, 'agent:1');
    mode = 'off';
    expect(await applyVerdict(review, { videoId: id, opinion: FIT, holder: 'agent:1' })).toBe('recorded');
    now += 7 * MIN;
    let fired = 0;
    await worker({ cloud: async () => ((fired += 1), { ok: true }) }).tick();
    expect([fired, (await calls()).length, (await claimQueue(review, 'agent:1')).items.length]).toEqual([0, 0, 0]);
    expect((await candidate(id)).state).toBe('proposed');
  });

  it('the API reserve: judges within the daily ceiling, a refusal leaves the question to the owner', async () => {
    decider = 'night';
    const [a, b] = [await seed(20), await seed(25)];
    await onAir();
    const seen: string[] = [];
    const api = {
      judge: async (item: { videoId: string }) => (seen.push(item.videoId), item.videoId === a ? FIT : null),
      picture: async () => new Uint8Array([0xff, 0xd8, 0xff]),
      dailyCalls: 2,
    };
    const w = worker({ api });
    await w.tick();
    expect(seen.sort()).toEqual([a, b].sort());
    expect((await candidate(a)).state).toBe('approved');
    expect((await candidate(b)).state).toBe('proposed');
    now += 2 * MIN;
    await w.tick();
    expect(seen).toHaveLength(2);
    expect(alarms.map((x) => x.code)).toContain('live/review-calls-spent');
    expect((await calls('sendMessage')).some((c) => c.text?.includes(b))).toBe(true);
  });

  it('a taken place: not asked about, Claude’s yes waits, the owner’s yes goes in for the stranger there and says so', async () => {
    decider = 'night';
    const first = await seed(30);
    const eventId = eventOf(first);
    const more: string[] = [];
    for (let i = 0; i < 2; i++) more.push(await seed(30, { eventId }));
    await onAir();
    const owner = { kind: 'owner', id: '1', label: 'owner' } as const;
    await claimQueue(review, 'agent:1');
    expect(await decideByOwner(review, { videoId: first, eventId, choice: 'yes', actor: owner })).toEqual({ ok: true, state: 'approved' });
    expect(await applyVerdict(review, { videoId: more[1] as string, opinion: FIT, holder: 'agent:1' })).toBe('recorded');
    now += 5 * MIN;
    await worker().tick();
    expect(await calls('sendMessage')).toHaveLength(0);
    const title = `New Year ${n - 2}`;
    expect(await decideByOwner(review, { videoId: more[0] as string, eventId, choice: 'yes', actor: owner })).toEqual({ ok: true, state: 'approved', replaced: title });
    expect(await candidate(first)).toMatchObject({ state: 'proposed', sourceId: null });
    expect((await reviewQueue(review, 'none')).decided[0]).toMatchObject({ videoId: more[0], replaced: title });
  });

  it('the city Claude saw fills a missing one of the same country only', async () => {
    const cities = worldCities();
    const review2 = { ...review, cities };
    const [seville, wrong, named] = [await seed(30), await seed(31), await seed(32, { title: 'Nochevieja Barcelona' })];
    for (const e of events) e.country = 'ES';
    await claimQueue(review2, 'agent:1');
    for (const [videoId, city] of [[seville, 'Seville'], [wrong, 'Lyon'], [named, 'Seville']] as const) await applyVerdict(review2, { videoId, city, opinion: { ...FIT, verdict: 'unsure' }, holder: 'agent:1' });
    expect((await candidate(seville)).city?.key).toBe('es:seville');
    expect((await candidate(wrong)).city ?? null).toBeNull();
    expect((await candidate(named)).city ?? null).toBeNull();
    const card = (await reviewQueue(review2, 'none')).waiting.find((c) => c.videoId === seville);
    expect(card?.place).toBe(`${cities?.byKey('es:seville')?.name.uk}, Сенегал`);
    expect(card?.eventId).toBe(eventOf(seville));
  });

  it('gaps: an event without a celebration is listed with its waiting videos, a published one is not', async () => {
    const [open, done] = [await seed(30), await seed(40)];
    await onAir();
    await decideByOwner(review, { videoId: done, eventId: eventOf(done), choice: 'yes', actor: { kind: 'owner', id: '1', label: 'owner' } });
    const gaps = await streamGaps(review, 1);
    expect(gaps.items).toMatchObject([{ eventId: eventOf(open), city: 'Дакар', iso: 'SN', waiting: 1, reserveOnly: false }]);
    expect(gaps.total).toBe(1);
  });

  it('addresses: the queue and the taps are the owner’s, the judge’s three are the agent’s and publish nothing', async () => {
    const [OWNER, AGENT, PASSWORD] = ['streams-review-owner@example.com', 'streams-review-agent@example.com', 'streams-review-password-0001']; // check-secrets: allow test fake
    try {
      await makeAdmin(payload, OWNER, PASSWORD, 'owner');
      const owner = { cookie: await sessionCookie(payload, OWNER, PASSWORD), ...personMark() };
      const id = await makeAdmin(payload, AGENT, PASSWORD, 'stream-agent');
      const { key } = (await (await rest('POST', `/admins/${id}/issue-key`, { headers: owner })).json()) as { key: string };
      const agent = { ...apiKeyHeader(key), ...serviceMark() };
      const tapBody = { videoId: vid(999_999), eventId: 'evt_none', choice: 'yes' };
      const verdict = { videoId: vid(999_999), ...FIT };
      const status = async (method: string, path: string, headers: Record<string, string>, body?: unknown) => (await rest(method as 'GET', path, { headers, ...(body ? { body } : {}) })).status;
      expect(await status('GET', '/streams/queue', owner)).toBe(200);
      expect(await status('POST', '/streams/decide', owner, tapBody)).toBe(404);
      expect(await status('POST', '/streams/decide', owner, { ...tapBody, reason: 'x' })).toBe(400);
      for (const [method, path, body] of [['GET', '/streams/queue'], ['POST', '/streams/decide', tapBody], ['POST', '/streams/decider', { decider: 'night' }]] as const) expect(await status(method, path, agent, body)).toBe(403);
      expect(await status('GET', '/stream-agent/review-queue', agent)).toBe(200);
      expect(await status('GET', '/stream-agent/gaps?hours=3', agent)).toBe(200);
      expect(await status('GET', '/stream-agent/gaps?hours=x', agent)).toBe(400);
      expect(await status('POST', '/stream-agent/verdict', agent, verdict)).toBe(409);
      expect(await status('POST', '/stream-agent/verdict', agent, { ...verdict, state: 'approved' })).toBe(400);
      for (const [method, path, body] of [['GET', '/stream-agent/review-queue'], ['GET', '/stream-agent/gaps'], ['POST', '/stream-agent/verdict', verdict]] as const) expect(await status(method, path, owner, body)).toBe(403);
    } finally {
      await removeAdmins(payload, [OWNER, AGENT]);
    }
  });

  it('no token, title or video id in any log line or alarm', () => {
    const text = JSON.stringify([logs, alarms]);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(`${R}r0`);
    expect(text).not.toContain('City TV');
  });
});
