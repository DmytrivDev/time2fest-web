/** SPEC-21b: what the autopilot may publish by itself, on real titles seen through the API on 2026-12-25. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { autoEvent, autopilotMayTouch, autoProposal, isNewYearTitle, isOfficialEvidence, RESERVE_ORDER, webcamTitleFits, type AutoChannel, type AutoVideo } from '../../src/domain/live/autopilot';
import { activeSourceCount, chainFull, defaultEvent, reserveTaken, transition } from '../../src/domain/live/candidates';
import { liveSearchDue, playlistDue, searchDue } from '../../src/domain/live/channels';
import { LIVE_DEFAULTS as cfg } from '../../src/domain/live/config';
import type { LiveEvent } from '../../src/domain/live/moment';
import { channelsFromData } from '../../src/live/importChannels';

const HOUR = 3_600_000;
const MIN = 60_000;
const data = (f: string) => JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data', f), 'utf8')) as unknown;
type Schedule = { zones: { id: string; countries: { cities: { events: { id: string; midnightUtc: string }[] }[] }[] }[] };
const events: LiveEvent[] = (data('schedule.json') as Schedule).zones.flatMap((z) =>
  z.countries.flatMap((c) => c.cities.flatMap((ci) => ci.events.map((e) => ({ eventId: e.id, zoneId: z.id, moment: Date.parse(e.midnightUtc), nonMidnight: false, hidden: false })))),
);
const ev = (slug: string) => `evt_${slug}_2027`;
const midnight = (slug: string) => events.find((e) => e.eventId === ev(slug))!.moment;
const own = (slug?: string, extra: Partial<AutoChannel> = {}): AutoChannel => ({ kind: 'tv', state: 'watched', blacklisted: false, eventIds: slug ? [ev(slug)] : [], ...extra });
const video = (title: string, start: string | null, extra: Partial<AutoVideo> = {}): AutoVideo => ({
  title,
  liveBroadcastContent: 'upcoming',
  scheduledStartTime: start ? Date.parse(start) : null,
  embeddable: true,
  privacyStatus: 'public',
  ...extra,
});
const DAY25 = Date.parse('2026-12-25T13:00:00Z');
const pick = (v: AutoVideo, c: AutoChannel, now = DAY25) => autoEvent(v, c, events, now, cfg);

describe('the autopilot', () => {
  it.each([
    ["New Year's Eve Concert and Fireworks 2026 | LIVE on Sydney Harbour | ABC iview", '2026-12-31T09:45:00Z', 'sydney', 'sydney'],
    ["Sydney Midnight Fireworks LIVE | New Year's Eve 2026 | ABC iview", '2026-12-31T12:55:00Z', 'sydney', 'sydney'],
    ["New Year's Eve 2027 Live From Times Square", '2026-12-31T23:00:00Z', 'new-york', 'new-york'],
    ['BOCHK Hong Kong New Year Countdown 2027 Live Stream 中銀香港2027香港跨年倒數演出直播', '2026-12-31T15:15:00Z', 'hong-kong', 'hong-kong'],
    ['Marina Bay Singapore Countdown 2027', '2026-12-31T14:30:00Z', 'singapore', 'singapore'],
    ['WATCH LIVE | London New Year’s Eve fireworks as Big Ben welcomes in 2027', '2026-12-31T20:00:00Z', undefined, 'london'],
    ['Новорічне привітання Президента України', '2026-12-31T21:55:00Z', 'kyiv', 'kyiv'],
    ['Новогодний концерт', '2026-12-31T19:30:00Z', 'chisinau', 'chisinau'],
  ])('publishes «%s»', (title, start, channel, expected) => {
    expect(pick(video(title, start), own(channel))).toBe(ev(expected));
  });

  it.each([
    ['daily news', video('NET25 LIVE ONLINE | December 31, 2026', '2026-12-31T14:00:00Z'), own('manila')],
    ['a premiere on the night', video('BIG WARNING! Ashwini Vaishnaw Warns Banks Over Cyber Threats', '2026-12-31T17:30:00Z'), own('new-delhi')],
    ['a digest of the world', video("WATCH LIVE | New Year's Eve 2027: celebrations and fireworks from around the world", '2026-12-31T13:00:00Z'), own()],
    ['a place we do not know from a many-place channel', video("WATCH LIVE | Edinburgh Hogmanay fireworks 2026: New Year's eve display from Edinburgh", '2026-12-31T20:00:00Z'), own()],
    ['the sign-language twin', video("New Year's Eve 2027 Live From Times Square (ASL)", '2026-12-31T23:00:00Z'), own('new-york')],
    ['an old page of last year', video('🔴EN VIVO 🎇Fuegos Artificiales AÑO NUEVO 2026 [LIMA - PERÚ]', '2026-01-01T02:53:19Z'), own('lima')],
    ['another city at another hour', video('Sydney New Year fireworks LIVE', '2026-12-31T21:00:00Z'), own('rome')],
    ['two cities at once', video('New Year fireworks: Paris and Berlin LIVE', '2026-12-31T22:00:00Z'), own()],
    ['no announced time', video('SkyCity New Years Eve!', null), own('auckland')],
    ['an old season', video('New Year 2024 fireworks', '2026-12-31T22:30:00Z'), own('kyiv')],
    ['not embeddable', video('New Year 2027', '2026-12-31T21:30:00Z', { embeddable: false }), own('kyiv')],
    ['private', video('New Year 2027', '2026-12-31T21:30:00Z', { privacyStatus: 'private' }), own('kyiv')],
    ['blacklisted', video('New Year 2027', '2026-12-31T21:30:00Z'), own('kyiv', { blacklisted: true })],
    ['a channel only proposed', video('New Year 2027', '2026-12-31T21:30:00Z'), own('kyiv', { state: 'proposed' })],
    ['no title read yet', video('', '2026-12-31T21:30:00Z', { title: null }), own('kyiv')],
  ])('leaves to the owner: %s', (_name, v, c) => {
    expect(pick(v, c)).toBeNull();
  });

  it('a running stream nobody announced: only close to its midnight', () => {
    const v = video('Новий рік 2027 наживо', null, { liveBroadcastContent: 'live' });
    const m = midnight('kyiv');
    expect(pick(v, own('kyiv'), m - 4 * HOUR)).toBeNull();
    expect(pick(v, own('kyiv'), m - 20 * MIN)).toBe(ev('kyiv'));
    expect(pick(v, own('kyiv'), m + 20 * MIN)).toBeNull();
  });

  it('a hidden event gets nothing', () => {
    const hidden = events.map((e) => (e.eventId === ev('sydney') ? { ...e, hidden: true } : e));
    expect(autoEvent(video('Sydney New Year 2027', '2026-12-31T12:00:00Z'), own('sydney'), hidden, DAY25, cfg)).toBeNull();
  });

  it('a webcam: only the right camera, only live, of one place', () => {
    const cam = own('new-york', { kind: 'webcam', titleMatch: 'Times Square' });
    const live = (title: string) => video(title, null, { liveBroadcastContent: 'live' });
    expect(pick(live('EarthCam Live: Times Square in 4K'), cam)).toBe(ev('new-york'));
    expect(pick(live('EarthCam Live: Fort Myers, FL'), cam)).toBeNull();
    expect(pick(video('EarthCam Live: Times Square', null), cam)).toBeNull();
    expect(pick(live('Times Square'), own(undefined, { kind: 'webcam' }))).toBeNull();
    expect(webcamTitleFits('台北 象山看台北', '象山|other')).toBe(true);
  });

  it('an unknown channel: only with evidence on an official site and the event the agent named', () => {
    const v = { ...video('Reykjavik New Year 2027 LIVE', '2026-12-31T23:00:00Z'), eventId: ev('reykjavik') };
    const at = (evidenceUrl: string | null, extra = {}) => autoProposal({ ...v, evidenceUrl, ...extra }, events, DAY25, cfg);
    expect(at('https://www.visitreykjavik.is/new-year')).toBe(ev('reykjavik'));
    expect(at('https://visitreykjavik.is.evil.com/x')).toBeNull();
    expect(at('http://visitreykjavik.is/')).toBeNull();
    expect(at(null)).toBeNull();
    expect(at('https://visitreykjavik.is/', { eventId: ev('london') })).toBeNull();
    expect(isOfficialEvidence('not a url')).toBe(false);
  });

  it('never touches what the owner decided', () => {
    expect(['system:live-sources', 'agent:7'].map(autopilotMayTouch)).toEqual([true, true]);
    expect(['owner:1', 'owner:owner-word', null].map(autopilotMayTouch)).toEqual([false, false, false]);
    expect(transition('new', 'approved', 'auto').ok).toBe(true);
    expect(transition('rejected', 'approved', 'auto').ok).toBe(false);
    expect(transition('new', 'rejected', 'auto').ok).toBe(false);
  });

  it('reads New Year in many languages and nothing else', () => {
    for (const t of ['Réveillon 2027 AO VIVO', 'Capodanno in piazza', 'Yılbaşı özel', 'カウントダウン2027', '제야의 종', 'ปีใหม่ 2570', 'رأس السنة', 'Silvester am Brandenburger Tor', 'NOVA GODINA 2027', 'Bosingak 새해']) expect(isNewYearTitle(t, [2026, 2027]), t).toBe(true);
    for (const t of ['Breaking news', 'Newsnight', 'Chinese New Year 2027', 'Prayer LIVE', null]) expect(isNewYearTitle(t, [2026, 2027]), String(t)).toBe(false);
  });
});

describe('the reserve', () => {
  const src = (order: number, x = {}) => ({ videoId: 'v', order, ...x });
  it('a webcam takes no place in the chain and is one per event, even when the owner hid it', () => {
    const chain = [src(0), src(1), src(2), src(RESERVE_ORDER)];
    expect(activeSourceCount(chain)).toBe(3);
    expect(chainFull(chain.slice(1), cfg)).toBe(false);
    expect(reserveTaken(chain)).toBe(true);
    expect(reserveTaken([src(RESERVE_ORDER, { hidden: true })])).toBe(true);
    expect(reserveTaken([src(RESERVE_ORDER, { dead: true }), src(0)])).toBe(false);
  });
  it('the owner is offered the channel place first', () => {
    expect(defaultEvent(null, ['utc+0100'], events, cfg, [ev('paris')])).toBe(ev('paris'));
    expect(defaultEvent(midnight('paris'), ['utc+0100'], events, cfg)).not.toBe(ev('paris'));
  });
});

describe('the watch near midnight', () => {
  const m = midnight('kyiv');
  const c = { state: 'watched' as const, uploadsPlaylistId: 'UU', uploadsFetchedAt: 0, kind: 'tv', priority: 1 };
  it('a likely channel is read every 15 minutes, others and webcams are not', () => {
    const due = (x: object, now: number, ago: number) => playlistDue({ ...c, ...x, lastPlaylistAt: now - ago }, [m], now, cfg);
    expect(due({}, m - HOUR, 15 * MIN)).toBe(true);
    expect(due({}, m - 3 * HOUR, 15 * MIN)).toBe(false);
    expect(due({ priority: 3 }, m - HOUR, 15 * MIN)).toBe(false);
    expect(due({ kind: 'webcam' }, m - HOUR, HOUR)).toBe(true);
    expect(due({ kind: 'webcam' }, m - 3 * HOUR, HOUR)).toBe(false);
    expect(due({ kind: 'webcam' }, m - HOUR, 30 * MIN)).toBe(false);
    expect(due({ kind: 'webcam' }, m - HOUR, 4 * HOUR)).toBe(true);
  });
  it('one search for a running stream per moment, only while the event has nothing', () => {
    const zm = [{ eventId: ev('kyiv'), moment: m }];
    const s = (x: object, now: number, has = false) => liveSearchDue({ ...c, ...x }, zm, () => has, now, cfg) !== null;
    expect(s({}, m - 30 * MIN)).toBe(true);
    expect(s({}, m - 30 * MIN, true)).toBe(false);
    expect(s({}, m - 2 * HOUR)).toBe(false);
    expect(s({ lastSearchAt: m - 35 * MIN }, m - 30 * MIN)).toBe(false);
    expect(s({ lastSearchAt: m - 10 * HOUR }, m - 30 * MIN)).toBe(true);
    expect(s({ priority: 3 }, m - 30 * MIN)).toBe(false);
    expect(searchDue({ ...c, kind: 'webcam' }, zm, () => false, m - 5 * HOUR, cfg)).toBeNull();
  });
});

describe('the real channel list on the real night', () => {
  it('every place exists in the schedule and lies in the channel zones', () => {
    const zoneOf = new Map(events.map((e) => [e.eventId, e.zoneId]));
    for (const c of channelsFromData(data('stream-channels.json')).channels) for (const e of c.eventIds) expect(c.zones, `${c.name} ${e}`).toContain(zoneOf.get(e));
  });

  it('playlist reads and searches of the busiest quota day fit their limits with room to spare', () => {
    const channels = channelsFromData(data('stream-channels.json')).channels.map((ch) => ({
      c: { ...c0, kind: ch.kind, priority: ch.priority, lastPlaylistAt: null as number | null, lastSearchAt: null as number | null },
      zm: events.filter((e) => ch.zones.includes(e.zoneId) && (!ch.eventIds.length || ch.eventIds.includes(e.eventId))).map((e) => ({ eventId: e.eventId, moment: e.moment })),
    }));
    const start = Date.parse('2026-12-31T08:00:00Z');
    let reads = 0;
    let searches = 0;
    for (let now = start; now < start + 24 * HOUR; now += MIN) {
      for (const { c, zm } of channels) {
        if (playlistDue(c, zm.map((z) => z.moment), now, cfg)) {
          c.lastPlaylistAt = now;
          reads += 1;
        }
        if (searchDue(c, zm, () => false, now, cfg)) {
          c.lastSearchAt = now;
          searches += 1;
        }
        if (liveSearchDue(c, zm, () => false, now, cfg)) {
          c.lastSearchAt = now;
          searches += 1;
        }
      }
    }
    if (process.env.T2F_NFR1_REPORT) console.info('SPEC-21b day', JSON.stringify({ reads, searches }));
    expect(reads).toBeLessThanOrEqual(cfg.classCeilings.playlists);
    expect(searches).toBeLessThanOrEqual(cfg.buckets.search.perDay);
  });
});
const c0 = { state: 'watched' as const, uploadsPlaylistId: 'UU', uploadsFetchedAt: 0 };
