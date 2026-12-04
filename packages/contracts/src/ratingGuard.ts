/**
 * Zod-free, import-free guards for the rating wire (SPEC-19 part B). Same rules as `rating.schemas.ts`
 * (the contracts test proves they agree). Return types are structural twins of `rating.ts`.
 */
type Rec = Record<string, unknown>;

const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isStr = (x: unknown, min: number, max: number) => typeof x === 'string' && x.length >= min && x.length <= max;
const isNum = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const hasAll = (o: Rec, keys: readonly string[]) => keys.every((k) => k in o);
const isStarsValue = (x: unknown): x is 1 | 2 | 3 | 4 | 5 => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 5;
const ROW_KEYS = ['eventId', 'mean', 'votes', 'score', 'place'];

export function isRatingVoteBody(x: unknown): x is { stars: 1 | 2 | 3 | 4 | 5 } {
  return isRec(x) && onlyKeys(x, ['stars']) && hasAll(x, ['stars']) && isStarsValue(x.stars);
}

export function isRatingVoteResult(x: unknown): x is { eventId: string; stars: 1 | 2 | 3 | 4 | 5 } {
  return isRec(x) && onlyKeys(x, ['eventId', 'stars']) && hasAll(x, ['eventId', 'stars']) && isStr(x.eventId, 1, 128) && isStarsValue(x.stars);
}

export function isRatingAggregate(x: unknown): boolean {
  return (
    isRec(x) &&
    onlyKeys(x, ROW_KEYS) &&
    hasAll(x, ROW_KEYS) &&
    isStr(x.eventId, 1, 128) &&
    isNum(x.mean, 0, 5) &&
    isCount(x.votes) &&
    isNum(x.score, 0, 5) &&
    isCount(x.place) &&
    x.place > 0
  );
}

const isRows = (x: unknown) => Array.isArray(x) && x.length <= 512 && x.every(isRatingAggregate);

export function isRatingBoard(x: unknown): boolean {
  return (
    isRec(x) &&
    onlyKeys(x, ['rows', 'totalVotes', 'closeAt', 'closed']) &&
    hasAll(x, ['rows', 'totalVotes', 'closeAt', 'closed']) &&
    isRows(x.rows) &&
    isCount(x.totalVotes) &&
    isCount(x.closeAt) &&
    typeof x.closed === 'boolean'
  );
}

export function isMineVotes(x: unknown): boolean {
  return isRec(x) && Object.entries(x).every(([k, v]) => isStr(k, 1, 128) && isStarsValue(v));
}

export function isRatingEvent(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ['type', 'id', 'data']) || !hasAll(x, ['type', 'id', 'data'])) return false;
  if (x.type !== 'rating' || !isStr(x.id, 1, 64) || !isRec(x.data)) return false;
  return onlyKeys(x.data, ['rows', 'totalVotes']) && hasAll(x.data, ['rows', 'totalVotes']) && isRows(x.data.rows) && isCount(x.data.totalVotes);
}
