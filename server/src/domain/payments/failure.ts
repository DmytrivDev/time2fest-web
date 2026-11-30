/**
 * SPEC-17 [А17] / [П-8]: which outcomes of our own calls to Creem count as a provider failure (the signal behind
 * the payments autopause). Pure: no I/O, no clock.
 *
 * Counted: timeout, network error, 5xx, 401/403 (our key), an unparseable or off-schema answer.
 * Not counted: 400/404 (and other 4xx) — those describe the data we sent, not the health of Creem; and 429 (S17-01):
 * our own request volume, which clients drive (checkout starts), so a burst of starts must never pause payments. A run
 * of 429s raises its own `log` alarm instead (`isRateLimited`, `payments/creem-rate-limited`).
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
  return s === 401 || s === 403;
}

/** Creem refused the call for our request rate (429). */
export function isRateLimited(outcome: CreemFailureInput): boolean {
  return outcome.kind === 'http' && outcome.status === 429;
}
