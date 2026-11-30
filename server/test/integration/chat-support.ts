/**
 * SPEC-15 P5 helpers: an in-process dispatcher (auth harness) whose catalog, site switches, moderation verdict,
 * realtime publisher, internal events and logger are test seams. Channel events and internal events are recorded,
 * not delivered; the realtime fake settles every publish at once (so `published_at` is written). Used by
 * `chat-send`, `chat-idempotency` and `chat-send-faults`.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { DEFAULT_SWITCHES } from '../../src/domain/site/switches';
import { expect } from 'vitest';
import type { RealtimeEnvelope, SiteSwitches } from '@time2fest/contracts';
import type { StoredCatalog } from '../../src/catalog/ports';
import { DEFAULT_CHAT_MODERATION, type ChatModerationSettings } from '../../src/domain/chat/moderationSettings';
import { chatOf } from '../../src/endpoints/deps';
import type { Outcome } from '../../src/domain/moderation/verdict';
import { nickKey } from '../../src/domain/rights/nick';
import type { Logger } from '../../src/ports';
import type { PublishOptions } from '../../src/realtime/ports';
import { buildAuthHarness, CookieJar, freshIp, writeProbe, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';

export const CHAT_ISOS = ['UA', 'PL', 'DE', 'FR', 'IT', 'ES'];

export interface Published {
  classKey: string;
  key: string | undefined;
  envelope: RealtimeEnvelope;
}

export interface ChatHarness {
  h: AuthHarness;
  pool: pg.Pool;
  redis: ReturnType<typeof ownRedis>;
  published: Published[];
  internal: { topic: string; payload: unknown }[];
  verdicts: { kind: string; text: string }[];
  logs: Record<string, unknown>[];
  /** What the fake verdict answers. */
  setVerdict(o: Outcome): void;
  /**
   * SPEC-16: the fake verdict awaits `wait()` before answering (AI latency, a slow or hung AI); `null` = answer at once.
   * The answer is the outcome set when the wait ends.
   */
  setVerdictWait(wait: (() => Promise<void>) | null): void;
  /**
   * SPEC-16: the chat moderation settings the services read. The harness default holds new authors in NO room, so the
   * SPEC-15 suites keep the trusted path (verdict before insert); hold suites set `holdNewAuthorsRooms: ['world']`.
   */
  setChatModeration(patch: Partial<ChatModerationSettings>): void;
  /**
   * SPEC-16 P5: whether the moderation task counts as `fallback` for the chat (fallback slow mode, filter-only holds).
   * The harness has no AI provider configured (its layer would say `fallback`), so the default is `false`.
   */
  setAiFallback(on: boolean): void;
  setSwitches(patch: Partial<SiteSwitches>): void;
  /** Moves the frozen server clock forward. */
  advance(ms: number): Promise<number>;
  now(): number;
  close(): Promise<void>;
}

export interface Person {
  jar: CookieJar;
  ip: string;
  subject: string;
  nick: string;
}

const T0 = Date.parse('2026-12-31T20:00:00Z');

/**
 * `vars`: env vars set on the harness deps BEFORE the chat services are built (the build parses `T2F_CHAT_CONFIG`
 * once, so a test that sets it after `buildChatHarness` would be too late).
 */
