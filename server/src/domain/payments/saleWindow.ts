/**
 * Pass sale end per holiday (SPEC-17 [А13] + SPEC-22a FR-OFF-01, AC-28, AC-31), ring 1: pure, injected `now`.
 * `T2F_PASS_SALE_END` is the sale end of the CURRENT holiday. The sale is closed from it to that holiday's end
 * (`T2F_SEASON_END`); after the holiday the pass is sold for the next one (FR-ID-15), whose sale end is the same instant
 * shifted by whole calendar years. So the sale end that applies at `now` is the one of the earliest open holiday.
 */
import { firstOpenSeason, type SeasonCtx } from '../rights/passSeason';

const startYear = (key: string): number => Number(/^(\d{4})-\d{2}$/.exec(key)?.[1] ?? Number.NaN);

/** The sale end of the holiday open at `now`: `baseSaleEndMs` shifted by the years between it and the current one. */
export function saleEndAt(now: number, baseSaleEndMs: number, ctx: SeasonCtx): number {
  const shift = startYear(firstOpenSeason(now, ctx)) - startYear(ctx.currentKey);
  if (!Number.isFinite(shift) || shift <= 0) return baseSaleEndMs;
  const end = new Date(baseSaleEndMs);
  end.setUTCFullYear(end.getUTCFullYear() + shift);
  return end.getTime();
}
