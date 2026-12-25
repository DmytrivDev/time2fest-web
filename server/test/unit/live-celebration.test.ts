import { describe, expect, it } from 'vitest';
import { isCelebration } from '../../src/domain/live/candidates';

const source = { eventId: 'e', order: 0, dead: false, hidden: false, override: null, videoId: 'aaaaaaaaaaa', kind: 'main' };

describe('isCelebration: does a place already have its celebration', () => {
  it('counts one on air and one announced, by the statuses the server stores', () => {
    expect(isCelebration({ ...source, status: 'live' } as never)).toBe(true);
    expect(isCelebration({ ...source, status: 'expected' } as never)).toBe(true);
  });
  it('does not count a guess, a webcam, ordinary TV or a dead one', () => {
    expect(isCelebration({ ...source, status: 'possible' } as never)).toBe(false);
    expect(isCelebration({ ...source, status: 'live', kind: 'webcam' } as never)).toBe(false);
    expect(isCelebration({ ...source, status: 'live', order: 500 } as never)).toBe(false);
    expect(isCelebration({ ...source, status: 'live', dead: true } as never)).toBe(false);
  });
});
