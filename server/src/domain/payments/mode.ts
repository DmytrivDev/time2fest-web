/**
 * SPEC-17 S17-08: does a signed Creem event belong to the configured mode? Creem marks every entity with `mode`
 * (`prod` for live; `test`, `sandbox`, `local` otherwise). A missing `mode` is accepted (the signature already ties
 * the event to the mode's secret). Pure.
 */
const LIVE_MODES = new Set(['prod', 'live']);

export function eventModeMatches(eventMode: unknown, configured: 'test' | 'live'): boolean {
  if (typeof eventMode !== 'string' || eventMode === '') return true;
  return LIVE_MODES.has(eventMode.toLowerCase()) === (configured === 'live');
}
