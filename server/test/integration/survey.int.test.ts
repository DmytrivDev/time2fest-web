/**
 * The survey after the celebration (owner decision 2027-01-01) through the real pipeline and this slot's Postgres. Signed in: one answer
 * per account, sending again replaces it, and the owner's table shows it with the account. Anonymous (no sign-in, or the tick): a row
 * with the pass and the band of stamps and nothing that names the person; an earlier answer by name goes. Letters never repeat, skip
 * the excluded and those who said «стоп»; erasing the account erases its answer; after 10 January the survey is closed.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SURVEY_CLOSES_AT, type SurveyAnswers, type SurveyFrom } from '@time2fest/contracts';
import { surveyEndpoints } from '../../src/admin/surveyEndpoints';
import { rightsDbOf } from '../../src/auth/pool';
import type { MailMessage, MailService } from '../../src/mail/ports';
import type { RightsDb } from '../../src/rights/ports';
import { createLetters } from '../../src/survey/letters';
import { claimedOf, peopleOf, readAnswers, stopMail } from '../../src/survey/store';
import { createSurveySubjectData } from '../../src/survey/subjectData';
import { buildAuthHarness, CookieJar, freshIp, signIn, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';

const redis = ownRedis();
const run = randomBytes(3).toString('hex');
const ids: string[] = [];
let pool: pg.Pool;
let h: AuthHarness;
let db: RightsDb;
/** The cookies of the next calls: a real code sign-in, or nobody. */
let jar: CookieJar | undefined;
const login = async (email: string) => {
  jar = new CookieJar();
  expect((await signIn(h, redis as never, jar, email)).status).toBe(200);
};

async function account(stamps: number, pass?: 'purchase' | 'gift'): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `survey-${run}-${ids.length}@example.test`;
  ids.push(id);
  await pool.query(`INSERT INTO users (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES ($1, 'T', $2, true, false, now(), now())`, [id, email]);
  await pool.query(
    `INSERT INTO profiles (subject_id, nick, nick_key, flag_code, settings, schedule, updated_at) VALUES ($1, $2, $2, 'UA', '{}'::jsonb, '{}'::text[], now())`,
    [id, `s${run}${ids.length}`],
  );
  for (let i = 0; i < stamps; i++) await pool.query(`INSERT INTO stamps (subject_id, season, event_id, granted_at, presence_source, grant_kind, issued_at) VALUES ($1, '2026-27', $2, 1, 'room', 'presence', 1)`, [id, `ev-${run}-${i}`]);
  if (pass) {
    await pool.query(
      `INSERT INTO passes (season, attached_user_id, payment_email, source, grant_ref, issued_at, attached_at) VALUES ('2026-27', $1, $2, $3, $4, now(), now())`,
      [id, email, pass, `survey-${run}-${ids.length}`],
    );
  }
  return { id, email };
}

type Out = { ok: boolean; value?: Record<string, unknown>; error?: { code: string; reason?: string } };
const post = async (path: string, body: unknown): Promise<Out> => (await (await h.call(path, { method: 'POST', body, ip: freshIp(), ...(jar ? { jar } : {}) })).json()) as Out;
const LINK: SurveyFrom = { pass: false, stamps: '0' };
const open = (from: unknown = LINK) => post('/api/survey/open', { from });
const wish = `Дякую! ${run}`;
const full: SurveyAnswers = { ratings: { ease: 4, chat: 5 }, missing: ['streams', 'games'], missingOther: ' музика ', reasons: ['time'], passWorth: true, wish: ` ${wish} ` };
const send = (answers: unknown = full, anonymous = false, from: SurveyFrom = LINK) => post('/api/survey', { from, anonymous, locale: 'uk', answers });
const stored = async () => (await pool.query('SELECT * FROM survey_answers WHERE answers->>\'wish\' = $1', [wish])).rows as Record<string, unknown>[];
const mine = async (email: string) => (await readAnswers(db)).filter((r) => r.email === email);

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  h = await buildAuthHarness(redis as never);
  db = await rightsDbOf(h.deps);
});

afterAll(async () => {
  await pool.query(`DELETE FROM survey_answers WHERE subject = ANY($1) OR answers->>'wish' = $2`, [ids, wish]);
  await pool.query('DELETE FROM campaign_mails WHERE subject = ANY($1)', [ids]);
  await pool.query('DELETE FROM stamps WHERE subject_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM passes WHERE grant_ref LIKE $1', [`survey-${run}-%`]);
  await pool.query('DELETE FROM profiles WHERE subject_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM users WHERE id::text = ANY($1)', [ids]);
  await pool.end();
  await redis.deleteByPrefix('rl:');
  await redis.close();
});

