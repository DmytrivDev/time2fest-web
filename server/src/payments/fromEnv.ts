/**
 * The Creem client for the active mode from the environment (names only, SPEC-17 AC-43). `CREEM_API_BASE` is
 * accepted only in the `test` class by the env check, so it is trusted here. Returns `undefined` when the key of the
 * mode is missing (the payments module then reports `payments-off`).
 */
import { createCreemClient, creemBaseUrl } from './creem';
import type { CreemPort } from './ports';
import type { CreemCallReport } from './ports';

export function creemFromEnv(vars: Readonly<Record<string, unknown>>, mode: 'test' | 'live', onOutcome?: (r: CreemCallReport) => void): CreemPort | undefined {
  const key = mode === 'live' ? vars.CREEM_API_KEY : vars.CREEM_API_KEY_TEST;
  if (typeof key !== 'string' || key === '') return undefined;
  const base = typeof vars.CREEM_API_BASE === 'string' && vars.CREEM_API_BASE !== '' ? vars.CREEM_API_BASE : creemBaseUrl(mode);
  return createCreemClient({ baseUrl: base, apiKey: key, fetch, ...(onOutcome ? { onOutcome } : {}) });
}
