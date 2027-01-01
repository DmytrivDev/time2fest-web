/**
 * The survey after the celebration (owner decision 2027-01-01) through the real pipeline and this slot's Postgres: a sealed link names
 * the account; the questions depend on the pass and the stamps; an answer is stored once per account, sending again replaces it,
 * a question of another group is dropped; the owner's table shows it with the account; letters never repeat, skip the excluded and
 * those who said «стоп»; erasing the account erases the answer; after 10 January the survey is closed.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SURVEY_CLOSES_AT, type SurveyAnswers } from '@time2fest/contracts';
import { surveyEndpoints } from '../../src/admin/surveyEndpoints';
import { rightsDbOf } from '../../src/auth/pool';
import { decodeSurvey, encodeSurvey } from '../../src/domain/survey/link';
import { surveyKeyOfEnv } from '../../src/endpoints/survey';
import type { MailMessage, MailService } from '../../src/mail/ports';
import type { RightsDb } from '../../src/rights/ports';
import { createLetters } from '../../src/survey/letters';
import { claimedOf, peopleOf, readAnswers, stopMail } from '../../src/survey/store';
import { createSurveySubjectData } from '../../src/survey/subjectData';
import { buildAuthHarness, freshIp, type AuthHarness } from '../support/authClient';
import { ownRedis } from './helpers';

const redis = ownRedis();
const run = randomBytes(3).toString('hex');
const ids: string[] = [];
let pool: pg.Pool;
let h: AuthHarness;
let db: RightsDb;
let key: Buffer;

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
const post = async (path: string, body: unknown): Promise<Out> => (await (await h.call(path, { method: 'POST', body, ip: freshIp() })).json()) as Out;
const open = (token: string) => post('/api/survey/open', { token });
const full: SurveyAnswers = { ratings: { ease: 4, chat: 5 }, missing: ['streams', 'games'], missingOther: ' музика ', reasons: ['time'], passWorth: true, wish: ' Дякую! ' };
const send = (token: string, answers: unknown = full) => post('/api/survey', { token, locale: 'uk', answers });
const mine = async (email: string) => (await readAnswers(db)).filter((r) => r.email === email);

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URI, max: 2 });
  h = await buildAuthHarness(redis as never);
  db = await rightsDbOf(h.deps);
  key = surveyKeyOfEnv(h.deps.env.vars, h.deps.env.class);
});

afterAll(async () => {
  await pool.query('DELETE FROM survey_answers WHERE subject = ANY($1)', [ids]);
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
    const token = encodeSurvey(buyer.id, key);
    expect(await open(token)).toEqual({ ok: true, value: { group: 'pass', answered: false } });
    expect((await open(encodeSurvey(quiet.id, key))).value).toMatchObject({ group: 'quiet' });
    expect((await open(encodeSurvey(gifted.id, key))).value).toMatchObject({ group: 'active' });

    expect(await send(token)).toEqual({ ok: true, value: { saved: true } });
    expect(await mine(buyer.email)).toEqual([
      expect.objectContaining({ stamps: 3, group: 'pass', locale: 'uk', answers: { ...full, missingOther: 'музика', wish: 'Дякую!', reasons: [] } }),
    ]);
    expect((await open(token)).value).toMatchObject({ answered: true });

    await send(token, { ...full, ratings: { ease: 1 }, passWorth: false });
    const again = await mine(buyer.email);
    expect(again).toHaveLength(1);
    expect(again[0]!.answers).toMatchObject({ ratings: { ease: 1 }, passWorth: false });

    await send(encodeSurvey(quiet.id, key));
    expect((await mine(quiet.email))[0]!.answers).toMatchObject({ reasons: ['time'], passWorth: null });

    const table = surveyEndpoints(async () => h.deps)[0]!.handler;
    const as = (user: unknown) => table({ headers: new Headers(), payloadAPI: 'local', user } as never);
    const shown = (await (await as({ role: 'owner', collection: 'admins' })).json()) as { value: { rows: { email: string; stamps: number }[]; sent: Record<string, number> } };
    expect(shown.value.rows).toContainEqual(expect.objectContaining({ email: buyer.email, stamps: 3, group: 'pass' }));
    expect((await as({ role: 'stream-agent', collection: 'admins' })).status).toBe(403);
    expect((await as(null)).status).toBe(403);

    await createSurveySubjectData(async () => db).erase(buyer.id);
    expect(await mine(buyer.email)).toEqual([]);
  });

  it('refuses a broken link, an erased account, an empty answer, a wrong rating and a late one', async () => {
    const who = await account(0);
    const token = encodeSurvey(who.id, key);
    expect((await open(`${token.slice(0, -4)}AAAA`)).error?.code).toBe('not_found');
    expect((await open(encodeSurvey(randomUUID(), key))).error?.code).toBe('not_found');
    expect((await send(token, { ratings: {}, missing: [], missingOther: ' ', reasons: [], passWorth: null, wish: '' })).error?.code).toBe('validation');
    expect((await send(token, { ...full, ratings: { ease: 6 } })).error?.code).toBe('validation');
    expect(await mine(who.email)).toEqual([]);
    const clock = h.deps.clock;
    h.deps.clock = { ...clock, now: () => SURVEY_CLOSES_AT };
    try {
      expect((await open(token)).error).toEqual({ code: 'conflict', reason: 'closed' });
    } finally {
      h.deps.clock = clock;
    }
  });

  it('letters: counted first, sent once, never to the excluded, the owner or who said stop', async () => {
    const [a, out, stop, owner] = [await account(0), await account(1), await account(0), await account(0)];
    expect(await stopMail(db, stop.email.toUpperCase(), 1)).toBe(1);
    const sent: MailMessage[] = [];
    const mail = { send: async (m: MailMessage) => (sent.push(m), { ok: true }) } as unknown as MailService;
    const letters = createLetters({ db: async () => db, mail, from: 'T <t@example.test>', siteUrl: 'https://example.test', key, ownerId: owner.id, cityOf: async () => () => undefined, now: () => 1 });
    // Accounts other tests left in this slot stay out.
    const exclude = [out.id, ...(await peopleOf(db)).map((p) => p.id).filter((id) => ![a.id, out.id, stop.id, owner.id].includes(id))];
    const dry = await letters.send('quiet', { apply: false, exclude, limit: 80 });
    expect(dry).toMatchObject({ waiting: { uk: 1 }, sent: 0 });
    expect(sent).toHaveLength(0);
    expect(await letters.send('quiet', { apply: true, exclude, limit: 80 })).toMatchObject({ sent: 1, stopped: false });
    expect(sent.map((m) => m.to)).toEqual([a.email]);
    // The link of the letter itself opens this person's questions.
    const link = /https:\/\/example\.test\/uk\/survey\/#t=(\S+)/.exec(sent[0]!.text)?.[1] ?? '';
    expect(decodeSurvey(link, key)).toBe(a.id);
    expect((await open(link)).value).toEqual({ group: 'quiet', answered: false });
    expect(await letters.send('quiet', { apply: true, exclude, limit: 80 })).toMatchObject({ sent: 0, already: 1 });
    expect(await claimedOf(db, 'survey:nye-2027')).toContain(a.id);
  });
});
