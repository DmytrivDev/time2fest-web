/** SPEC-21b: the plan of the world-wide searches over the real schedule. */
import { describe, expect, it } from 'vitest';
import { LIVE_DEFAULTS as cfg } from '../../src/domain/live/config';
import { quotaDay } from '../../src/domain/live/quota';
import { dueSlots, wideQuery, wideSlots } from '../../src/domain/live/wideSearch';
import { NAMED_SEARCHES } from '../../src/domain/live/speeches';
import { scheduleEvents } from '../helpers/scheduleEvents';

const MIN = 60_000;
const events = scheduleEvents();
const slots = wideSlots(events, cfg);
const none = () => false;
const perZone = new Map<string, number>();
for (const s of slots) {
  const zone = events.find((e) => e.moment === s.moment)!.zoneId;
  perZone.set(zone, (perZone.get(zone) ?? 0) + 1);
}

describe('the plan of the night', () => {
  it('every midnight has at least one search, a quota day never more than the limit', () => {
    if (process.env.T2F_NFR1_REPORT) {
      console.info('wide', JSON.stringify([...perZone]));
      for (const s of slots) console.info(new Date(s.at).toISOString().slice(5, 16), JSON.stringify(wideQuery(s, events, none)));
    }
    expect(new Set(slots.map((s) => s.moment))).toEqual(new Set(events.map((e) => e.moment)));
    const days = new Map<string, number>();
    for (const s of slots) days.set(quotaDay(s.moment - 1, cfg.dayTimeZone), (days.get(quotaDay(s.moment - 1, cfg.dayTimeZone)) ?? 0) + 1);
    for (const n of days.values()) expect(n).toBeLessThanOrEqual(cfg.wideSearchesPerDay);
    expect(Math.max(...days.values())).toBeGreaterThan(80);
  });

  it('big zones get more than small ones', () => {
    for (const big of ['utc+0100', 'utc+0200', 'utc+0000']) expect(perZone.get(big), big).toBeGreaterThanOrEqual(5);
    expect(perZone.get('utc+1400')).toBeLessThanOrEqual(3);
  });

  it('is the same after a restart, in time order, inside the window', () => {
    expect(wideSlots([...events].reverse(), cfg)).toEqual(slots);
    expect(new Set(slots.map((s) => s.key)).size).toBe(slots.length);
    // Owner, 2026-12-26: not earlier than half an hour before midnight.
    expect(cfg.wideBeforeMs).toBe(30 * MIN);
    for (const s of slots.filter((x) => !x.named)) {
      expect(s.at).toBeGreaterThanOrEqual(s.moment - cfg.wideBeforeMs);
      expect(s.at).toBeLessThanOrEqual(s.moment - cfg.wideUntilMs);
    }
    const last = slots[slots.length - 1]!;
    expect(dueSlots([last], last.at - MIN)).toEqual([]);
    expect(dueSlots([last], last.at)).toEqual([last]);
    expect(dueSlots([last], last.moment)).toEqual([]);
  });

  it('asks one phrase in one language and turns to the places without a source', () => {
    const m = events.find((e) => e.eventId === 'evt_dakar_2027')!.moment;
    const own = events.filter((e) => e.moment === m);
    const all = Array.from({ length: 6 }, (_, index) => wideQuery({ moment: m, index }, events, none)!);
    for (const q of all) expect(q.q).not.toContain('|');
    for (const s of slots) expect(wideQuery(s, events, none)!.q).toContain('2027');
    expect(new Set(all.map((q) => q.relevanceLanguage)).size).toBeGreaterThan(1);
    // Only Senegal is left: French, with its name and region.
    expect(wideQuery({ moment: m, index: 0 }, events, (id) => id !== 'evt_dakar_2027')).toEqual({ q: 'nouvel an 2027 en direct Sénégal', relevanceLanguage: 'fr', regionCode: 'SN' });
    expect(wideQuery({ moment: m, index: 0 }, events, () => true)).toBeNull();
    expect(own.length).toBeGreaterThan(20);
  });

  it('asks by name for the addresses and shows before midnight, a source or not, and never for Russia and Belarus', () => {
    const named = slots.filter((s) => s.named);
    expect(named.map((s) => `${s.named!.country}-${s.named!.beforeMin}`).sort()).toEqual(NAMED_SEARCHES.map((n) => `${n.country}-${n.beforeMin}`).sort());
    expect(NAMED_SEARCHES.some((n) => n.country === 'RU' || n.country === 'BY')).toBe(false);
    const kyiv = events.find((e) => e.eventId === 'evt_kyiv_2027')!.moment;
    const ua = named.filter((s) => s.named!.country === 'UA');
    expect(ua.map((s) => (kyiv - s.at) / MIN)).toEqual([25, 8]);
    expect(wideQuery(ua[1]!, events, () => true)).toEqual({ q: 'новорічне звернення Зеленського 2027', relevanceLanguage: 'uk', regionCode: 'UA' });
  });

  it('no searches when the limit is zero', () => {
    expect(wideSlots(events, { ...cfg, wideSearchesPerDay: 0 })).toEqual([]);
  });
});
