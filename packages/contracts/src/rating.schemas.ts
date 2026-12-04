/** Zod wire schemas of the rating contract (SPEC-19 part B). Server and tests only. */
import { z } from 'zod';

const eventId = z.string().min(1).max(128);

export const starsSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

/** `PUT /api/me/rating-votes/:eventId` body: `{stars: int 1..5}`, nothing else. */
export const ratingVoteBody = z.object({ stars: z.number().int().min(1).max(5).pipe(starsSchema) }).strict();
export type RatingVoteBodyParsed = z.infer<typeof ratingVoteBody>;

export const ratingVoteResultSchema = z.object({ eventId, stars: starsSchema }).strict();

export const ratingAggregateSchema = z
  .object({
    eventId,
    mean: z.number().min(0).max(5),
    votes: z.number().int().nonnegative(),
    score: z.number().min(0).max(5),
    place: z.number().int().positive(),
  })
  .strict();

const rowsSchema = z.array(ratingAggregateSchema).max(512);

/** `GET /api/rating` value: public board, no `mine`. */
export const ratingBoardSchema = z
  .object({
    rows: rowsSchema,
    totalVotes: z.number().int().nonnegative(),
    closeAt: z.number().int().nonnegative(),
    closed: z.boolean(),
  })
  .strict();

/** `GET /api/me/rating-votes` value. */
export const mineVotesSchema = z.record(eventId, starsSchema);

export const ratingEventSchema = z
  .object({
    type: z.literal('rating'),
    id: z.string().min(1).max(64),
    data: z.object({ rows: rowsSchema, totalVotes: z.number().int().nonnegative() }).strict(),
  })
  .strict();