export async function buildChatHarness(opts: { vars?: Record<string, string> } = {}): Promise<ChatHarness> {
  const redis = ownRedis();
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 4 });
  const published: Published[] = [];
  const internal: { topic: string; payload: unknown }[] = [];
  const verdicts: { kind: string; text: string }[] = [];
  const logs: Record<string, unknown>[] = [];
  let verdict: Outcome = 'allow';
  let verdictWait: (() => Promise<void>) | null = null;
  let chatModeration: ChatModerationSettings = { ...DEFAULT_CHAT_MODERATION, holdNewAuthorsRooms: [] };
  let switches: SiteSwitches = { ...DEFAULT_SWITCHES, chatRooms: {} };
  const stored: StoredCatalog = {
    season: { id: '1', key: 'chat-p5', generatedAt: '2026-11-01T00:00:00Z', tzdbVersion: '2026f' },
    zones: [],
    countries: CHAT_ISOS.map((iso) => ({ iso, illustrationId: `ill-${iso}` })),
    cities: [],
    events: [],
    traditions: [],
  };
  const record =
    (level: string) =>
    (fields: Record<string, unknown>): void => {
      logs.push({ level, ...fields });
    };
  const log: Logger = { info: record('info'), warn: record('warn'), error: record('error') };

  const h = await buildAuthHarness(redis, (deps) => {
    deps.log = log;
    Object.assign(deps.env.vars as Record<string, unknown>, opts.vars ?? {});
    deps.catalogStore = { ...deps.catalogStore!, read: async () => stored };
    const store = deps.site!.store;
    deps.site = {
      ...deps.site!,
      store: Object.assign(Object.create(store) as typeof store, { read: async () => ({ ...(await store.read()), switches }) }),
    };
    deps.moderation = {
      ...deps.moderation!,
      verdict: {
        verdict: async (input) => {
          verdicts.push({ kind: input.kind, text: input.text });
          if (verdictWait !== null) await verdictWait();
          return { outcome: verdict, source: 'primary' };
        },
        recheck: async () => ({ outcome: verdict, source: 'primary' }),
      },
    };
    deps.realtime = {
      ...deps.realtime!,
      publisher: {
        async publish(classKey: string, key: string | undefined, envelope: RealtimeEnvelope, opts?: PublishOptions) {
          published.push({ classKey, key, envelope });
          queueMicrotask(() => opts?.onSettled?.('ok'));
          return { status: 'queued' as const };
        },
      },
    };
    deps.events = {
      ...deps.events!,
      publisher: {
        async publish(_tx, topic, payload) {
          internal.push({ topic, payload });
          return { version: internal.length };
        },
      },
    };
  });
  chatOf(h.deps).moderationSettings = { read: async () => chatModeration };
  let aiFallback = false;
  chatOf(h.deps).ai.override(() => aiFallback);
  let at = T0;
  const setClock = async (t: number) => expect((await h.call('/api/_test/clock', { body: { at: t, frozen: true } })).status).toBe(200);
  await setClock(at);

  return {
    h,
    pool,
    redis,
    published,
    internal,
    verdicts,
    logs,
    setVerdict: (o) => {
      verdict = o;
    },
    setVerdictWait: (wait) => {
      verdictWait = wait;
    },
    setChatModeration: (patch) => {
      chatModeration = { ...chatModeration, ...patch };
    },
    setAiFallback: (on) => {
      aiFallback = on;
    },
    setSwitches: (patch) => {
      switches = { ...switches, ...patch };
    },
    async advance(ms) {
      at += ms;
      await setClock(at);
      return at;
    },
    now: () => at,
    async close() {
      await h.call('/api/_test/clock', { body: { at: Date.now(), speed: 1, frozen: false } });
      await redis.deleteByPrefix('chat:');
      await redis.deleteByPrefix('idem:chat-send:');
      await redis.deleteByPrefix('auth:rl:');
      await redis.close();
    },
  };
}

let seq = 0;

/** A guest with a nick (profile row written directly) and its cookies. */
export async function chatGuest(c: ChatHarness, label: string, made: string[]): Promise<Person> {
  const jar = new CookieJar();
  const ip = freshIp();
  const res = await writeProbe(c.h, { jar, ip });
  expect(res.status).toBe(200);
  const subject = ((await res.json()) as { value: { subject: string } }).value.subject;
  made.push(subject);
  const nick = `${label}${randomBytes(3).toString('hex')}${(seq += 1)}`.slice(0, 20);
  await setNick(c, subject, nick);
  return { jar, ip, subject, nick };
}

export async function setNick(c: ChatHarness, subject: string, nick: string): Promise<void> {
  await c.pool.query(
    `INSERT INTO profiles (subject_id, nick, nick_key, flag_code, settings, schedule, updated_at)
     VALUES ($1, $2, $3, 'PL', '{}'::jsonb, '{}'::text[], now())
     ON CONFLICT (subject_id) DO UPDATE SET nick = EXCLUDED.nick, nick_key = EXCLUDED.nick_key, flag_code = EXCLUDED.flag_code`,
    [subject, nick, nickKey(nick)],
  );
}

let client = 0;
export const clientId = (): string => `cid-${randomBytes(4).toString('hex')}-${(client += 1)}`;

export interface SendAnswer {
  status: number;
  ok: boolean;
  value?: Record<string, unknown> & { id: string; text?: string; moderation: string; author?: Record<string, unknown> };
  error?: { code: string; reason?: string; retryAfterMs?: number; message?: string };
}

export async function send(
  c: ChatHarness,
  p: { jar: CookieJar; ip?: string } | null,
  body: Record<string, unknown>,
): Promise<SendAnswer> {
  const jar = p?.jar ?? new CookieJar();
  const res = await c.h.call('/api/chat/send', { body: { clientId: clientId(), ...body }, jar, ...(p?.ip ? { ip: p.ip } : {}) });
  const json = (await res.json()) as Omit<SendAnswer, 'status'>;
  return { status: res.status, ...json };
}

/** Channel events that carry the message id. */
export const eventsOf = (c: ChatHarness, id: string): Published[] => c.published.filter((e) => JSON.stringify(e.envelope).includes(id));

/** Deletes everything the subjects left. */
export async function cleanSubjects(c: ChatHarness, made: string[], started: Date): Promise<void> {
  await c.pool.query('DELETE FROM chat_reactions WHERE subject_id = ANY($1::text[])', [made]);
  await c.pool.query('DELETE FROM chat_queue WHERE message_id IN (SELECT id FROM chat_messages WHERE subject_id = ANY($1::text[]))', [made]);
  await c.pool.query('DELETE FROM chat_messages WHERE subject_id = ANY($1::text[])', [made]);
  await c.pool.query('DELETE FROM author_ids WHERE subject_id = ANY($1::text[])', [made]);
  await c.pool.query('DELETE FROM profiles WHERE subject_id = ANY($1::text[])', [made]);
  await c.pool.query('DELETE FROM bans WHERE subject_id = ANY($1::text[])', [made]);
  await c.pool.query('DELETE FROM users WHERE created_at >= $1', [started]);
}
