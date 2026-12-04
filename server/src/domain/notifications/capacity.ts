/**
 * SPEC-19 W50 (NFR-7, AC-61): the reminder-mail capacity estimate. Pure.
 * Class `reminder` is admitted only below 80 % of the primary provider's daily ceiling (`domain/mail/ceiling.ts`), so what
 * is left today for it is `floor(0.8 * ceiling) - sent` (never negative). The job counts its recipients at start; when the
 * room left is below `CAPACITY_FACTOR` times that estimate it raises alarm `mail/reminder-capacity` (level `log`) before sending.
 */
export const REMINDER_CEILING_SHARE = 0.8;
export const CAPACITY_FACTOR = 3;

/** Letters the class `reminder` may still send today on the primary provider. */
export function reminderRoomLeft(primary: { sent: number; ceiling: number }): number {
  return Math.max(0, Math.floor(primary.ceiling * REMINDER_CEILING_SHARE) - primary.sent);
}

/** True when the room left is below 3x the estimate of letters for this midnight (an estimate of 0 never alarms). */
export function isCapacityShort(estimate: number, primary: { sent: number; ceiling: number }): boolean {
  return estimate > 0 && reminderRoomLeft(primary) < CAPACITY_FACTOR * estimate;
}
