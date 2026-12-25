/** SPEC-21b: a Facebook live in the chain, the review of what the autopilot published, and a city's guessed clock. */
import fs from 'node:fs';
import { parseChainsResponse } from '@time2fest/contracts';
import { describe, expect, it, vi } from 'vitest';
import { autoEvent, clockGuess, type AutoChannel, type AutoVideo } from '../../src/domain/live/autopilot';
import { agentWithinCeilings, orderIn } from '../../src/domain/live/candidates';
import { facebookStatus, publicChain, type StoredSource } from '../../src/domain/live/chain';
import { createCities } from '../../src/domain/live/cities';
import { FACEBOOK_ORDER, LIVE_DEFAULTS as cfg, RESERVE_ORDER, TV_ORDER } from '../../src/domain/live/config';
import type { LiveEvent } from '../../src/domain/live/moment';
import { placeFor, type PlacedSource } from '../../src/domain/live/placeLimits';
import { dueForReview, isCheck, judgeAction, relookMarks, reviewPlan, wantsLook, type ReviewVideo } from '../../src/domain/live/review';
import { facebookCheck } from '../../src/live/poller';
import type { LiveSource, StoredCandidate } from '../../src/live/ports';
import { callbackData, cardMessage, parseCallback } from '../../src/live/reviewMessages';
import { scheduleEvents } from '../helpers/scheduleEvents';

const MIN = 60_000;
const M = Date.UTC(2027, 0, 1);
const FB = 'fb:1234567890123456';
const event = { eventId: 'evt_lome_2027', zoneId: 'utc+0000', moment: M, nonMidnight: false, hidden: false, country: 'TG', main: true } as LiveEvent;
const fbSource = (x: Partial<LiveSource> = {}): LiveSource => ({ sourceId: 'src_fb', eventId: event.eventId, platform: 'facebook', videoId: FB, kind: 'main', name: 'Ломе · cityoflome', order: FACEBOOK_ORDER, status: 'expected', dead: false, hidden: false, ...x });
const yt = (sourceId: string, order: number, x: Partial<StoredSource> = {}): StoredSource =>
  ({ sourceId, eventId: event.eventId, platform: 'youtube', videoId: sourceId.padEnd(11, 'x'), kind: 'main', order, status: 'live', embeddable: true, privacyStatus: 'public', ytFetchedAt: M - 5 * MIN, ...x });

/** The site's own choice of a source (`lib/player/chain.ts`), loaded by path: the server never imports the site. */
type Selection = { kind: string; source?: { id: string; platform: string } };
const siteChain = async () => {
  const path = new URL('../../../lib/player/chain.ts', import.meta.url).href;
  return ((await import(/* @vite-ignore */ path)) as { selectSource(ctx: object): Selection }).selectSource;
};

describe('a Facebook source on the site', () => {
  const now = M - 10 * MIN;
  async function choose(sources: StoredSource[], facebookConsent: boolean): Promise<Selection> {
    const chain = publicChain(event, sources, { now, cfg });
    const wire = parseChainsResponse(JSON.parse(JSON.stringify({ version: 1, at: new Date(now).toISOString(), chains: [chain] })));
    expect(wire?.chains).toHaveLength(1);
    const got = (wire?.chains[0] as { sources: object[] }).sources;
    expect(got).toHaveLength(sources.length);
    return (await siteChain())({ slot: 'main', eventId: event.eventId, sources: got, failed: [], facebookConsent, now });
  }

  it('passes the strict guard and carries no videoId', () => {
    const [s] = publicChain(event, [fbSource()], { now, cfg })?.sources ?? [];
    expect(s).toMatchObject({ platform: 'facebook', url: 'https://www.facebook.com/video.php?v=1234567890123456', kind: 'main', status: 'live', isLive: true, embeddable: true, verified: false });
    expect(s).not.toHaveProperty('videoId');
  });

  it('the main stream, TV and webcams go before it, with and without the consent', async () => {
    for (const order of [0, TV_ORDER, RESERVE_ORDER]) {
      for (const consent of [false, true]) expect((await choose([fbSource(), yt('a', order)], consent)).source?.id).toBe('a');
    }
  });

  it('with the consent the order decides; without it any other source is taken first', async () => {
    const list = [fbSource({ order: 0 }), yt('cam', RESERVE_ORDER, { kind: 'webcam' })];
    expect((await choose(list, true)).source?.platform).toBe('facebook');
    expect((await choose(list, false)).source?.id).toBe('cam');
  });

  it('alone it asks for the consent, then plays', async () => {
    expect(await choose([fbSource()], false)).toMatchObject({ kind: 'facebook-consent', source: { id: 'src_fb' } });
    expect(await choose([fbSource()], true)).toMatchObject({ kind: 'source', source: { id: 'src_fb' } });
  });

  it('goes by the clock alone: expected, live, over; the owner’s hide wins', () => {
    const end = M + cfg.windowAfterMs;
    const at = (t: number, startsAt?: number) => facebookStatus({ startsAt }, event, t, cfg);
    expect([at(M - cfg.autoLiveBeforeMs - 1), at(M - cfg.autoLiveBeforeMs), at(end), at(end + 1)]).toEqual(['expected', 'live', 'live', null]);
    expect([at(M - 31 * MIN, M - 30 * MIN), at(M - 30 * MIN, M - 30 * MIN)]).toEqual(['expected', 'live']);
    const served = (x: Partial<LiveSource>, t = now) => publicChain(event, [fbSource(x)], { now: t, cfg })?.sources.length;
    expect([served({}), served({ hidden: true }), served({ override: 'hidden' }), served({ videoId: 'abcdefghijk' }), served({ override: 'live' }, end + 1)]).toEqual([1, 0, 0, 0, 0]);
  });

  it('the poller writes only what the clock changed and never asks YouTube fields of it', () => {
    expect(facebookCheck(fbSource(), event, now, cfg)).toEqual({ sourceId: 'src_fb', youtube: null, verdict: { status: 'live', dead: false, deadReason: null } });
    expect(facebookCheck(fbSource({ status: 'live' }), event, now, cfg)).toBeNull();
    expect(facebookCheck(fbSource({ status: 'live' }), event, M + cfg.windowAfterMs + 1, cfg)).toMatchObject({ verdict: { dead: true, deadReason: 'ended' } });
    expect(facebookCheck(fbSource({ dead: true }), event, M + cfg.windowAfterMs + 1, cfg)).toBeNull();
    expect(facebookCheck(yt('a', 0) as LiveSource, event, now, cfg)).toBeNull();
  });
});

