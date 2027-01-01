/**
 * The survey behind a personal link (owner decision 2027-01-01). No sign-in: the sealed token of the letter names the account
 * (`domain/survey/link.ts`), and only it; it comes in the body, never in an address, and is never logged.
 * - `POST /api/survey/open {token}` → `{group, answered}`: which questions to show.
 * - `POST /api/survey {token, locale, answers}` → `{saved: true}`: one row per account, sending again replaces it.
 * A bad token or an erased account → `not_found`; after 10 January → `conflict` `closed`. Rate row `survey` per client.
 */
import { SURVEY_CLOSES_AT, SURVEY_OPEN_PATH, SURVEY_PATH, type SurveyAnswers } from '@time2fest/contracts';
import { surveyOpenBody, surveySendBody, type SurveyOpenBody, type SurveySendBody } from '@time2fest/contracts/schemas';
import { rightsDbOf } from '../auth/pool';
import { surveyGroupOf } from '../domain/survey/audience';
import { decodeSurvey, surveyKeyOf } from '../domain/survey/link';
import { hasAnswered, personOf, saveAnswers, type PersonRow } from '../survey/store';
import type { RightsDb } from '../rights/ports';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

const TEST_SECRET = 't2f-test-email-key-secret';

/** The key of this process: `T2F_AUTH_SECRET`, or (class `test` only) the fixed secret of the tests. */
export function surveyKeyOfEnv(vars: Readonly<Record<string, unknown>>, envClass: string): Buffer {
  const raw = vars.T2F_AUTH_SECRET;
  const secret = typeof raw === 'string' && raw !== '' ? raw : envClass === 'test' ? TEST_SECRET : undefined;
  if (secret === undefined) throw new Error('env: invalid T2F_AUTH_SECRET');
  return surveyKeyOf(secret);
}

async function withPerson(ctx: Ctx, token: string, run: (db: RightsDb, who: PersonRow) => Promise<Outcome>): Promise<Outcome> {
  if (ctx.clock.now() >= SURVEY_CLOSES_AT) return failure('conflict', { reason: 'closed' });
  const subject = decodeSurvey(token, surveyKeyOfEnv(ctx.env.vars, ctx.env.class));
  if (subject === null) return failure('not_found');
  const db = await rightsDbOf(ctx.deps);
  const who = await personOf(db, subject);
  return who === null ? failure('not_found') : run(db, who);
}

const common = { method: 'POST', needs: ['db'], noDeviceCookie: true, rateLimit: 'survey' } as const;

export const surveyRoutes: readonly RouteRow[] = [
  {
    ...common,
    key: 'survey-open',
    path: SURVEY_OPEN_PATH,
    body: surveyOpenBody,
    maxBodyBytes: 1_024,
    handler: (ctx) =>
      withPerson(ctx, (ctx.body as SurveyOpenBody).token, async (db, who) => ({
        ok: true,
        value: { group: surveyGroupOf(who), answered: await hasAnswered(db, who.id) },
      })),
  },
  {
    ...common,
    key: 'survey-send',
    path: SURVEY_PATH,
    body: surveySendBody,
    handler: (ctx) => {
      const { token, locale, answers } = ctx.body as SurveySendBody;
      return withPerson(ctx, token, async (db, who) => {
        const group = surveyGroupOf(who);
        // A question this group is not asked is never stored, whatever the request says.
        const own: SurveyAnswers = {
          ...answers,
          missingOther: answers.missingOther.trim(),
          wish: answers.wish.trim(),
          reasons: group === 'quiet' ? answers.reasons : [],
          passWorth: group === 'pass' ? answers.passWorth : null,
        };
        await saveAnswers(db, who.id, group, locale, own, ctx.clock.now());
        return { ok: true, value: { saved: true } };
      });
    },
  },
];
