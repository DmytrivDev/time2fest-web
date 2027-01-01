/** Zod wire schemas of the survey (`survey.ts`). Server and tests only. */
import { z } from 'zod';
import { isSurveyEmpty, SURVEY_MISSING, SURVEY_OTHER_MAX, SURVEY_RATINGS, SURVEY_REASONS, SURVEY_TEXT_MAX } from './survey';

const token = z.string().regex(/^[A-Za-z0-9_-]{40,512}$/);
const unique = (v: readonly string[]) => new Set(v).size === v.length;

export const surveyOpenBody = z.object({ token }).strict();
export type SurveyOpenBody = z.infer<typeof surveyOpenBody>;

export const surveyAnswersSchema = z
  .object({
    ratings: z.partialRecord(z.enum(SURVEY_RATINGS), z.number().int().min(1).max(5)),
    missing: z.array(z.enum(SURVEY_MISSING)).max(SURVEY_MISSING.length).refine(unique),
    missingOther: z.string().max(SURVEY_OTHER_MAX),
    reasons: z.array(z.enum(SURVEY_REASONS)).max(SURVEY_REASONS.length).refine(unique),
    passWorth: z.boolean().nullable(),
    wish: z.string().max(SURVEY_TEXT_MAX),
  })
  .strict();

export const surveySendBody = z
  .object({ token, locale: z.enum(['uk', 'en', 'es', 'fr']), answers: surveyAnswersSchema.refine((a) => !isSurveyEmpty(a), 'empty') })
  .strict();
export type SurveySendBody = z.infer<typeof surveySendBody>;
