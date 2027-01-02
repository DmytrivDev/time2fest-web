/**
 * SQL of the survey (owner decision 2027-01-01), ring 3 over the `RightsDb` port. `survey_answers` holds one row per account
 * (sending again replaces it) and a row with a random id for every anonymous answer. `campaign_mails` holds one row per letter and account, claimed before the letter goes, so nobody gets
 * the same letter twice; the campaign `stop` marks the accounts that asked not to be written to.
 */
import { randomUUID } from 'node:crypto';
import { SURVEY_ID, type SurveyAnswers, type SurveyBand, type SurveyFrom, type SurveyGroup } from '@time2fest/contracts';
import type { SurveyPerson } from '../domain/survey/audience';
import type { RightsDb, RightsQuery } from '../rights/ports';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STOP = 'stop';

export interface PersonRow extends SurveyPerson {
  id: string;
  email: string;
  nick: string | null;
  country: string | null;
  orderLocale: string | null;
  events: string[];
}

type RawPerson = { id: string; email: string; nick: string | null; country: string | null; order_locale: string | null; events: string[] | null; bought: boolean; gifted: boolean; any_pass: boolean };

/** Accounts only: a guest has no address and no link. A pass bought for the same address before signing in counts as theirs. */
const PEOPLE_SQL = `
  SELECT u.id::text AS id, u.email, p.nick, COALESCE(p.settings->>'homeCountry', p.flag_code) AS country,
    (SELECT o.locale FROM orders o WHERE o.account_id = u.id AND o.paid_at IS NOT NULL ORDER BY o.paid_at DESC LIMIT 1) AS order_locale,
    (SELECT array_agg(s.event_id ORDER BY s.granted_at, s.event_id) FROM stamps s WHERE s.subject_id = u.id::text) AS events,
    EXISTS (SELECT 1 FROM passes x WHERE x.attached_user_id = u.id AND x.source = 'purchase' AND x.revoked_at IS NULL) AS bought,
    EXISTS (SELECT 1 FROM passes x WHERE x.attached_user_id = u.id AND x.source = 'gift' AND x.revoked_at IS NULL) AS gifted,
    EXISTS (SELECT 1 FROM passes x WHERE x.attached_user_id = u.id OR lower(x.payment_email) = lower(u.email)) AS any_pass
  FROM users u LEFT JOIN profiles p ON p.subject_id = u.id::text
  WHERE COALESCE(u.is_anonymous, false) = false`;

const person = (r: RawPerson): PersonRow => ({
  id: r.id,
  email: r.email,
  nick: r.nick,
  country: r.country,
  orderLocale: r.order_locale,
  events: r.events ?? [],
  stamps: r.events?.length ?? 0,
  bought: r.bought,
  gifted: r.gifted,
  anyPass: r.any_pass,
});

export async function personOf(q: RightsQuery, subject: string): Promise<PersonRow | null> {
  if (!UUID.test(subject)) return null;
  const row = (await q.query<RawPerson>(`${PEOPLE_SQL} AND u.id = $1::uuid`, [subject])).rows[0];
  return row ? person(row) : null;
}

/** Everybody who may be written to: not those who asked to stop. */
export async function peopleOf(q: RightsQuery): Promise<PersonRow[]> {
  const res = await q.query<RawPerson>(
    `${PEOPLE_SQL} AND u.email_verified AND NOT EXISTS (SELECT 1 FROM campaign_mails m WHERE m.campaign = '${STOP}' AND m.subject = u.id::text) ORDER BY u.id`,
  );
  return res.rows.map(person);
}

export async function hasAnswered(q: RightsQuery, subject: string): Promise<boolean> {
  return (await q.query('SELECT 1 FROM survey_answers WHERE survey = $1 AND subject = $2', [SURVEY_ID, subject])).rows.length > 0;
}

export async function saveAnswers(q: RightsQuery, subject: string, group: SurveyGroup, locale: string, a: SurveyAnswers, now: number): Promise<void> {
  await q.query(
    `INSERT INTO survey_answers (survey, subject, audience, locale, answers, created_at, updated_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)
     ON CONFLICT (survey, subject) DO UPDATE SET audience = excluded.audience, locale = excluded.locale, answers = excluded.answers, updated_at = excluded.updated_at`,
    [SURVEY_ID, subject, group, locale, JSON.stringify(a), now],
  );
}