describe('the place of a Facebook live', () => {
  const ctx = { events: [event], byHand: new Set<string>(), population: () => 0, now: M - 30 * MIN, cfg };
  const ask = (order: number, platform: string, there: PlacedSource[]) => placeFor({ eventId: event.eventId, city: null, order, platform }, there, ctx);
  const fb: PlacedSource = { ...fbSource({ status: 'live' }) };
  it('stands beside a TV or a webcam, not beside a main stream or another Facebook one', () => {
    expect(orderIn('facebook', [{ order: RESERVE_ORDER }])).toBe(FACEBOOK_ORDER);
    expect(ask(FACEBOOK_ORDER, 'facebook', [yt('t', TV_ORDER), yt('w', RESERVE_ORDER)]).ok).toBe(true);
    expect(ask(FACEBOOK_ORDER, 'facebook', [yt('m', 0)]).ok).toBe(false);
    expect(ask(FACEBOOK_ORDER, 'facebook', [fb]).ok).toBe(false);
    expect(ask(FACEBOOK_ORDER, 'facebook', [{ ...fb, hidden: true }]).ok).toBe(true);
  });
  it('a YouTube celebration found later goes in, the Facebook one stays as the reserve', () => {
    expect(ask(100, 'youtube', [fb])).toEqual({ ok: true, out: [] });
    expect(ask(RESERVE_ORDER, 'youtube', [fb])).toEqual({ ok: true, out: [] });
  });
  it('costs the agent a proposal and no YouTube unit', () => {
    const used = { proposals: 0, candidates: 1e9, playlists: 1e9 };
    expect([agentWithinCeilings(used, 'facebook', cfg), agentWithinCeilings(used, 'video', cfg)]).toEqual([true, false]);
    expect(agentWithinCeilings({ ...used, proposals: cfg.agent.proposalsPerDay }, 'facebook', cfg)).toBe(false);
  });
});

const NOW = M - 30 * MIN;
const video = (x: Partial<ReviewVideo> = {}): ReviewVideo =>
  ({ videoId: 'abcdefghijk', channelId: 'c', eventId: event.eventId, state: 'proposed', stateChangedBy: 'agent:1', title: 'New Year', liveBroadcastContent: 'live', scheduledStartTime: null, embeddable: true, privacyStatus: 'public', ...x }) as ReviewVideo;
const facebook = (x: Partial<ReviewVideo> = {}) => video({ videoId: FB, channelId: null, title: 'Ломе · cityoflome', liveBroadcastContent: null, embeddable: null, privacyStatus: null, ...x });

