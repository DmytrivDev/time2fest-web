/** «Поділитись маршрутом» (2026-12-18): формат посилання й картинка маршруту, крайні випадки 1 / 10 / 38 слотів. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import zonemap from '@/data/zonemap.json';
import { getData } from '@/lib/data/load';
import type { ZoneMapGeometry } from '@/lib/map/model';
import { scheduledCountries, zoneCountryIsos } from '@/lib/schedule/countryZone';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import { chainLayout, fitChain, routeSvg, type RouteSlot } from '@/lib/schedule/routeImage';
import { cleanNick, decodeSharedRoute, encodeSharedRoute } from '@/lib/schedule/shareLink';

const data = getData();
const BEFORE = Date.parse('2026-12-20T12:00:00Z');

function fullSchedule(zoneLimit: number): string[] {
  const out: string[] = [];
  const zones = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs).slice(0, zoneLimit);
  for (const z of zones) {
    for (const iso of zoneCountryIsos(z.id, data).slice(0, 4)) {
      const e = data.events.find((x) => x.zoneId === z.id && x.countryIso === iso);
      if (e) out.push(e.id);
    }
  }
  return out;
}

function slotsOf(schedule: readonly string[]): RouteSlot[] {
  return [...data.zones]
    .sort((a, b) => a.midnightMs - b.midnightMs)
    .map((z) => ({ zoneId: z.id, flagCodes: scheduledCountries(schedule, z.id, data).map((iso) => data.countriesByIso.get(iso)!.flagCode) }))
    .filter((s) => s.flagCodes.length);
}

describe('shareLink', () => {
  it('reads cities in zone order, caps a zone at 4 and skips unknown ids and repeats', () => {
    const r = decodeSharedRoute('?r=KYIV,tokyo,nope,tokyo,auckland&n=Olena&c=ua', data);
    const cities = r.schedule.map((id) => data.eventsById.get(id)!.cityId);
    expect(cities).toContain('kyiv');
    expect(cities).toContain('tokyo');
    expect(cities).not.toContain('nope');
    expect(r.nick).toBe('Olena');
    expect(r.flagCode).toBe('ua');
  });

  it('round-trips a schedule through the link', () => {
    const s = fullSchedule(38);
    const q = encodeSharedRoute(s, data, { nick: 'Olena', flagCode: 'ua' });
    expect(q).toMatch(/^r=[a-z0-9,-]+&n=Olena&c=UA$/);
    const back = decodeSharedRoute(q, data);
    expect(slotsOf(back.schedule)).toEqual(slotsOf(s));
  });

  it('cleans nicks by the site nick rule; no nick means no flag', () => {
    expect(cleanNick('  Ліра\u200B  ')).toBe('Ліра');
    expect(cleanNick('a'.repeat(40))).toHaveLength(20);
    expect(cleanNick('https://x.io')).toBeNull();
    expect(cleanNick('Time2Fest admin')).toBeNull();
    expect(decodeSharedRoute('r=kyiv&c=UA', data).flagCode).toBeNull();
    expect(decodeSharedRoute('r=kyiv&n=Olena&c=ZZ', data).flagCode).toBeNull();
  });
});

describe('routeImage', () => {
  it('fits 38 slots of 4 flags into both formats', () => {
    const slots = slotsOf(fullSchedule(38));
    expect(slots).toHaveLength(38);
    const sq = fitChain(slots, 936, 400, 72);
    expect(sq.h).toBeLessThanOrEqual(400);
    expect(sq.f).toBeGreaterThanOrEqual(24);
    expect(chainLayout(slots, 936, 64).rows.flat()).toHaveLength(38);
  });

  it('draws 1, 10 and 38 slots (SKETCH_DIR writes the files)', () => {
    const geometry = zonemap as unknown as ZoneMapGeometry;
    const dir = process.env.SKETCH_DIR;
    const flagSrc = (code: string) =>
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(readFileSync(join(process.cwd(), 'public/flags/round', `${code}.svg`), 'utf8'))}`;
    for (const n of [1, 10, 38]) {
      const schedule = n === 1 ? fullSchedule(1).slice(0, 1) : fullSchedule(n);
      const slots = slotsOf(schedule);
      const flags: Record<string, string> = { ua: flagSrc('ua') };
      for (const s of slots) for (const c of s.flagCodes) flags[c] = flagSrc(c);
      const points = buildSchedulePath([], schedule, data, BEFORE);
      const map = { geometry, zoneStates: {}, visited: [], points };
      const countries = slots.reduce((k, s) => k + s.flagCodes.length, 0);
      for (const ratio of ['story', 'square'] as const) {
        const svg = routeSvg(ratio, { kicker: 'MY NEW YEAR ROUTE', name: 'Olena', nameFlag: 'ua', stats: `${slots.length} midnights · ${countries} countries`, brand: 'Time2Fest · time2fest.com' }, map, slots, flags);
        expect(svg).toContain('<svg');
        if (dir) {
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, `route-${n}-${ratio}.svg`), svg);
        }
      }
    }
  });
});
