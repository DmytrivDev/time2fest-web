/** SPEC-21b: what the judge may publish by a cover alone, and the channel's facts it reads. */
import { describe, expect, it, vi } from 'vitest';
import { createYoutubeDataSource } from '../../src/adapters/youtubeData';
import { LIVE_DEFAULTS } from '../../src/domain/live/config';
import { isOrganiser, judgeAction, wantsLook, type JudgedChannel, type ReviewVideo } from '../../src/domain/live/review';
import { channelLine } from '../../src/live/reviewMessages';
import { madeAt } from '../../scripts/stream-agent.mjs';

const MOMENT = Date.UTC(2026, 11, 31, 17);
const NOW = MOMENT - 20 * 60_000;
const EVENT = { moment: MOMENT, hidden: false, country: 'TH' };
const BIG: JudgedChannel = { subscribers: 320_000, since: Date.UTC(2016, 1, 1), country: 'TH' };
const video = (channel: JudgedChannel | undefined, over: Partial<ReviewVideo> = {}): ReviewVideo => ({
  videoId: 'cONkMMs4Xuc', channelId: 'UC1', title: '[LIVE] Amazing Thailand Countdown 2027', state: 'proposed', eventId: 'evt_bangkok_2027', stateChangedBy: 'system:live-sources',
  liveBroadcastContent: 'live', scheduledStartTime: null, startedAt: NOW - 3_600_000, embeddable: true, privacyStatus: 'public', ...(channel ? { review: { channel } } : {}), ...over,
}) as ReviewVideo;
const COVER = { verdict: 'fit', picture: 'cover', shows: 'Афіша', confidence: 0.85 } as const;
const act = (v: ReviewVideo, opinion: Parameters<typeof judgeAction>[1] = COVER, decider: 'night' | 'self' = 'night') => judgeAction(v, opinion, EVENT, NOW, LIVE_DEFAULTS, { decider, mode: 'auto' });

describe('a cover publishes only for an organiser', () => {
  it('a big old channel of the same country whose title names the New Year', () => {
    expect(act(video(BIG))).toBe('publish');
    expect(act(video(BIG), COVER, 'self')).toBe('ask');
    expect(act(video(BIG), { ...COVER, confidence: 0.7 })).toBe('ask');
    expect(act(video(BIG), { ...COVER, picture: 'unclear' })).toBe('ask');
    expect(act(video(BIG, { liveBroadcastContent: 'upcoming', scheduledStartTime: MOMENT }))).toBe('ask');
  });

  it.each([
    ['nothing known', undefined],
    ['small', { ...BIG, subscribers: 99_000 }],
    ['hidden size', { ...BIG, subscribers: null }],
    ['young', { ...BIG, since: Date.UTC(2025, 5, 1) }],
    ['another country', { ...BIG, country: 'IN' }],
    ['no country', { ...BIG, country: null }],
  ])('%s: the owner is asked', (_, channel) => {
    expect(act(video(channel))).toBe('ask');
  });

  it('a title without the New Year, or of an old year, is not enough', () => {
    expect(isOrganiser(video(BIG, { title: 'Pond x Phuwin concert' }), EVENT)).toBe(false);
    expect(isOrganiser(video(BIG, { title: 'Thailand Countdown 2024' }), EVENT)).toBe(false);
  });

  it('a sure word on a cover is not asked for again: the picture stays the same', () => {
    const later = NOW + 10 * 60_000;
    const v = (o: object) => video(BIG, { review: { channel: BIG, opinion: { ...COVER, ...o }, at: NOW, looks: 1 } });
    expect(wantsLook(v({}), EVENT, later, LIVE_DEFAULTS)).toBe(false);
    expect(wantsLook(v({ verdict: 'unsure', confidence: 0.6 }), EVENT, later, LIVE_DEFAULTS)).toBe(true);
  });
});

describe('the facts of a channel', () => {
  it('one call for up to 50 channels; a hidden count is not a count', async () => {
    const seen: URL[] = [];
    vi.stubGlobal('fetch', async (u: string | URL) => {
      seen.push(new URL(String(u)));
      return Response.json({ items: [
        { id: 'UC1', snippet: { publishedAt: '2016-02-01T00:00:00Z', country: 'th' }, statistics: { subscriberCount: '320000', hiddenSubscriberCount: false } },
        { id: 'UC2', snippet: { publishedAt: '2026-12-01T00:00:00Z' }, statistics: { subscriberCount: '0', hiddenSubscriberCount: true } },
      ] });
    });
    try {
      const r = await createYoutubeDataSource({ apiKey: 'k' }).channelFacts!(['UC1', 'UC2']);
      if ('error' in r) throw new Error(r.error);
      expect(r.facts.get('UC1')).toEqual(BIG);
      expect(r.facts.get('UC2')).toEqual({ subscribers: null, since: Date.UTC(2026, 11, 1), country: null });
      expect(seen).toHaveLength(1);
      expect(seen[0]!.searchParams.get('part')).toBe('snippet,statistics');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the owner reads them on the card', () => {
    expect(channelLine(BIG)).toBe('Про канал: підписників: 320 тис. · на YouTube з 2016 року · країна 🇹🇭 TH');
    expect(channelLine({ subscribers: null, since: null, country: null })).toBeNull();
    expect(channelLine(undefined)).toBeNull();
  });

  it('when a picture was made', () => {
    expect(madeAt('"1798374910"')).toBe('2026-12-27T12:35:10.000Z');
    expect(madeAt('W/"abc"')).toBeNull();
    expect(madeAt(null)).toBeNull();
  });
});
