import { beforeEach } from 'vitest';
import { createSimRating, setSimRatingNow } from '@/lib/api/sim/rating';
import { getData } from '@/lib/data/load';
import type { Stamp } from '@/lib/data/types';
import { useGuestStore } from '@/stores/guest';
import { isRateableEvent } from '@time2fest/rules/rating';
import { RATING_OPEN_AFTER, ratingCloseAt } from '@time2fest/rules/time';
import { describeDomain } from '../../contract/rating.suite';

const data = getData();
const london = data.events.find((e) => e.cityId.includes('london') && isRateableEvent(e)) ?? data.events.find((e) => isRateableEvent(e))!;

beforeEach(() => {
  useGuestStore.setState({ rate: {}, stamps: [] });
  setSimRatingNow(london.midnightMs + 60_000);
});

describeDomain('rating (sim)', {
  // Sim is one store: a "person" is the fresh guest store of the test.
  makeSubject: () => ({
    svc: createSimRating(),
    stamp: async (eventId) => {
      const stamp: Stamp = { eventId, grantedAt: london.midnightMs + RATING_OPEN_AFTER, presenceSource: 'tv', illustrationId: 'generic', cityName: 'London', countryIso: 'GB' };
      useGuestStore.getState().addStamp(stamp);
      setSimRatingNow(london.midnightMs + 16_000);
    },
  }),
  event: () => ({ eventId: london.id, momentMs: london.midnightMs }),
  unrateableEventId: () => data.events.find((e) => !isRateableEvent(e))?.id,
  closeRating: async () => setSimRatingNow(ratingCloseAt(data) + 60_000),
});
