/**
 * `POST /api/support/contact`: the Help page contact form. Through the real dispatcher and middleware registry with
 * in-memory stores, a fake captcha verifier and a recording mail service (no network): valid → one letter to support
 * with `Reply-To` = sender; strict body → 400; refused token → 403 and no mail; no verifier (no `TURNSTILE_SECRET_KEY`)
 * → 503 and no mail; per-client and per-email limits → 429 + `retryAfterMs`; Redis down → 503; mail failure → 503;
 * a CR/LF in the email is refused; the Turnstile adapter posts the form fields and maps answers.
 */
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../src/adapters/redis';
import { createTurnstileVerifier, turnstileFromEnv } from '../../src/adapters/turnstile';
import { realClock } from '../../src/clock';
import { createDispatcher } from '../../src/endpoints/pipeline';
import { supportContactRoute } from '../../src/endpoints/supportContact';
import type { Deps } from '../../src/endpoints/types';
import type { MailMessage, MailSendResult, MailService } from '../../src/mail/ports';
import { headerSafe, supportContactMail } from '../../src/mail/templates/supportContact';
import { createEdgeGate, inactiveEdgeGate, type EdgeGate } from '../../src/platform/edge';
import { daySalts } from '../../src/platform/fingerprint';
import { DependencyUnavailable, type Clock, type FastStore } from '../../src/ports';
import { middlewareRegistry } from '../../src/registries/middleware';
import type { CaptchaVerdict, CaptchaVerifier } from '../../src/support/ports';

const ORIGIN = 'https://time2fest.com';
const SECRET = randomBytes(24).toString('hex');
const NOW = Date.parse('2026-12-31T12:00:00Z');
const clock: Clock = { now: () => NOW };

interface World {
  sent: MailMessage[];
  tokens: string[];
  logs: unknown[];
  verdict: CaptchaVerdict;
  mailOk: boolean;
  dispatch: (req: Request) => Promise<Response>;
}

function world(opts: { captcha?: boolean; edge?: boolean; redis?: FastStore; mail?: boolean } = {}): World {
  const w = { sent: [], tokens: [], logs: [], verdict: 'ok', mailOk: true } as unknown as World;
  const mail: MailService = {
    async send(msg): Promise<MailSendResult> {
      if (!w.mailOk) return { ok: false, reason: 'unavailable' };
      w.sent.push(msg);
      return { ok: true, provider: 'fake' };
    },
  };
  const captcha: CaptchaVerifier = {
    async verify(token) {
      w.tokens.push(token);
      return w.verdict;
    },
  };
  const log = { info: (o: unknown) => w.logs.push(o), warn: (o: unknown) => w.logs.push(o), error: (o: unknown) => w.logs.push(o) };
  const deps: Deps = {
    env: { class: 'test', vars: { T2F_ALLOWED_ORIGINS: [ORIGIN], T2F_MAIL_FROM: 'Time2Fest <code@mail.time2fest.com>' } },
    clock,
    log,
    alarm: { raise: () => {} },
    lockState: { holdsExclusive: () => false },
    redis: opts.redis ?? createMemoryStore(realClock),
    memory: createMemoryStore(realClock),
    orderStore: { begin: () => Promise.reject(new Error('not used')), finish: async () => {}, abort: async () => {} },
    ...(opts.mail === false ? {} : { mail }),
    ...(opts.captcha === false ? {} : { captcha }),
  };
  const edge: EdgeGate = opts.edge
    ? createEdgeGate({ envClass: 'test', secret: SECRET, salts: daySalts({ fast: createMemoryStore(realClock), clock }), clock })
    : inactiveEdgeGate(clock);
  w.dispatch = createDispatcher({ routes: [supportContactRoute], middleware: middlewareRegistry, deps, edge });
  return w;
}

const good = { email: 'Person@Example.com', topic: 'pass', message: 'My pass did not arrive after payment.', locale: 'en', turnstileToken: 'tok-1' };

function post(w: World, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return w.dispatch(
    new Request('http://server.test/api/support/contact', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
    }),
  );
}

const fromClient = (ip: string) => ({ 'x-t2f-edge': SECRET, 'x-t2f-client': `${ip};DE` });

