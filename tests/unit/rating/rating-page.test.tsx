/** SPEC-19B AC-51, AC-52: зведена дошка — святкування без голосів у кінці без місця й зірок; відмова голосу — текст за причиною. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RatingPage } from '@/components/rating/RatingPage';
import type { VoteOutcome } from '@/lib/api/contracts/rating';
import { getData } from '@/lib/data/load';
import type { Stamp } from '@/lib/data/types';
import { buildRatingState } from '@/lib/rating/rating';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { TimeMachine } from '@/lib/time/timeMachine';
import messages from '@/messages/uk.json';
import { isRateableEvent } from '@time2fest/rules/rating';

const data = getData();
const [a, b, c] = data.events.filter((e) => isRateableEvent(e) && data.countriesByIso.get(e.countryIso)).slice(0, 3);
const NOW = Math.max(...data.zones.map((z) => z.midnightMs)) + 60_000;

let aggregates = { rows: [] as { eventId: string; mean: number; votes: number; score: number; place: number }[], totalVotes: 0, mine: {} as Record<string, 1 | 2 | 3 | 4 | 5> };
let stamps: Stamp[] = [];
const vote = vi.fn<(id: string, stars: number) => Promise<VoteOutcome>>();

vi.mock('@/lib/api/hooks/rating', () => ({
  useRatingBoard: (now: number) => ({ status: 'ready', state: buildRatingState(data, now, aggregates) }),
  useMyVotes: () => aggregates.mine,
  useMyVote: () => undefined,
  ratingActions: { vote: (id: string, stars: number) => vote(id, stars), reload: () => undefined },
}));
vi.mock('@/lib/api/hooks/passport', async (orig) => ({ ...(await orig<typeof import('@/lib/api/hooks/passport')>()), useStamps: () => stamps }));

const stampOf = (eventId: string): Stamp => ({ eventId, grantedAt: 0, presenceSource: 'tv', illustrationId: 'generic', cityName: 'X', countryIso: 'UA' });

function renderPage() {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      <TimeProvider source={new TimeMachine({ at: NOW, speed: 0 })}>
        <RatingPage />
      </TimeProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vote.mockReset();
  stamps = [];
  aggregates = { rows: [], totalVotes: 0, mine: {} };
});

describe('дошка рейтингу', () => {
  it('AC-52: без голосів — у кінці, без місця й зірок, з «Ще немає оцінок»', async () => {
    aggregates = {
      rows: [
        { eventId: a!.id, mean: 0, votes: 0, score: 0, place: 1 },
        { eventId: b!.id, mean: 4.5, votes: 20, score: 4.4, place: 2 },
        { eventId: c!.id, mean: 4.0, votes: 5, score: 4.2, place: 3 },
      ],
      totalVotes: 25,
      mine: {},
    };
    const { container } = renderPage();
    await waitFor(() => expect(container.querySelectorAll('[data-rating-row]').length).toBe(3));
    const rows = [...container.querySelectorAll('[data-rating-row]')];
    expect(rows.map((r) => r.getAttribute('data-rating-row'))).toEqual([b!.id, c!.id, a!.id]);
    const last = rows[2]!;
    expect(last.hasAttribute('data-no-votes')).toBe(true);
    expect(last.textContent).toContain(messages.ratingPage.noVotes);
    expect(last.querySelector('[class*="medal"]')?.textContent).toBe('');
    expect(rows[0]!.hasAttribute('data-no-votes')).toBe(false);
    expect(rows[0]!.querySelector('[class*="medal"]')?.textContent).toBe('2');
  });

  it('AC-51: відмова голосу показує текст за причиною; невідома причина — загальний', async () => {
    aggregates = { rows: [{ eventId: a!.id, mean: 4, votes: 3, score: 4, place: 1 }], totalVotes: 3, mine: {} };
    stamps = [stampOf(a!.id)];
    vote.mockResolvedValueOnce({ ok: false, reason: 'closed' });
    const { container } = renderPage();
    const card = await waitFor(() => {
      const el = container.querySelector(`[data-rate-card="${a!.id}"]`);
      if (!el) throw new Error('no card');
      return el;
    });
    const stars = card.querySelectorAll('[role="radio"]');
    expect(stars.length).toBe(5);
    fireEvent.click(stars[4]!);
    await act(async () => {
      fireEvent.click(card.querySelector('[data-action="rate-confirm"]')!);
    });
    expect((await screen.findByRole('alert')).textContent).toContain(messages.ratingPage.vote.fail.closed);
  });
});
