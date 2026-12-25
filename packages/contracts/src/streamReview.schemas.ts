/** Zod schemas of the stream review wire (SPEC-21b). Server and tests only (via `schemas.ts`). */
import { z } from 'zod';
import { REVIEW_CHOICES, REVIEW_PICTURES, REVIEW_SHOWS_MAX, REVIEW_VERDICTS, STREAMS_DECIDERS, VERDICT_CITY_MAX, type AgentVerdictBody, type ReviewDecideBody, type ReviewDeciderBody, type ReviewOpinion } from './streamReview';
import { CandidateIdSchema, looksLikeSecret, VideoIdSchema } from './streams.schemas';

const eventId = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);

export const ReviewDecideBodySchema: z.ZodType<ReviewDecideBody> = z.object({ videoId: CandidateIdSchema, choice: z.enum(REVIEW_CHOICES), eventId }).strict();
export const ReviewDeciderBodySchema: z.ZodType<ReviewDeciderBody> = z.object({ decider: z.enum(STREAMS_DECIDERS) }).strict();

const opinion = {
  verdict: z.enum(REVIEW_VERDICTS),
  picture: z.enum(REVIEW_PICTURES),
  shows: z
    .string()
    .trim()
    .max(REVIEW_SHOWS_MAX)
    .refine((v) => !looksLikeSecret(v)),
  confidence: z.number().min(0).max(1),
};
export const ReviewOpinionSchema: z.ZodType<ReviewOpinion> = z.object(opinion).strict();
export const AgentVerdictBodySchema: z.ZodType<AgentVerdictBody> = z
  .object({ videoId: VideoIdSchema, ...opinion, city: z.string().trim().min(1).max(VERDICT_CITY_MAX).refine((v) => !looksLikeSecret(v)).optional() })
 .strict();
/** `GET …/gaps?hours=`: 1 … 72 hours ahead; absent = all. */
export const AgentGapsQuerySchema = z.object({ hours: z.coerce.number().int().min(1).max(72).optional() }).strict();
