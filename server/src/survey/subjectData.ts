/**
 * Subject data of the survey (owner decision 2027-01-01): the answers and the log of the one-time letters. Both live only while
 * the account does: export gives them, erase and anonymise delete them.
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { RightsDb } from '../rights/ports';

export function createSurveySubjectData(db: () => Promise<RightsDb>): SubjectDataHandler {
  const erase = async (subjectId: string) =>
    (await db()).tx(async (q) => {
      const answers = await q.query('DELETE FROM survey_answers WHERE subject = $1', [subjectId]);
      const letters = await q.query('DELETE FROM campaign_mails WHERE subject = $1', [subjectId]);
      return { answers: answers.rowCount ?? 0, letters: letters.rowCount ?? 0 };
    });
  return {
    capability: 'survey',
    async export(subjectId) {
      const q = await db();
      const answers = await q.query<{ survey: string; locale: string; answers: unknown; updated_at: string }>(
        'SELECT survey, locale, answers, updated_at FROM survey_answers WHERE subject = $1 ORDER BY survey',
        [subjectId],
      );
      const letters = await q.query<{ campaign: string; claimed_at: string; outcome: string | null }>(
        'SELECT campaign, claimed_at, outcome FROM campaign_mails WHERE subject = $1 ORDER BY campaign',
        [subjectId],
      );
      return {
        answers: answers.rows.map((r) => ({ survey: r.survey, locale: r.locale, answers: r.answers, at: Number(r.updated_at) })),
        letters: letters.rows.map((r) => ({ letter: r.campaign, at: Number(r.claimed_at), outcome: r.outcome })),
      };
    },
    erase,
    anonymise: erase,
  };
}
