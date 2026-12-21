/**
 * Чисте рішення перевірки realtime (SPEC-22a AC-9, AC-10): рахунок невдач поспіль. Три поспіль → одна
 * тривога `realtime/unavailable` на простій; перша вдала перевірка після неї → `realtime/recovered` із тривалістю.
 * Без годинника й портів: час приходить аргументом.
 */
export const REALTIME_FAIL_STREAK = 3;

export interface RealtimeProbeState {
  fails: number;
  /** Час першої невдачі поточної серії; `null` — серії немає. */
  downSince: number | null;
  /** Тривогу цього простою вже піднято. */
  raised: boolean;
}

export const initialRealtimeState: RealtimeProbeState = { fails: 0, downSince: null, raised: false };

export interface RealtimeDecision {
  state: RealtimeProbeState;
  /** Підняти `realtime/unavailable` (раз на простій). */
  raise: boolean;
  /** Записати `realtime/recovered`: тривалість простою, мс. */
  recoveredAfterMs: number | null;
}

export function nextRealtimeState(state: RealtimeProbeState, ok: boolean, now: number): RealtimeDecision {
  if (ok) {
    const recoveredAfterMs = state.raised && state.downSince !== null ? Math.max(0, now - state.downSince) : null;
    return { state: initialRealtimeState, raise: false, recoveredAfterMs };
  }
  const fails = state.fails + 1;
  const downSince = state.downSince ?? now;
  const raise = fails >= REALTIME_FAIL_STREAK && !state.raised;
  return { state: { fails, downSince, raised: state.raised || raise }, raise, recoveredAfterMs: null };
}