describe('POST /api/support/contact', () => {
  let w: World;
  beforeEach(() => {
    w = world();
  });

  it('valid → 200 {ok:true}; one letter to support, Reply-To = sender, subject with topic and locale, class other', async () => {
    const res = await post(w, { ...good, email: '  Person@Example.com ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(w.tokens).toEqual(['tok-1']);
    expect(w.sent).toHaveLength(1);
    const m = w.sent[0]!;
    expect(m.to).toBe('support@time2fest.com');
    expect(m.headers['Reply-To']).toBe('Person@Example.com');
    expect(m.headers.From).toBe('Time2Fest <code@mail.time2fest.com>');
    expect(m.subject).toBe('Time2Fest support · New Year Pass and payment · en');
    expect(m.class).toBe('other');
    expect(m.headers['Message-ID']).toBe(`<${m.id}@mail.time2fest.com>`);
    expect(m.headers['Resend-Idempotency-Key']).toBe(m.id);
    expect(m.text).toContain('My pass did not arrive after payment.');
    expect(m.text).toContain('Person@Example.com');
  });

  it('two sends get different ids', async () => {
    await post(w, good);
    await post(w, { ...good, turnstileToken: 'tok-2' });
    expect(w.sent).toHaveLength(2);
    expect(w.sent[0]!.id).not.toBe(w.sent[1]!.id);
  });

  it('never logs the address, the message or the token', async () => {
    await post(w, good);
    const logged = JSON.stringify(w.logs).toLowerCase();
    expect(logged).not.toContain('person@example.com');
    expect(logged).not.toContain('did not arrive');
    expect(logged).not.toContain('tok-1');
  });

  it('escapes the message and the email in the HTML body', async () => {
    const res = await post(w, { ...good, message: '<script>alert("x")</script> & more text' });
    expect(res.status).toBe(200);
    const html = w.sent[0]!.html;
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; more');
  });

  it.each([
    ['missing email', { ...good, email: undefined }],
    ['bad email', { ...good, email: 'not-an-email' }],
    ['email too long', { ...good, email: `${'a'.repeat(250)}@b.co` }],
    ['unknown topic', { ...good, topic: 'billing' }],
    ['unknown locale', { ...good, locale: 'de' }],
    ['message too short after trim', { ...good, message: '   short    ' }],
    ['message too long', { ...good, message: 'x'.repeat(5001) }],
    ['wrong type', { ...good, message: 12345678901 }],
    ['unknown key', { ...good, name: 'Bob' }],
    ['empty token', { ...good, turnstileToken: '' }],
  ])('invalid body (%s) → 400 validation/invalid-input, no captcha call, no mail', async (_name, body) => {
    const res = await post(w, body);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { ok: boolean; error: { code: string; reason: string } };
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe('validation');
    expect(json.error.reason).toBe('invalid-input');
    expect(w.tokens).toHaveLength(0);
    expect(w.sent).toHaveLength(0);
  });

  it('not JSON → 400', async () => {
    expect((await post(w, '{nope')).status).toBe(400);
  });

  it.each([
    ['CRLF + Bcc', 'a@b.com\r\nBcc: victim@x.com'],
    ['LF + header', 'a@b.com\nSubject: hi'],
    ['angle brackets', 'Evil <a@b.com>'],
  ])('header injection in email (%s) → 400, no mail', async (_name, email) => {
    const res = await post(w, { ...good, email });
    expect(res.status).toBe(400);
    expect(w.sent).toHaveLength(0);
  });

  it('template strips CR/LF from every header value', () => {
    const m = supportContactMail({ from: 'T2F <a@b.c>\r\nBcc: x@y.z', email: 'a@b.com\r\nBcc: x@y.z', topic: 'other', locale: 'en', message: 'hello there!' });
    for (const v of [...Object.values(m.headers), m.subject]) expect(v).not.toMatch(/[\r\n]/);
    expect(headerSafe('a\r\nb')).toBe('a b');
  });

  it('refused token → 403 forbidden/captcha, no mail', async () => {
    w.verdict = 'failed';
    const res = await post(w, good);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, error: { code: 'forbidden', reason: 'captcha' } });
    expect(w.sent).toHaveLength(0);
  });

  it('captcha check unavailable → 503, no mail', async () => {
    w.verdict = 'unavailable';
    expect((await post(w, good)).status).toBe(503);
    expect(w.sent).toHaveLength(0);
  });

  it('no verifier (TURNSTILE_SECRET_KEY unset) → 503 unavailable, no mail', async () => {
    w = world({ captcha: false });
    const res = await post(w, good);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: { code: 'unavailable', reason: 'captcha-off' } });
    expect(w.sent).toHaveLength(0);
    expect(turnstileFromEnv({})).toBeUndefined();
    expect(turnstileFromEnv({ TURNSTILE_SECRET_KEY: '' })).toBeUndefined();
  });

  it('mail send fails → 503 unavailable, and the hits are given back', async () => {
    w.mailOk = false;
    for (let i = 0; i < 4; i += 1) expect((await post(w, good)).status).toBe(503);
    w.mailOk = true;
    expect((await post(w, good)).status).toBe(200);
  });

  it('no mail service → 503', async () => {
    w = world({ mail: false });
    expect((await post(w, good)).status).toBe(503);
  });

  it('cross-origin from a foreign site → 403, no captcha call', async () => {
    const res = await post(w, good, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(w.tokens).toHaveLength(0);
  });

  it('per email: the 4th letter in 10 min → 429 rate_limited with retryAfterMs, no mail', async () => {
    for (let i = 0; i < 3; i += 1) expect((await post(w, good)).status).toBe(200);
    const res = await post(w, { ...good, email: 'PERSON@example.com' });
    expect(res.status).toBe(429);
    const json = (await res.json()) as { error: { code: string; retryAfterMs: number } };
    expect(json.error.code).toBe('rate_limited');
    expect(json.error.retryAfterMs).toBeGreaterThan(0);
    expect(w.sent).toHaveLength(3);
    // another address is not affected
    expect((await post(w, { ...good, email: 'other@example.com' })).status).toBe(200);
  });

  it('per client: the 4th request from one address in 10 min → 429 before the captcha; another address passes', async () => {
    w = world({ edge: true });
    for (let i = 0; i < 3; i += 1) expect((await post(w, { ...good, email: `p${i}@example.com` }, fromClient('203.0.113.7'))).status).toBe(200);
    const res = await post(w, { ...good, email: 'p9@example.com' }, fromClient('203.0.113.7'));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string; retryAfterMs: number } }).error.retryAfterMs).toBeGreaterThan(0);
    expect(w.tokens).toHaveLength(3);
    expect((await post(w, { ...good, email: 'p9@example.com' }, fromClient('198.51.100.1'))).status).toBe(200);
  });

  it('Redis down → 503 unavailable, no captcha call, no mail', async () => {
    const down = new Proxy({} as FastStore, {
      get: () => async () => {
        throw new DependencyUnavailable('redis');
      },
    });
    w = world({ redis: down, edge: true });
    const res = await post(w, good, fromClient('203.0.113.7'));
    expect(res.status).toBe(503);
    expect(w.tokens).toHaveLength(0);
    expect(w.sent).toHaveLength(0);
  });
});

