/**
 * The survey after the celebration (owner decision 2027-01-01). No sign-in is asked for:
 * - `POST /api/survey/open {from}` → `{group, account, answered}`: which questions to show and whether the answer can carry a name.
 * - `POST /api/survey {from, anonymous, locale, answers}` → `{saved: true}`. An account that did not tick «анонімно» keeps one row,
 *   sending again replaces it. Anybody else leaves a row that names nobody: the pass and the band of stamps, and nothing more; an
 *   account that answered by name before loses that row.
 * For an account both come from its own data, for the rest from the letter's link (`from`). After 10 January → `conflict` `closed`.
 * Rate row `survey` per client.
 */
import { SURVEY_CLOSES_AT, SURVEY_OPEN_PATH, SURVEY_PATH, surveyBandOf, surveyGroupFrom, type SurveyAnswers, type SurveyFrom, type SurveyGroup } from '@time2fest/contracts';
import { surveyOpenBody, surveySendBody, type SurveyOpenBody, type SurveySendBody } from '@time2fest/contracts/schemas';
import { rightsDbOf } from '../auth/pool';
import { surveyGroupOf } from '../domain/survey/audience';
import { hasAnswered, personOf, saveAnonymous, saveAnswers } from '../survey/store';
import type { RightsDb } from '../rights/ports';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

interface Who {
  /** The signed-in account, or `null`. */
  id: string | null;
  group: SurveyGroup;
  from: SurveyFrom;
}

async function withWho(ctx: Ctx, from: SurveyFrom, run: (db: RightsDb, who: Who) => Promise<Outcome>): Promise<Outcome> {
  if (ctx.clock.now() >= SURVEY_CLOSES_AT) return failure('conflict', { reason: 'closed' });
  const db = await rightsDbOf(ctx.deps);
  const p = ctx.subject !== undefined && ctx.subjectKind === 'account' ? await personOf(db, ctx.subject) : null;
  return run(db, p ? { id: p.id, group: surveyGroupOf(p), from: { pass: p.bought, stamps: surveyBandOf(p.stamps) } } : { id: null, group: surveyGroupFrom(from), from });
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
      withWho(ctx, (ctx.body as SurveyOpenBody).from, async (db, who) => ({
        ok: true,
        value: { group: who.group, account: who.id !== null, answered: who.id !== null && (await hasAnswered(db, who.id)) },
      })),
  },
  {
    ...common,
    key: 'survey-send',
    path: SURVEY_PATH,
    body: surveySendBody,
    handler: (ctx) => {
      const { from, anonymous, locale, answers } = ctx.body as SurveySendBody;
      return withWho(ctx, from, async (db, who) => {
        // A question this group is not asked is never stored, whatever the request says.
        const own: SurveyAnswers = {
          ...answers,
          missingOther: answers.missingOther.trim(),
          wish: answers.wish.trim(),
          reasons: who.group === 'quiet' ? answers.reasons : [],
          passWorth: who.group === 'pass' ? answers.passWorth : null,
        };
        const now = ctx.clock.now();
        if (who.id !== null && !anonymous) await saveAnswers(db, who.id, who.group, locale, own, now);
        else await saveAnonymous(db, who.id, who.from, own, now);
        return { ok: true, value: { saved: true } };
      });
    },
  },
];
