import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-24 (W3): регіони США — `data/prelaunch/regions.json` проти `data/schedule.json`.
const read = <T>(rel: string): T => JSON.parse(readFileSync(resolve(__dirname, '../../..', rel), 'utf8')) as T;

type Loc = Record<'uk' | 'en' | 'es' | 'fr', string>;
interface Region {
  id: string;
  zoneId: string;
  order: number;
  mainCityId: string;
  states: string[];
  names: Loc;
  in: Loc;
  splitStates: { code: string; names: Loc; zoneId: string }[];
}
interface Schedule {
  zones: {
    id: string;
    countries: { iso: string; cities: { id: string; isCountryMain: boolean; regionId?: string; pageSlug?: string }[] }[];
  }[];
}

const regions = read<{ regions: Region[] }>('data/prelaunch/regions.json').regions;
const schedule = read<Schedule>('data/schedule.json');
const zoneIds = new Set(schedule.zones.map((z) => z.id));
const usCities = schedule.zones.flatMap((z) =>
  z.countries.filter((c) => c.iso === 'US').flatMap((c) => c.cities.map((city) => ({ ...city, zoneId: z.id }))),
);
const locales = ['uk', 'en', 'es', 'fr'] as const;

describe('data/prelaunch/regions.json', () => {
  it('15 регіонів, унікальні id, order 0…14 без пропусків', () => {
    expect(regions).toHaveLength(15);
    expect(new Set(regions.map((r) => r.id)).size).toBe(15);
    expect(regions.map((r) => r.order)).toEqual(regions.map((_, i) => i));
    for (const r of regions) expect(r.id).toMatch(/^[a-z0-9-]+$/);
  });

  it('кожне місто США має regionId з regions.json і pageSlug = regionId', () => {
    const ids = new Set(regions.map((r) => r.id));
    expect(usCities).toHaveLength(16); // 7 наявних (las-vegas ділить регіон з los-angeles) + 9 нових
    for (const c of usCities) {
      expect(ids.has(c.regionId ?? ''), c.id).toBe(true);
      expect(c.pageSlug, c.id).toBe(c.regionId);
    }
  });

  it('кожен регіон має ≥1 місто, усі міста — у поясі регіону, одне головне', () => {
    for (const r of regions) {
      const own = usCities.filter((c) => c.regionId === r.id);
      expect(own.length, r.id).toBeGreaterThanOrEqual(1);
      for (const c of own) expect(c.zoneId, `${r.id}/${c.id}`).toBe(r.zoneId);
      expect(own.filter((c) => c.id === r.mainCityId), r.id).toHaveLength(1);
    }
  });

  it('перший регіон поясу — головне місто поясу країни (isCountryMain)', () => {
    for (const z of new Set(regions.map((r) => r.zoneId))) {
      const first = regions.find((r) => r.zoneId === z)!;
      const main = usCities.find((c) => c.zoneId === z && c.isCountryMain)!;
      expect(first.mainCityId, z).toBe(main.id);
    }
  });

  it('пояси існують; регіони впорядковано за північчю (від раннього поясу до пізнього)', () => {
    for (const r of regions) expect(zoneIds.has(r.zoneId), r.id).toBe(true);
    const hours = regions.map((r) => Number(r.zoneId.slice(3, 6)) * 1);
    expect([...hours].sort((a, b) => b - a)).toEqual(hours);
  });

  it('кожен штат — рівно в одному регіоні (50 + DC)', () => {
    const all = regions.flatMap((r) => r.states);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(51);
  });

  it('розділені штати: штат є в регіоні, сусідній пояс існує й інший', () => {
    const split = regions.flatMap((r) => r.splitStates.map((s) => ({ r, s })));
    expect(split.map(({ s }) => s.code).sort()).toEqual(
      ['FL', 'ID', 'IN', 'KS', 'KY', 'MI', 'ND', 'NE', 'OR', 'SD', 'TN', 'TX'].sort(),
    );
    for (const { r, s } of split) {
      expect(r.states, `${r.id}/${s.code}`).toContain(s.code);
      expect(zoneIds.has(s.zoneId), s.code).toBe(true);
      expect(s.zoneId, s.code).not.toBe(r.zoneId);
    }
  });

  it('назви, форми «у …» і назви штатів заповнені в 4 мовах', () => {
    for (const r of regions) {
      for (const l of locales) {
        expect(r.names[l]?.trim(), `${r.id}.names.${l}`).toBeTruthy();
        expect(r.in[l]?.trim(), `${r.id}.in.${l}`).toBeTruthy();
        for (const s of r.splitStates) expect(s.names[l]?.trim(), `${s.code}.${l}`).toBeTruthy();
      }
    }
  });
});
