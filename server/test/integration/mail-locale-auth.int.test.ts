/**
 * SPEC-25 W31 — the sign-in code letter and the change-email letter follow the page that asked (AC-34, AC-35, AC-36,
 * EC-3), over the real pipeline: in-process dispatcher, this slot's Postgres and Redis, the real mail service into the
 * shared Mailpit. `Referer` path `/uk/…`, `/es/…`, `/fr/…` (the English site has no prefix) → that language; no
 * `Referer` → `Accept-Language` (`fr-CA` → fr, an unsupported tag → en); neither header is ever echoed into the letter.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuthWiring } from '../../src/auth/instance';
import { buildDispatcher } from '../../src/container';
import { buildAuthHarness, CookieJar, freshIp, sessionOf, signIn, type AuthHarness } from '../support/authClient';
import { MAILPIT_API, waitForMessage, type MailpitMessage } from '../support/mailpit';
import { testEmail } from '../support/testEmail';
import { BASE, ORIGIN, ownRedis, testDeps } from './helpers';

const SECRET = randomBytes(20).toString('hex');
const redis = ownRedis();
const started = new Date();
const SITE = 'https://time2fest.com';
let pool: pg.Pool;
let h: AuthHarness;
let dispatch: (req: Request) => Promise<Response>;

type Locale = 'uk' | 'en' | 'es' | 'fr';
const SIGN_IN_SUBJECT: Record<Locale, RegExp> = {
  uk: /^Твій код входу в Time2Fest: \d{6}$/,
  en: /^Your Time2Fest sign-in code: \d{6}$/,
  es: /^Tu código de acceso a Time2Fest: \d{6}$/,
  fr: /^Ton code de connexion Time2Fest : \d{6}$/,
};
const CHANGE_SUBJECT: Record<Locale, RegExp> = {
  uk: /^Код зміни пошти в Time2Fest: \d{6}$/,
  en: /^Time2Fest email change code: \d{6}$/,
  es: /^Código para cambiar el correo en Time2Fest: \d{6}$/,
  fr: /^Code de changement d’e-mail Time2Fest : \d{6}$/,
};

/** The code request of the sign-in form with the given page headers; returns the letter that reached Mailpit. */
async function signInLetter(tag: string, headers: Record<string, string>): Promise<MailpitMessage> {
  const to = testEmail(`ml-${tag}`);
  const res = await dispatch(
    new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
      method: 'POST',
      headers: { 'x-t2f-edge': SECRET, 'x-t2f-client': `${freshIp()};UA`, origin: ORIGIN, 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ email: to, intent: 'signin' }),
    }),
  );
  expect(res.status).toBe(200);
  return waitForMessage(MAILPIT_API, to, 10_000);
}

/** The change-email request of a signed-in account with the given page headers; returns the letter to the new address. */
async function changeLetter(tag: string, headers: Record<string, string>): Promise<MailpitMessage> {
  const jar = new CookieJar();
  expect((await signIn(h, redis, jar, testEmail(`ml-acc-${tag}`))).status).toBe(200);
  expect((await sessionOf(h, jar)).user).not.toBeNull();
  const to = testEmail(`ml-new-${tag}`);
  const res = await h.call('/api/me/email', { method: 'POST', body: { email: to }, jar, ip: freshIp(), headers });
  expect(res.status).toBe(200);
  expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
  return waitForMessage(MAILPIT_API, to, 10_000);
}

const langOf = (m: MailpitMessage) => /<html lang="([a-z]{2})"/.exec(m.html)?.[1];

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  const deps = testDeps({ redis }, { T2F_EDGE_SECRET: SECRET });
  deps.auth = createAuthWiring({ env: deps.env, getDeps: () => deps, redis: deps.redis });
  dispatch = await buildDispatcher(deps);
  h = await buildAuthHarness(redis);
}, 120_000);

afterAll(async () => {
  await pool.query(`DELETE FROM auth_verifications WHERE identifier LIKE 't2f-change-email-%' AND created_at >= $1`, [started]);
  await pool.query(`DELETE FROM auth_verifications WHERE identifier LIKE 'sign-in-otp-t2f-%@t2f.test'`);
  await pool.query('DELETE FROM users WHERE created_at >= $1', [started]);
  await pool.end();
  await redis.deleteByPrefix('auth:');
  await redis.deleteByPrefix('rl:');
  await redis.close();
}, 60_000);

