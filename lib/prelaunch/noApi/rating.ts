/* eslint-disable @typescript-eslint/no-unused-vars -- заглушки повторюють підписи справжніх хуків (виклики передають аргументи). */
/**
 * Передстартова збірка: рейтингу святкувань ще немає (сервер рейтингу — SPEC-19b; оцінювання починається після першої
 * півночі). Модуль стоїть на місці `@/lib/api/hooks/rating` (`resolveAlias` у `next.config.ts`): порожня дошка без
 * мережі — «Ще попереду» й «Рейтинг у чотирьох числах» з каталогу й часу, оцінок немає.
 */
import { useMemo } from 'react';
import { getData } from '@/lib/data/load';
import type { Ms, Stars } from '@/lib/data/types';
import type { VoteOutcome } from '@/lib/api/contracts/rating';
import { buildRatingState, type RatingState } from '@/lib/rating/rating';

const NO_MINE: Readonly<Record<string, Stars>> = {};

export interface RatingView {
  status: 'ready';
  state: RatingState;
}

export function useRatingBoard(now: Ms): RatingView {
  const data = getData();
  const state = useMemo(() => buildRatingState(data, now, { rows: [], totalVotes: 0, mine: NO_MINE }), [data, now]);
  return { status: 'ready', state };
}

export function useMyVotes(): Readonly<Record<string, Stars>> {
  return NO_MINE;
}

export function useMyVote(_eventId: string | undefined): Stars | undefined {
  return undefined;
}

export const ratingActions = {
  vote: async (_eventId: string, _stars: Stars): Promise<VoteOutcome> => ({ ok: false, reason: 'failed' }),
  reload: (): void => undefined,
} as const;