export interface SurveyRow {
  /** Names nobody: `nick` and `email` are empty and `stamps` is a band. */
  anonymous: boolean;
  nick: string | null;
  email: string | null;
  stamps: number | SurveyBand | null;
  /** `free` - anonymous, did not buy the pass. */
  group: SurveyGroup | 'free';
  locale: string;
  answers: SurveyAnswers;
  at: number;
}

const DAY = 86_400_000;
const ANON = 'anon:';

/**
 * An answer that names nobody: a random id, no language, the day without the hour, whether the pass was bought and the band of stamps
 * (inside `answers`). What the same account said by name goes, or the two rows side by side would tell who it was.
 */
export async function saveAnonymous(db: RightsDb, subject: string | null, from: SurveyFrom, a: SurveyAnswers, now: number): Promise<void> {
  const day = now - (now % DAY);
  await db.tx(async (q) => {
    if (subject !== null) await q.query('DELETE FROM survey_answers WHERE survey = $1 AND subject = $2', [SURVEY_ID, subject]);
    await q.query(`INSERT INTO survey_answers (survey, subject, audience, locale, answers, created_at, updated_at) VALUES ($1, $2, $3, '', $4::jsonb, $5, $5)`, [
      SURVEY_ID,
      `${ANON}${randomUUID()}`,
      from.pass ? 'pass' : 'free',
      JSON.stringify({ ...a, band: from.stamps }),
      day,
    ]);
  });
}

export async function readAnswers(q: RightsQuery): Promise<SurveyRow[]> {
  const res = await q.query<{ subject: string; nick: string | null; email: string | null; stamps: number; audience: SurveyRow['group']; locale: string; answers: SurveyAnswers; band: SurveyBand | null; updated_at: string }>(
    `SELECT a.subject, p.nick, u.email, (SELECT count(*)::int FROM stamps s WHERE s.subject_id = a.subject) AS stamps, a.audience, a.locale, a.answers - 'band' AS answers, a.answers->>'band' AS band, a.updated_at
       FROM survey_answers a LEFT JOIN users u ON u.id::text = a.subject LEFT JOIN profiles p ON p.subject_id = a.subject
      WHERE a.survey = $1 ORDER BY a.updated_at DESC, a.subject LIMIT 1000`,
    [SURVEY_ID],
  );
  return res.rows.map((r) => {
    const anonymous = r.subject.startsWith(ANON);
    return { anonymous, nick: r.nick, email: r.email, stamps: anonymous ? r.band : r.stamps, group: r.audience, locale: r.locale, answers: r.answers, at: Number(r.updated_at) };
  });
}

/** Letters that went, by campaign. */
export async function sentCounts(q: RightsQuery): Promise<Record<string, number>> {
  const res = await q.query<{ campaign: string; n: number }>(`SELECT campaign, count(*)::int AS n FROM campaign_mails WHERE outcome = 'sent' GROUP BY campaign`);
  return Object.fromEntries(res.rows.map((r) => [r.campaign, r.n]));
}

export async function claimMail(q: RightsQuery, campaign: string, subject: string, now: number): Promise<boolean> {
  const res = await q.query('INSERT INTO campaign_mails (campaign, subject, claimed_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1 AS ok', [campaign, subject, now]);
  return res.rows.length > 0;
}

export const settleMail = (q: RightsQuery, campaign: string, subject: string, outcome: string) =>
  q.query('UPDATE campaign_mails SET outcome = $3 WHERE campaign = $1 AND subject = $2', [campaign, subject, outcome]);

/** The provider did not take the letter: the next run may send it. */
export const releaseMail = (q: RightsQuery, campaign: string, subject: string) =>
  q.query('DELETE FROM campaign_mails WHERE campaign = $1 AND subject = $2 AND outcome IS NULL', [campaign, subject]);

export async function claimedOf(q: RightsQuery, campaign: string): Promise<Set<string>> {
  return new Set((await q.query<{ subject: string }>('SELECT subject FROM campaign_mails WHERE campaign = $1', [campaign])).rows.map((r) => r.subject));
}

/** «Стоп» in reply to a letter: nothing of these campaigns goes to this address again. */
export async function stopMail(q: RightsQuery, email: string, now: number): Promise<number> {
  const res = await q.query(
    `INSERT INTO campaign_mails (campaign, subject, claimed_at, outcome)
     SELECT '${STOP}', id::text, $2, 'stop' FROM users WHERE lower(email) = lower($1) AND COALESCE(is_anonymous, false) = false ON CONFLICT DO NOTHING`,
    [email, now],
  );
  return res.rowCount;
}
