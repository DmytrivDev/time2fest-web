// SPEC-22a P2: the Worker's external origin check (AC-1…AC-5, EC-3, EC-6) with a fake fetch and an in-memory R2.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EdgeEnv, OpsBucket } from '../src/env';
import worker from '../src/index';
import {
  CHECK_TIMEOUT_MS,
  ORIGIN_CHECK_KEY,
  PAGE_REPEAT_MS,
  runOriginCheck,
  type OriginCheckState,
} from '../src/originCheck';

// Built at runtime so the secret scanner never sees a credential-like literal.
const SECRET = 's'.repeat(32); // check-secrets: allow test fake
const TOKEN = ['123456', 't'.repeat(30)].join(':'); // check-secrets: allow test fake
const CHAT = '-100777';
const ORIGIN = 'https://origin.invalid';
const T0 = Date.UTC(2026, 11, 31, 21, 0, 0);
const MIN = 60_000;

function memoryBucket(): OpsBucket & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(key) {
      const v = data.get(key);
      return v === undefined ? null : { text: async () => v };
    },
    async put(key, value) {
      data.set(key, value);
      return {};
    },
  };
}

type Call = { input: string; init: RequestInit };

function setup(opts: { telegram?: boolean; prefix?: string } = {}) {
  const bucket = memoryBucket();
  const env: EdgeEnv = {
    EDGE_ENV: 'rehearsal',
    ORIGIN_URL: ORIGIN,
    T2F_EDGE_SECRET: SECRET,
    ASSETS: { fetch: async () => new Response('static') },
    SITE_BUCKET: bucket,
    R2_PREFIX: opts.prefix ?? 'rehearsal/',
    ...(opts.telegram === false ? {} : { T2F_TELEGRAM_BOT_TOKEN: TOKEN, T2F_TELEGRAM_CHAT_ID: CHAT }),
  };
  let now = T0;
  let originStatus: number | 'throw' = 200;
  let telegramOk = true;
  const calls: Call[] = [];
  const logs: string[] = [];
  const deps = {
    now: () => now,
    log: (l: string) => logs.push(l),
    fetch: async (input: string, init: RequestInit) => {
      calls.push({ input, init });
      if (input.startsWith('https://api.telegram.org/')) {
        if (!telegramOk) throw new Error(`fetch failed for ${input}`);
        return new Response('{"ok":true}', { status: 200 });
      }
      if (originStatus === 'throw') throw new Error(`connect failed ${input}`);
      return new Response('{}', { status: originStatus });
    },
  };
  const state = () => JSON.parse(bucket.data.get(`${env.R2_PREFIX}${ORIGIN_CHECK_KEY}`) ?? 'null') as OriginCheckState | null;
  const telegram = () => calls.filter((c) => c.input.startsWith('https://api.telegram.org/'));
  const texts = () => telegram().map((c) => (JSON.parse(String(c.init.body)) as { text: string }).text);
  /** One cron tick `stepMs` after the previous one. */
  const tick = async (status: number | 'throw', stepMs = MIN) => {
    originStatus = status;
    now += stepMs;
    return runOriginCheck(env, deps);
  };
  return {
    env, bucket, calls, logs, deps, state, telegram, texts, tick,
    setTelegramOk: (v: boolean) => (telegramOk = v),
    now: () => now,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('origin check (SPEC-22a)', () => {
  it('AC-1: GET <ORIGIN>/api/health with the edge secret and an abort signal; state written to <prefix>ops/origin-check.json', async () => {
    const t = setup();
    await t.tick(200);
    const health = t.calls.filter((c) => c.input === `${ORIGIN}/api/health`);
    expect(health).toHaveLength(1);
    expect(health[0]!.init.method).toBe('GET');
    expect(new Headers(health[0]!.init.headers).get('x-t2f-edge')).toBe(SECRET);
    expect(health[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect([...t.bucket.data.keys()]).toEqual(['rehearsal/ops/origin-check.json']);
    expect(t.state()).toMatchObject({ checkedAt: t.now(), ok: true, status: 200, reason: null, failStreak: 0, okStreak: 1, downSince: null, lastPageAt: null });

    await t.tick(503);
    expect(t.state()).toMatchObject({ ok: false, status: 503, reason: 'status', failStreak: 1, okStreak: 0, downSince: t.now() });
    await t.tick('throw');
    expect(t.state()).toMatchObject({ ok: false, status: null, reason: 'network', failStreak: 2 });
  });

  it('AC-1: a health call slower than 5 s is a `timeout` failure', async () => {
    vi.useFakeTimers();
    const t = setup();
    t.deps.fetch = (input: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error(`aborted ${input}`))));
    const run = runOriginCheck(t.env, t.deps);
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    const s = await run;
    expect(s).toMatchObject({ ok: false, reason: 'timeout', failStreak: 1 });
  });

  it('AC-2: 3 failed checks in a row → one page (domain «Край», code, environment, since when); no repeat within 15 min; repeat after', async () => {
    const t = setup();
    await t.tick(502);
    await t.tick(502);
    expect(t.telegram()).toHaveLength(0);
    const firstFail = t.now() - MIN;
    await t.tick(502);
    expect(t.telegram()).toHaveLength(1);
    const [text] = t.texts();
    expect(text).toContain('ТРИВОГА · середовище: репетиція (rehearsal)');
    expect(text).toContain('Домен: Край');
    expect(text).toContain('edge/origin-down');
    expect(text).toContain('status: 502');
    expect(text).toMatch(/Недоступний з: .* за Києвом/);
    expect(t.state()).toMatchObject({ failStreak: 3, downSince: firstFail, lastPageAt: t.now() });
    const tg = t.telegram()[0]!;
    expect(tg.input).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(String(tg.init.body))).toMatchObject({ chat_id: CHAT });

    for (let i = 0; i < 14; i++) await t.tick(502); // minutes 4…17: 14 min after the page
    expect(t.telegram()).toHaveLength(1);
    await t.tick(502); // 15 min after the page
    expect(t.telegram()).toHaveLength(2);
  });

  it('AC-3: after a page, 2 good checks in a row → one recovery message with the downtime; a single good check is not enough', async () => {
    const t = setup();
    for (let i = 0; i < 3; i++) await t.tick(503);
    await t.tick(200);
    await t.tick(503); // flapping: still down, no recovery, no new page (within 15 min)
    expect(t.telegram()).toHaveLength(1);
    await t.tick(200);
    expect(t.telegram()).toHaveLength(1);
    await t.tick(200);
    expect(t.telegram()).toHaveLength(2);
    const recovery = t.texts()[1]!;
    expect(recovery).toContain('ВІДНОВЛЕНО');
    expect(recovery).toContain('Домен: Край');
    expect(recovery).toContain('Простій: 6 хв'); // first failure at T0+1 min, recovery at T0+7 min
    expect(t.state()).toMatchObject({ ok: true, okStreak: 2, downSince: null, lastPageAt: null });
    await t.tick(200);
    expect(t.telegram()).toHaveLength(2);
  });

  it('AC-4: without the Telegram variables only the R2 state is written, nothing throws, nothing is sent', async () => {
    const t = setup({ telegram: false });
    for (let i = 0; i < 5; i++) await expect(t.tick(503)).resolves.toBeTruthy();
    expect(t.telegram()).toHaveLength(0);
    expect(t.state()).toMatchObject({ failStreak: 5, lastPageAt: null });
    expect(t.logs.some((l) => l.includes('telegram not configured'))).toBe(true);
  });

  it('AC-4 / security: the token and the edge secret never reach the logs or the R2 state, even when Telegram throws with the URL', async () => {
    const t = setup();
    t.setTelegramOk(false);
    for (let i = 0; i < 4; i++) await t.tick('throw');
    const visible = [...t.logs, ...t.bucket.data.values()].join('\n');
    expect(visible).not.toContain(TOKEN);
    expect(visible).not.toContain(SECRET);
    expect(visible).not.toContain(ORIGIN);
  });

  it('EC-6: Telegram down → the state is still written and the page is retried on the next check', async () => {
    const t = setup();
    t.setTelegramOk(false);
    for (let i = 0; i < 3; i++) await t.tick(503);
    expect(t.state()).toMatchObject({ failStreak: 3, lastPageAt: null });
    t.setTelegramOk(true);
    await t.tick(503);
    expect(t.telegram()).toHaveLength(2); // the failed attempt, then the retry that got through
    expect(t.state()?.lastPageAt).toBe(t.now());
  });

  it('security S6: the state with lastPageAt is written before the send; a failed R2 put sends nothing (no page spam)', async () => {
    const t = setup();
    for (let i = 0; i < 2; i++) await t.tick(503);
    // At the send the R2 object already records the page.
    let atSend: OriginCheckState | null = null;
    const fetch = t.deps.fetch;
    t.deps.fetch = async (input: string, init: RequestInit) => {
      if (input.startsWith('https://api.telegram.org/')) atSend = t.state();
      return fetch(input, init);
    };
    await t.tick(503);
    expect(t.telegram()).toHaveLength(1);
    expect(atSend).toMatchObject({ failStreak: 3, lastPageAt: t.now() });

    // R2 put broken: every later check (past the 15 min repeat) sends nothing.
    t.bucket.put = async () => {
      throw new Error('r2 down');
    };
    for (let i = 0; i < 5; i++) await t.tick(503, 16 * MIN);
    expect(t.telegram()).toHaveLength(1);
    expect(t.logs.filter((l) => l.includes('not sent (state write failed)')).length).toBeGreaterThan(0);
  });

  it('EC-3: streaks count checks, not minutes — a skipped cron minute gives no false page', async () => {
    const t = setup();
    await t.tick(503);
    await t.tick(503, 5 * MIN); // the cron skipped minutes in between
    expect(t.telegram()).toHaveLength(0);
    expect(t.state()?.failStreak).toBe(2);
    await t.tick(200);
    await t.tick(503);
    await t.tick(503);
    expect(t.telegram()).toHaveLength(0);
  });

  it('skips (no throw, no call) without an origin (prelaunch) or without a valid prefix', async () => {
    const t = setup({ prefix: 'Bad' });
    expect(await runOriginCheck(t.env, t.deps)).toBeNull();
    expect(await runOriginCheck({ ...t.env, ORIGIN_URL: undefined, R2_PREFIX: 'rehearsal/' }, t.deps)).toBeNull();
    expect(t.calls).toHaveLength(0);
    expect(t.bucket.data.size).toBe(0);
  });

  it('everyMs: a fresh check is not repeated, an old one is', async () => {
    const t = setup();
    await t.tick('throw');
    const deps = { ...t.deps, everyMs: 50_000 };
    expect((await runOriginCheck(t.env, deps))!.failStreak).toBe(1);
    expect(t.calls).toHaveLength(1);
    await runOriginCheck(t.env, { ...deps, now: () => t.now() + 50_000 });
    expect(t.calls).toHaveLength(2);
  });

  it('production path: OPS_BUCKET + OPS_R2_PREFIX are used when set', async () => {
    const t = setup();
    const ops = memoryBucket();
    const env: EdgeEnv = { ...t.env, EDGE_ENV: 'production', SITE_BUCKET: undefined, R2_PREFIX: undefined, OPS_BUCKET: ops, OPS_R2_PREFIX: 'production/' };
    await runOriginCheck(env, t.deps);
    expect([...ops.data.keys()]).toEqual(['production/ops/origin-check.json']);
  });

  it('AC-5: the Worker keeps its fetch handler and adds `scheduled`, which hands the check to waitUntil', async () => {
    expect(typeof worker.fetch).toBe('function');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const t = setup();
    const work: Promise<unknown>[] = [];
    worker.scheduled({}, t.env, { waitUntil: (p) => work.push(p) });
    await Promise.all(work);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(t.bucket.data.size).toBe(1);
  });
});