describe('sign-in code letter by Referer (AC-34, AC-36)', { timeout: 120_000 }, () => {
  const cases: [Locale, string][] = [
    ['en', `${SITE}/`],
    ['uk', `${SITE}/uk/`],
    ['es', `${SITE}/es/pass/`],
    ['fr', `${SITE}/fr/account/`],
  ];
  for (const [locale, referer] of cases) {
    it(`Referer ${referer} → ${locale}`, async () => {
      const m = await signInLetter(`si-${locale}`, { referer });
      expect(m.subject).toMatch(SIGN_IN_SUBJECT[locale]);
      expect(langOf(m)).toBe(locale);
    });
  }

  it('no Referer: Accept-Language fr-CA → fr; de → en; nothing → en', async () => {
    const fr = await signInLetter('si-al-fr', { 'accept-language': 'fr-CA,fr;q=0.9,en;q=0.5' });
    expect(fr.subject).toMatch(SIGN_IN_SUBJECT.fr);
    expect(langOf(fr)).toBe('fr');
    const de = await signInLetter('si-al-de', { 'accept-language': 'de-DE,de;q=0.9' });
    expect(de.subject).toMatch(SIGN_IN_SUBJECT.en);
    expect(langOf(de)).toBe('en');
    const none = await signInLetter('si-none', {});
    expect(none.subject).toMatch(SIGN_IN_SUBJECT.en);
  });

  it('a Referer wins over Accept-Language', async () => {
    const m = await signInLetter('si-both', { referer: `${SITE}/es/`, 'accept-language': 'fr' });
    expect(m.subject).toMatch(SIGN_IN_SUBJECT.es);
  });

  it('EC-3: markup in Referer / Accept-Language never reaches the letter; the language falls back to en', async () => {
    for (const [tag, headers] of [
      ['ref', { referer: `${SITE}/<b>x</b>/` }],
      ['al', { 'accept-language': '<b>x</b>' }],
      ['junk', { referer: '<b>x</b>', 'accept-language': '<b>x</b>' }],
    ] as const) {
      const m = await signInLetter(`si-xss-${tag}`, headers);
      expect(m.subject).toMatch(SIGN_IN_SUBJECT.en);
      for (const part of [m.subject, m.text, m.html, JSON.stringify(m.headers)]) {
        expect(part).not.toContain('<b>x');
        expect(part).not.toContain('x</b>');
      }
    }
  });
});

describe('change-email letter by Referer (AC-35, AC-36)', { timeout: 180_000 }, () => {
  const cases: [Locale, string][] = [
    ['en', `${SITE}/account/`],
    ['uk', `${SITE}/uk/account/`],
    ['es', `${SITE}/es/account/`],
    ['fr', `${SITE}/fr/account/`],
  ];
  for (const [locale, referer] of cases) {
    it(`Referer ${referer} → ${locale}`, async () => {
      const m = await changeLetter(`ce-${locale}`, { referer });
      expect(m.subject).toMatch(CHANGE_SUBJECT[locale]);
      expect(langOf(m)).toBe(locale);
    });
  }

  it('no Referer: Accept-Language fr-CA → fr; de → en', async () => {
    const fr = await changeLetter('ce-al-fr', { 'accept-language': 'fr-CA' });
    expect(fr.subject).toMatch(CHANGE_SUBJECT.fr);
    const de = await changeLetter('ce-al-de', { 'accept-language': 'de' });
    expect(de.subject).toMatch(CHANGE_SUBJECT.en);
  });

  it('EC-3: markup in the headers never reaches the letter', async () => {
    const m = await changeLetter('ce-xss', { referer: `${SITE}/<b>x</b>/`, 'accept-language': '<b>x</b>' });
    expect(m.subject).toMatch(CHANGE_SUBJECT.en);
    for (const part of [m.subject, m.text, m.html, JSON.stringify(m.headers)]) {
      expect(part).not.toContain('<b>x');
      expect(part).not.toContain('x</b>');
    }
  });
});