describe('Turnstile adapter', () => {
  it('posts secret, response and remoteip form-encoded; success:true → ok, false → failed, 5xx/network → unavailable', async () => {
    const calls: { url: string; body: string; type: string | null }[] = [];
    let answer: () => Response = () => Response.json({ success: true });
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), type: new Headers(init.headers).get('content-type') });
      return answer();
    }) as unknown as typeof fetch;
    const secret = randomBytes(8).toString('hex');
    const v = createTurnstileVerifier({ secret, fetchImpl });
    expect(await v.verify('tok', '203.0.113.7')).toBe('ok');
    expect(calls[0]!.url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(calls[0]!.type).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(calls[0]!.body);
    expect(form.get('secret')).toBe(secret);
    expect(form.get('response')).toBe('tok');
    expect(form.get('remoteip')).toBe('203.0.113.7');
    expect(await v.verify('tok')).toBe('ok');
    expect(new URLSearchParams(calls[1]!.body).has('remoteip')).toBe(false);
    answer = () => Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
    expect(await v.verify('tok')).toBe('failed');
    answer = () => new Response('oops', { status: 502 });
    expect(await v.verify('tok')).toBe('unavailable');
    const broken = createTurnstileVerifier({ secret, fetchImpl: (async () => { throw new Error('net'); }) as unknown as typeof fetch });
    expect(await broken.verify('tok')).toBe('unavailable');
  });
});
