/**
 * "Time to be confirmed" decision (SPEC-15 [П-10], [А12]; AC-37, AC-38, EC-8, EC-9). Pure: no I/O, `now` injected.
 * A correction of an event (`event-patch.changed`) gives a `time-pending` message only when
 * - the effective moment before and after the correction differs,
 * - the event is not hidden after the correction,
 * - the new moment has not passed yet (`after > now`),
 * - the correction was made no earlier than 2 h before the earlier of the two moments (`at ≥ min(before, after) − 2 h`).
 * The effective moment is the patch's `moment` when present, else the event's base moment.
 */

/** How long before the earlier moment a correction still counts as "close to midnight". */
export const TIME_PENDING_LEAD_MS = 2 * 60 * 60 * 1000;

/** The part of a wire patch (`SiteEventPatch`) the rule reads. */
export interface TimePendingPatch {
  moment?: number;
  hidden?: boolean;
}

export interface TimePendingInput {
  /** The event's patch before and after the correction (`null` = no correction). */
  before: TimePendingPatch | null;
  after: TimePendingPatch | null;
  /** The event's catalog moment (epoch ms), used where a patch has no `moment`. */
  baseMoment: number;
  /** When the correction was saved (epoch ms, server clock). */
  at: number;
  /** Now (epoch ms, server clock). */
  now: number;
}

export type TimePendingDecision =
  | { publish: true; before: number; after: number }
  | { publish: false; reason: 'hidden' | 'same-moment' | 'passed' | 'too-early' };

const momentOf = (patch: TimePendingPatch | null, base: number): number =>
  typeof patch?.moment === 'number' && Number.isFinite(patch.moment) ? patch.moment : base;

export function timePendingDecision(input: TimePendingInput): TimePendingDecision {
  if (input.after?.hidden === true) return { publish: false, reason: 'hidden' };
  const before = momentOf(input.before, input.baseMoment);
  const after = momentOf(input.after, input.baseMoment);
  if (before === after) return { publish: false, reason: 'same-moment' };
  if (after <= input.now) return { publish: false, reason: 'passed' };
  if (input.at < Math.min(before, after) - TIME_PENDING_LEAD_MS) return { publish: false, reason: 'too-early' };
  return { publish: true, before, after };
}
