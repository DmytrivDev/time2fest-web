/**
 * Стан поясу на сторінці «Мій графік». До ночі свята (раніше, ніж `CELEBRATION_LEAD` до першої півночі — з цього
 * моменту свято вже йде, `isCelebrating`) поясів «зараз» і «далі» немає: усі пояси — «попереду», графік — «у графіку».
 * У ніч свята — як `zoneState` правил часу.
 */
import { CELEBRATION_LEAD, zoneState, type MidnightLike, type Ms, type ZoneState } from '@time2fest/rules/time';

export function isBeforeNight(now: Ms, zones: readonly MidnightLike[]): boolean {
  if (!(now > 0) || zones.length === 0) return true;
  let first = Infinity;
  for (const z of zones) if (z.midnightMs < first) first = z.midnightMs;
  return now < first - CELEBRATION_LEAD;
}

export function scheduleZoneState(now: Ms, zone: MidnightLike, zones: readonly MidnightLike[]): ZoneState {
  if (isBeforeNight(now, zones)) return 'future';
  return zoneState(now, zone, zones);
}