describe('survey', () => {
  it('asks by group and keeps one answer per account, tied to it', async () => {
    const buyer = await account(3, 'purchase');
    const quiet = await account(1);
    const gifted = await account(0, 'gift');
    await login(gifted.email);
    expect((await open()).value).toMatchObject({ group: 'active' });
    await login(quiet.email);
    expect((await open()).value).toMatchObject({ group: 'quiet' });
    await send();
    expect((await mine(quiet.email))[0]!.answers).toMatchObject({ reasons: ['time'], passWorth: null });

    // The account decides, whatever the link says.
    await login(buyer.email);
    expect(await open()).toEqual({ ok: true, value: { group: 'pass', account: true, answered: false } });
    expect(await send()).toEqual({ ok: true, value: { saved: true } });
    expect(await mine(buyer.email)).toEqual([
      expect.objectContaining({ anonymous: false, stamps: 3, group: 'pass', locale: 'uk', answers: { ...full, missingOther: 'музика', wish, reasons: [] } }),
    ]);
    expect((await open()).value).toMatchObject({ answered: true });
    await send({ ...full, ratings: { ease: 1 }, passWorth: false });
    const again = await mine(buyer.email);
    expect(again).toHaveLength(1);
    expect(again[0]!.answers).toMatchObject({ ratings: { ease: 1 }, passWorth: false });

    const table = surveyEndpoints(async () => h.deps)[0]!.handler;
    const as = (user: unknown) => table({ headers: new Headers(), payloadAPI: 'local', user } as never);
    const shown = (await (await as({ role: 'owner', collection: 'admins' })).json()) as { value: { rows: { email: string; stamps: number }[]; sent: Record<string, number> } };
    expect(shown.value.rows).toContainEqual(expect.objectContaining({ email: buyer.email, stamps: 3, group: 'pass' }));
    expect((await as({ role: 'stream-agent', collection: 'admins' })).status).toBe(403);
    expect((await as(null)).status).toBe(403);

    await createSurveySubjectData(async () => db).erase(buyer.id);
    expect(await mine(buyer.email)).toEqual([]);
  });

  it('an anonymous answer keeps the pass and the band of stamps and names nobody', async () => {
    const buyer = await account(7, 'purchase');
    await login(buyer.email);
    await send();
    expect(await mine(buyer.email)).toHaveLength(1);
    await pool.query(`DELETE FROM survey_answers WHERE subject <> $1 AND answers->>'wish' = $2`, [buyer.id, wish]);
    expect(await send(full, true)).toEqual({ ok: true, value: { saved: true } });
    expect(await mine(buyer.email)).toEqual([]);
    jar = undefined;
    expect((await open({ pass: false, stamps: '1' })).value).toEqual({ group: 'quiet', account: false, answered: false });
    // Without an account the answer is anonymous whatever the request says.
    await send(full, false, { pass: false, stamps: '1' });

    const rows = await stored();
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      const text = JSON.stringify(r);
      expect(text).not.toContain(buyer.id);
      expect(text).not.toContain(buyer.email);
      expect(r.locale).toBe('');
      expect(Number(r.created_at) % 86_400_000).toBe(0);
      expect(r.updated_at).toBe(r.created_at);
    }
    const shown = (await readAnswers(db)).filter((r) => r.answers.wish === wish);
    expect(shown.map(({ anonymous, nick, email, stamps, group }) => ({ anonymous, nick, email, stamps, group })).sort((a, b) => String(a.stamps).localeCompare(String(b.stamps)))).toEqual([
      { anonymous: true, nick: null, email: null, stamps: '1', group: 'free' },
      { anonymous: true, nick: null, email: null, stamps: '6', group: 'pass' },
    ]);
    expect(shown[0]!.answers).not.toHaveProperty('band');
  });

  it('refuses an unknown band, an empty answer, a wrong rating and a late one', async () => {
    jar = undefined;
    expect((await open({ pass: true, stamps: '40' })).error?.code).toBe('validation');
    expect((await send({ ratings: {}, missing: [], missingOther: ' ', reasons: [], passWorth: null, wish: '' })).error?.code).toBe('validation');
    expect((await send({ ...full, ratings: { ease: 6 } })).error?.code).toBe('validation');
    const clock = h.deps.clock;
    h.deps.clock = { ...clock, now: () => SURVEY_CLOSES_AT };
    try {
      expect((await open()).error).toEqual({ code: 'conflict', reason: 'closed' });
    } finally {
      h.deps.clock = clock;
    }
  });

  it('letters: counted first, sent once, never to the excluded, the owner or who said stop', async () => {
    const [a, out, stop, owner] = [await account(0), await account(1), await account(0), await account(0)];
    expect(await stopMail(db, stop.email.toUpperCase(), 1)).toBe(1);
    const sent: MailMessage[] = [];
    const mail = { send: async (m: MailMessage) => (sent.push(m), { ok: true }) } as unknown as MailService;
    const letters = createLetters({ db: async () => db, mail, from: 'T <t@example.test>', siteUrl: 'https://example.test', ownerId: owner.id, cityOf: async () => () => undefined, now: () => 1 });
    // Accounts other tests left in this slot stay out.
    const exclude = [out.id, ...(await peopleOf(db)).map((p) => p.id).filter((id) => ![a.id, out.id, stop.id, owner.id].includes(id))];
    const dry = await letters.send('quiet', { apply: false, exclude, limit: 80 });
    expect(dry).toMatchObject({ waiting: { uk: 1 }, sent: 0 });
    expect(sent).toHaveLength(0);
    expect(await letters.send('quiet', { apply: true, exclude, limit: 80 })).toMatchObject({ sent: 1, stopped: false });
    expect(sent.map((m) => m.to)).toEqual([a.email]);
    expect(sent[0]!.text).toContain('https://example.test/uk/survey/#free-0\n');
    expect(await letters.send('quiet', { apply: true, exclude, limit: 80 })).toMatchObject({ sent: 0, already: 1 });
    expect(await claimedOf(db, 'survey:nye-2027')).toContain(a.id);
  });
});
