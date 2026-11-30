/**
 * SPEC-17 [А17] / [П-8]: which outcomes of our own calls to Creem count as a provider failure (the signal behind
 * the payments autopause). Pure: no I/O, no clock.
 *
 * Counted: timeout, network error, 5xx, 429, 401/403 (our key), an unparseable or off-schema answer.
 * Not counted: 400/404 (and other 4xx) — those describe the data we sent, not the health of Creem.
 */
export type CreemFailureInput =
  | { kind: 'timeout' }
  | { kind: 'network' }
  | { kind: 'http'; status: number; unparseable?: boolean };

export function isProviderFailure(outcome: CreemFailureInput): boolean {
  if (outcome.kind === 'timeout' || outcome.kind === 'network') return true;
  if (outcome.unparseable === true) return true;
  const s = outcome.status;
  if (s >= 500) return true;
  return s === 429 || s === 401 || s === 403;
}
