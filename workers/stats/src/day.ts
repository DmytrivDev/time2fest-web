// Calendar days of the statistics: Kyiv, like the owner's page.
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Offsets change on whole hours only, so one formatting per quarter of an hour is enough. */
const QUARTER_MS = 900_000;
let memo = { quarter: NaN, day: '' };

/** `YYYY-MM-DD` in Kyiv. */
export function kyivDay(ms: number): string {
  const quarter = Math.floor(ms / QUARTER_MS);
  if (memo.quarter !== quarter) memo = { quarter, day: DAY.format(ms) };
  return memo.day;
}

/** The first moment of the next Kyiv day. */
export function kyivDayEnd(ms: number): number {
  const day = DAY.format(ms);
  let t = (Math.floor(ms / QUARTER_MS) + 1) * QUARTER_MS;
  while (DAY.format(t) === day) t += QUARTER_MS;
  return t;
}
