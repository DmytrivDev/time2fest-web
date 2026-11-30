/**
 * SPEC-16 NFR-3 harness: the spike door's texts must pass the fallback filter whatever the run id is. A run id of
 * 8 digits once made `spike <run> <n>` read as a phone number, so every trusted send was hidden (k6 `trusted` part).
 */
import { describe, expect, it } from 'vitest';
import { fallbackVerdict } from '@time2fest/rules/text/fallback';
import { SPIKE_MAX_SENDS, spikeText } from '../../src/test-doors/chat';

describe('spike door text', () => {
  it.each(['72115863', '00000000', '9999999a', 'a1234567', 'deadbeef'])('run %s: every send passes the fallback filter', (run) => {
    for (const n of [1, 9, 10, 99, 100, 999, 1_000, SPIKE_MAX_SENDS]) {
      expect(fallbackVerdict('message', spikeText(run, n))).toBe('allow');
    }
  });

  it('the old shape with an all-digit run id is what the filter blocked', () => {
    expect(fallbackVerdict('message', 'spike 72115863 184')).toBe('block');
  });
});