describe('the review of a Facebook live', () => {
  it('is asked about in its hour, never judged and never published by a verdict', () => {
    expect(dueForReview(facebook(), event, NOW, cfg)).toBe(true);
    expect(dueForReview(facebook({ scheduledStartTime: M + 3 * 60 * MIN }), event, NOW, cfg)).toBe(false);
    expect(wantsLook(facebook(), event, NOW, cfg)).toBe(false);
    const sure = { verdict: 'fit', picture: 'frame', shows: '', confidence: 1 } as const;
    for (const verdict of ['fit', 'not'] as const) expect(judgeAction(facebook(), { ...sure, verdict }, event, NOW, cfg, { decider: 'night', mode: 'auto' })).toBe('ask');
    const plan = reviewPlan({ candidates: [facebook()], events: new Map([[event.eventId, event]]), sourcesOf: () => [], fits: () => true, listed: () => false, now: NOW, cfg });
    expect(plan.map((c) => c.videoId)).toEqual([FB]);
  });

  it('the message says Facebook, has a link, no picture and the same buttons', () => {
    const c = { ...facebook({ channelTitle: 'cityoflome' }), foundBy: ['agent'], city: null } as unknown as StoredCandidate;
    const m = cardMessage(c, { place: { city: 'Ломе', country: 'Того', iso: 'TG', midnightUtc: M }, moment: M, at: NOW, taps: true, adminUrl: null });
    expect(m.text).toContain('Facebook');
    expect(m.text).toContain('сервер не бачить');
    expect(m.text).toContain('https://www.facebook.com/video.php?v=1234567890123456');
    expect(m.text).not.toContain('youtube');
    expect(m).not.toHaveProperty('preview');
    const [yes] = m.buttons[0] ?? [];
    expect(parseCallback(yes?.data)).toMatchObject({ choice: 'yes', videoId: FB });
    expect(Buffer.byteLength(callbackData('undo', `fb:${'9'.repeat(20)}`, event.eventId))).toBeLessThanOrEqual(64);
  });
});

describe('what the autopilot published is looked at afterwards', () => {
  const at = M - 3 * 60 * MIN;
  const shown = (x: Partial<ReviewVideo> = {}) => video({ state: 'active', stateChangedBy: 'system:live-poller', stateChangedAt: at, review: { check: true }, ...x });
  it('once two minutes after it went live, not earlier than an hour before midnight, and once at midnight', () => {
    expect(relookMarks(shown(), event, M - 61 * MIN)).toEqual([]);
    expect(relookMarks(shown(), event, M - 60 * MIN)).toEqual(['later']);
    const late = shown({ stateChangedAt: M - 20 * MIN });
    expect(relookMarks(late, event, M - 19 * MIN)).toEqual([]);
    expect(relookMarks(late, event, M - 18 * MIN)).toEqual(['later']);
    const seen = shown({ review: { check: true, relooks: ['later'] } });
    expect(relookMarks(seen, event, M - 10 * MIN)).toEqual([]);
    expect(relookMarks(seen, event, M - 3 * MIN)).toEqual(['midnight']);
    expect(relookMarks(seen, event, M + 21 * MIN)).toEqual([]);
  });
  it('not before it is live, not without the mark, not after the owner, not once it is doubted', () => {
    for (const x of [{ state: 'approved' as const }, { review: {} }, { review: null }, { stateChangedBy: 'owner:1' }, { review: { check: true as const, doubt: 1 } }]) {
      expect(relookMarks(shown(x), event, M - 5 * MIN), JSON.stringify(x)).toEqual([]);
    }
    expect(isCheck(shown())).toBe(true);
  });
});

describe('the clock of a city outside the catalog', () => {
  const events = scheduleEvents();
  const cities = createCities(JSON.parse(fs.readFileSync(new URL('../../../data/cities-world.json', import.meta.url), 'utf8')));
  const id = (slug: string) => `evt_${slug}_2027`;
  const guess = (iso: string, name: string, slug: string, own: string[] = []) => {
    const city = cities.named(name, iso);
    expect(city, name).not.toBeNull();
    return clockGuess(city, id(slug), events, own);
  };
  it('is a guess where the catalog has several midnights of the country', () => {
    expect(guess('US', 'Boston', 'new-york')).toBe(true);
    expect(guess('RU', 'Екатеринбург', 'moscow')).toBe(true);
    expect(clockGuess(null, id('new-york'), events)).toBe(false);
  });
  it('is none in a country of one clock or with islands only, for a city we know, or at the channel’s own place', () => {
    expect(guess('FR', 'Nice', 'paris')).toBe(false);
    expect(guess('ES', 'Valencia', 'madrid')).toBe(false);
    expect(guess('US', 'Philadelphia', 'new-york')).toBe(false);
    expect(guess('US', 'Boston', 'new-york', [id('new-york')])).toBe(false);
    expect(guess('US', 'Boston', 'new-york', [id('new-york'), id('los-angeles')])).toBe(true);
  });
  it('the autopilot leaves such a video to a verdict', () => {
    const tv: AutoChannel = { kind: 'tv', state: 'watched', blacklisted: false, eventIds: [id('new-york'), id('los-angeles')], priority: 1 };
    const at = (events.find((e) => e.eventId === id('new-york')) as LiveEvent).moment;
    const v = (title: string): AutoVideo => ({ title, liveBroadcastContent: 'upcoming', scheduledStartTime: at - 5 * MIN, embeddable: true, privacyStatus: 'public' });
    const near = events.filter((e) => e.country !== 'US' || e.eventId === id('new-york') || e.eventId === id('los-angeles'));
    const day = { ...cfg, autoStartBeforeMs: 10 * MIN };
    expect(autoEvent(v('New Year 2027 New York USA'), tv, near, at - 60 * MIN, day, cities)).toBe(id('new-york'));
    expect(autoEvent(v('New Year 2027 Boston USA'), tv, near, at - 60 * MIN, day, cities)).toBeNull();
  });
});

vi.setConfig({ testTimeout: 20_000 });
