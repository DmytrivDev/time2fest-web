/**
 * SPEC-22b: the fallback mail channel over the Cloudflare Email Sending REST API (`adapters/cloudflareMail.ts`)
 * against a fake HTTP server on 127.0.0.1 — message parity with the primary, error mapping, failover from the primary
 * (quota, timeout, crash), both channels down, no second code, no address / token / response text in logs; the
 * fallback choice (`adapters/mailFallback.ts`), the `test` env guard and the smoke command.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildCloudflarePayload, cloudflareErrorOf, createCloudflareMailTransport } from '../../src/adapters/cloudflareMail';
import { CLOUDFLARE_DAILY_LIMIT, fallbackDailyCeiling, mailFallbackTransport } from '../../src/adapters/mailFallback';
import { runMailFallbackSmoke, toArg } from '../../src/cli/mailFallbackSmoke';
import { classifyMailError } from '../../src/domain/mail/classify';
import type { MailMessage, MailTransportResult } from '../../src/mail/ports';
import { createMailQueue, type ClosableMailTransport, type QueuedMailTransport } from '../../src/mail/queue';
import { createMailService, MAIL_FALLBACK, MAIL_PRIMARY, mailBrokenKey } from '../../src/mail/service';
import { signInCodeMail } from '../../src/mail/templates/signInCode';
import { loadEnv } from '../../src/platform/env';
import { envRegistry } from '../../src/registries/env';

const TOKEN = 'cf-fake-token-0123456789abcdef'; // check-secrets: allow test fake
const ACCOUNT = '0123456789abcdef0123456789abcdef';
const TO = 'person-7f3a@example.test';
const ERROR_TEXT = 'email.sending.error.secret-detail-for-person-7f3a';

interface Got {
  path: string;
  auth: string | undefined;
  body: Record<string, unknown>;
}
type Reply = { status: number; body: unknown } | 'hang';

let server: http.Server;
let base = '';
let got: Got[] = [];
let reply: Reply = { status: 200, body: { success: true, errors: [], messages: [], result: { delivered: [TO], queued: [] } } };
const ok200 = (): Reply => ({ status: 200, body: { success: true, errors: [], messages: [], result: { delivered: [TO], queued: [] } } });
const fail = (status: number, code: number, message = ERROR_TEXT): Reply => ({
  status,
  body: { success: false, errors: [{ code, message }], messages: [], result: null },
});

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString('utf8')));
    req.on('end', () => {
      got.push({ path: req.url ?? '', auth: req.headers.authorization, body: JSON.parse(raw || '{}') as Record<string, unknown> });
      if (reply === 'hang') return; // never answers: the client's timeout decides
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/client/v4`;
});
afterEach(() => {
  got = [];
  reply = ok200();
  for (const t of open) t.close();
  open = [];
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

let open: QueuedMailTransport[] = [];
const lines: Record<string, unknown>[] = [];
const log = { info: (f: Record<string, unknown>) => void lines.push(f), warn: (f: Record<string, unknown>) => void lines.push(f), error: (f: Record<string, unknown>) => void lines.push(f) };

const cf = (timeoutMs?: number) =>
  createCloudflareMailTransport({ accountId: ACCOUNT, token: TOKEN, replyTo: 'support@time2fest.com', baseUrl: base, ...(timeoutMs ? { timeoutMs } : {}) });
const queued = (t: ClosableMailTransport, provider: string, attemptTimeoutMs?: number) => {
  const q = createMailQueue(t, { provider, log, ...(attemptTimeoutMs ? { attemptTimeoutMs } : {}) });
  open.push(q);
  return q;
};

const codeMail = (to = TO): MailMessage => signInCodeMail({ code: '482913', id: 'mail-id-1', from: 'Time2Fest <code@mail.time2fest.com>', to });
const otherMail: MailMessage = {
  id: 'mail-id-2',
  to: TO,
  subject: 'Подарунок',
  text: 'text body',
  html: '<p>html body</p>',
  class: 'other',
  headers: {
    From: 'Time2Fest <code@mail.time2fest.com>',
    'Message-ID': '<mail-id-2@mail.time2fest.com>',
    'List-Unsubscribe': '<https://time2fest.com/u/abc>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  },
};

/** A primary transport with a fixed behaviour and a call counter. */
function primaryOf(kind: 'quota' | 'hang' | 'crash' | 'recipient' | 'ok'): ClosableMailTransport & { calls: number } {
  const t = {
    calls: 0,
    send(): Promise<MailTransportResult> {
      t.calls += 1;
      if (kind === 'hang') return new Promise(() => {});
      if (kind === 'crash') return Promise.reject(new Error('boom'));
      if (kind === 'quota') return Promise.resolve({ ok: false, err: { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO', response: '550 daily quota exceeded' } });
      if (kind === 'recipient') return Promise.resolve({ ok: false, err: { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO', response: '550 no such user' } });
      return Promise.resolve({ ok: true });
    },
    close() {},
  };
  return t;
}

const memStore = () => {
  const m = new Map<string, string>();
  return {
    m,
    async incrWindow(k: string) {
      const n = Number(m.get(k) ?? 0) + 1;
      m.set(k, String(n));
      return { count: n, ttlMs: 1000 };
    },
    async decrIfPresent() {},
    async setIfAbsent(k: string, v: string) {
      if (m.has(k)) return false;
      m.set(k, v);
      return true;
    },
    async get(k: string) {
      return m.get(k) ?? null;
    },
    async set(k: string, v: string) {
      m.set(k, v);
    },
    async del(k: string) {
      m.delete(k);
    },
    async deleteByPrefix() {
      return 0;
    },
  };
};

const serviceOf = (primary: ClosableMailTransport, attemptTimeoutMs?: number) => {
  const store = memStore();
  const alarms: string[] = [];
  const svc = createMailService({
    primary: queued(primary, MAIL_PRIMARY, attemptTimeoutMs),
    fallback: queued(cf(), MAIL_FALLBACK),
    store,
    alarm: { raise: (a) => void alarms.push(a.code) },
    clock: { now: () => Date.UTC(2026, 11, 31, 12) },
    ceilings: { primary: 1000, fallback: 1000 },
    log,
  });
  return { svc, store, alarms };
};

describe('Cloudflare mail adapter: request (docs: email-service/api/send-emails/rest-api)', () => {
  it('POST /accounts/{id}/email/sending/send with the bearer token and the same message as the primary', async () => {
    expect(await cf().send(otherMail)).toEqual({ ok: true });
    expect(got).toHaveLength(1);
    expect(got[0]!.path).toBe(`/client/v4/accounts/${ACCOUNT}/email/sending/send`);
    expect(got[0]!.auth).toBe(`Bearer ${TOKEN}`);
    expect(got[0]!.body).toEqual({
      from: { address: 'code@mail.time2fest.com', name: 'Time2Fest' },
      to: TO,
      reply_to: 'support@time2fest.com',
      subject: 'Подарунок',
      text: 'text body',
      html: '<p>html body</p>',
      headers: {
        'Message-ID': '<mail-id-2@mail.time2fest.com>',
        'List-Unsubscribe': '<https://time2fest.com/u/abc>',
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
  });

  it('a Reply-To header of the mail wins over the default; a plain From stays a string', () => {
    const p = buildCloudflarePayload({ ...otherMail, headers: { From: 'code@mail.time2fest.com', 'Reply-To': 'Help <help@time2fest.com>' } }, 'support@time2fest.com');
    expect(p.from).toBe('code@mail.time2fest.com');
    expect(p.reply_to).toEqual({ address: 'help@time2fest.com', name: 'Help' });
    expect(p.headers).toBeUndefined();
  });

  it('a sign-in code keeps its headers (Message-ID, idempotency, auto-submitted)', async () => {
    await cf().send(codeMail());
    const h = got[0]!.body.headers as Record<string, string>;
    expect(h['Message-ID']).toBe('<mail-id-1@mail.time2fest.com>');
    expect(h['Auto-Submitted']).toBe('auto-generated');
    expect(h['X-Entity-Ref-ID']).toBe('mail-id-1');
    expect(String(got[0]!.body.text)).toContain('482913');
  });

  it('a malformed address is a recipient fault and never reaches the API', async () => {
    const r = await cf().send({ ...otherMail, to: 'not an address' });
    expect(r).toEqual({ ok: false, err: { code: 'CFADDRESS', fault: 'recipient' } });
    expect(got).toHaveLength(0);
  });
});

describe('Cloudflare mail adapter: error mapping', () => {
  it.each([
    ['429 daily limit', fail(429, 10004), 'CF10004', 'quota'],
    ['429 without a body code', { status: 429, body: {} } as Reply, 'CF429', 'quota'],
    ['403 10208 plan allows only verified destinations', fail(403, 10208, 'email.sending.error.email.recipient_plan_restricted'), 'CF10208', 'channel'],
    ['403 10204 sender domain not configured', fail(403, 10204), 'CF10204', 'channel'],
    ['403 unverified sender text', fail(403, 10999, 'sender domain unverified'), 'CF10999', 'channel'],
    ['401 bad token', fail(401, 10101), 'CF10101', 'channel'],
    ['400 10205 suppressed recipient', fail(400, 10205), 'CF10205', 'recipient'],
    ['400 10001 about the to address', fail(400, 10001, 'invalid recipient address in to'), 'CF10001', 'recipient'],
    ['400 10001 other schema error', fail(400, 10001, 'email.sending.error.invalid_request_schema'), 'CF10001', 'channel'],
    ['500 internal', fail(500, 10002), 'CF10002', 'channel'],
    ['503 upstream', fail(503, 10100), 'CF10100', 'channel'],
    ['502 not JSON', { status: 502, body: 'oops' } as Reply, 'CF502', 'channel'],
  ])('%s → %s / %s', async (_name, r, code, fault) => {
    reply = r;
    const res = await cf().send(otherMail);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.err.code).toBe(code);
    expect(res.err.fault).toBe(fault);
    expect(JSON.stringify(res.err)).not.toContain(ERROR_TEXT);
  });

  it('fault → classification: recipient, quota, channel (10208 is never the recipient)', () => {
    expect(classifyMailError(cloudflareErrorOf(400, { errors: [{ code: 10205, message: '' }] }))).toEqual({ kind: 'recipient' });
    expect(classifyMailError(cloudflareErrorOf(429, {}))).toEqual({ kind: 'fallback', broken: 'quota' });
    expect(classifyMailError(cloudflareErrorOf(403, { errors: [{ code: 10208, message: 'recipient' }] }))).toEqual({ kind: 'fallback', broken: 'other' });
  });

  it('200 with the address only in permanent_bounces → recipient', async () => {
    reply = { status: 200, body: { success: true, errors: [], result: { delivered: [], queued: [], permanent_bounces: [TO] } } };
    expect(await cf().send(otherMail)).toEqual({ ok: false, err: { code: 'CFBOUNCE', responseCode: 200, fault: 'recipient' } });
  });

  it('timeout and network failure → channel, like SMTP', async () => {
    reply = 'hang';
    expect(await cf(150).send(otherMail)).toEqual({ ok: false, err: { code: 'ETIMEDOUT', fault: 'channel' } });
    const dead = createCloudflareMailTransport({ accountId: ACCOUNT, token: TOKEN, baseUrl: 'http://127.0.0.1:1/x' });
    expect(await dead.send(otherMail)).toEqual({ ok: false, err: { code: 'ECONNECTION', fault: 'channel' } });
  });
});

describe('mail service: Resend primary → Cloudflare API fallback', () => {
  it('primary quota error → the same code once via the API, primary broken till midnight', async () => {
    const p = primaryOf('quota');
    const { svc, store, alarms } = serviceOf(p);
    expect(await svc.send(codeMail())).toEqual({ ok: true, provider: MAIL_FALLBACK });
    expect(got).toHaveLength(1);
    expect(store.m.has(mailBrokenKey(MAIL_PRIMARY))).toBe(true);
    expect(alarms).toEqual(['mail/provider-failover']);
    // The next code skips the broken primary: still exactly one send per mail.
    expect(await svc.send(codeMail())).toEqual({ ok: true, provider: MAIL_FALLBACK });
    expect(p.calls).toBe(1);
    expect(got).toHaveLength(2);
  });

  it('primary timeout → once via the API', async () => {
    const { svc } = serviceOf(primaryOf('hang'), 100);
    expect(await svc.send(codeMail())).toEqual({ ok: true, provider: MAIL_FALLBACK });
    expect(got).toHaveLength(1);
  });

  it('primary crash → once via the API', async () => {
    const { svc } = serviceOf(primaryOf('crash'));
    expect(await svc.send(codeMail())).toEqual({ ok: true, provider: MAIL_FALLBACK });
    expect(got).toHaveLength(1);
  });

  it('both channels fail → unavailable, one all-providers-down page, the API tried once', async () => {
    reply = fail(500, 10002);
    const { svc, alarms } = serviceOf(primaryOf('crash'));
    expect(await svc.send(codeMail())).toEqual({ ok: false, reason: 'unavailable' });
    expect(got).toHaveLength(1);
    expect(alarms).toContain('mail/all-providers-down');
  });

  it('API quota or 10208 on the fallback → unavailable, not a recipient fault', async () => {
    for (const r of [fail(429, 10004), fail(403, 10208)]) {
      reply = r;
      const { svc } = serviceOf(primaryOf('quota'));
      expect(await svc.send(codeMail())).toEqual({ ok: false, reason: 'unavailable' });
    }
  });

  it('no second code: a primary recipient fault never calls the API; an API recipient fault ends it', async () => {
    const a = serviceOf(primaryOf('recipient'));
    expect(await a.svc.send(codeMail())).toEqual({ ok: false, reason: 'recipient' });
    expect(got).toHaveLength(0);
    reply = fail(400, 10205);
    const p = primaryOf('quota');
    const b = serviceOf(p);
    expect(await b.svc.send(codeMail())).toEqual({ ok: false, reason: 'recipient' });
    expect(p.calls).toBe(1);
    expect(got).toHaveLength(1);
  });

  it('logs carry neither the address, the token nor the response text', async () => {
    lines.length = 0;
    reply = fail(403, 10208, ERROR_TEXT);
    await serviceOf(primaryOf('quota')).svc.send(codeMail());
    reply = ok200();
    await serviceOf(primaryOf('crash')).svc.send(codeMail());
    const all = JSON.stringify(lines);
    expect(lines.some((l) => l.event === 'mail-send' && l.provider === MAIL_FALLBACK && l.code === 'CF10208')).toBe(true);
    for (const secret of [TO, 'person-7f3a', TOKEN, ERROR_TEXT, ACCOUNT]) expect(all).not.toContain(secret);
  });
});

describe('fallback choice, env and smoke command', () => {
  it('both T2F_CF_* set → Cloudflare API; otherwise SMTP_FALLBACK_* as before; neither → none', () => {
    expect(mailFallbackTransport({ T2F_CF_ACCOUNT_ID: ACCOUNT, T2F_CF_EMAIL_TOKEN: TOKEN, SMTP_FALLBACK_HOST: '127.0.0.1' })?.kind).toBe('cloudflare-api');
    const smtp = mailFallbackTransport({ T2F_CF_ACCOUNT_ID: ACCOUNT, SMTP_FALLBACK_HOST: '127.0.0.1' });
    expect(smtp?.kind).toBe('smtp');
    smtp?.transport.close();
    expect(mailFallbackTransport({ T2F_CF_EMAIL_TOKEN: TOKEN })).toBeUndefined();
  });

  it('the fallback ceiling is clamped to the Cloudflare account limit (1000/day) only for the API channel', () => {
    expect(CLOUDFLARE_DAILY_LIMIT).toBe(1000);
    expect(fallbackDailyCeiling('cloudflare-api', 5000)).toBe(1000);
    expect(fallbackDailyCeiling('cloudflare-api', 300)).toBe(300);
    expect(fallbackDailyCeiling('smtp', 5000)).toBe(5000);
    expect(fallbackDailyCeiling(undefined, 100)).toBe(100);
  });

  const testEnv = {
    T2F_ENV: 'test',
    DATABASE_URI: 'postgres://t2f@127.0.0.1:5433/t2f_spec_22b_test',
    REDIS_URL: 'redis://127.0.0.1:6380/20',
    T2F_REDIS_PREFIX: 't2f:spec_22b:',
    PAYLOAD_SECRET: 'payload-secret-value-that-is-32-chars-long', // check-secrets: allow test fake
  };

  it('`test` refuses T2F_CF_EMAIL_TOKEN by name only; the token is masked as a secret elsewhere', () => {
    const r = loadEnv({ ...testEnv, T2F_CF_ACCOUNT_ID: ACCOUNT, T2F_CF_EMAIL_TOKEN: TOKEN }, envRegistry);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failing).toEqual(['T2F_CF_EMAIL_TOKEN']);
    expect(r.failing.join(' ')).not.toContain(TOKEN);
    expect(envRegistry.flatMap((b) => b.vars).find((v) => v.name === 'T2F_CF_EMAIL_TOKEN')?.secret).toBe(true);
    expect(loadEnv({ ...testEnv, T2F_CF_ACCOUNT_ID: 'not-an-id' }, envRegistry).ok).toBe(false);
  });

  it('smoke: one send through the fallback only, prints ok or the code, never address or token', async () => {
    const out: string[] = [];
    const fallback = { kind: 'cloudflare-api', transport: cf() };
    expect(await runMailFallbackSmoke({ fallback, from: 'Time2Fest <code@mail.time2fest.com>' }, ['--to', TO], (l) => void out.push(l))).toBe(0);
    reply = fail(403, 10208, ERROR_TEXT);
    expect(await runMailFallbackSmoke({ fallback: { kind: 'cloudflare-api', transport: cf() }, from: 'x@y.z' }, [`--to=${TO}`], (l) => void out.push(l))).toBe(1);
    expect(await runMailFallbackSmoke({ from: 'x@y.z' }, ['--to', TO], (l) => void out.push(l))).toBe(2);
    expect(await runMailFallbackSmoke({ fallback, from: 'x@y.z' }, [], (l) => void out.push(l))).toBe(2);
    expect(out).toEqual([
      'mail-fallback-smoke: ok cloudflare-api',
      'mail-fallback-smoke: error CF10208 403',
      'mail-fallback-smoke: error no-fallback',
      'mail-fallback-smoke: error bad-args',
    ]);
    expect(got).toHaveLength(2);
    expect(toArg(['--to', 'nope'])).toBeNull();
  });
});
