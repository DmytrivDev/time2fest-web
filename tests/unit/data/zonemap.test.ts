// Юніт (дані): мапа поясів `data/zonemap.json` — стара мапа Time2Fest + пояси на ніч 31.12.2026 (scripts/zonemap-v2,
// рішення власника 2026-11-02).
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMapModel, MAP_CITY_IDS, MAP_POINT_IDS, pointToPercent, utcLabel, type ZoneMapGeometry } from '@/lib/map/model';
import { getData } from '@/lib/data/load';
import type { ScheduleFile } from '@/lib/data/types';

const root = resolve(__dirname, '../../..');
const jsonPath = resolve(root, 'data/zonemap.json');
const geo = JSON.parse(readFileSync(jsonPath, 'utf8')) as ZoneMapGeometry & { meta: { source: string; projection: string } };
const schedule = JSON.parse(readFileSync(resolve(root, 'data/schedule.json'), 'utf8')) as ScheduleFile;
const allCities = schedule.zones.flatMap((z) => z.countries.flatMap((c) => c.cities));

const fmt = (min: number) => {
  const a = Math.abs(min);
  const m = a % 60;
  return `${min < 0 ? '-' : '+'}${Math.floor(a / 60)}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
};

describe('zonemap.json', () => {
  it('38 поясів від UTC+14 до UTC−12, ті самі, що в schedule.json, зі своїми зсувами', () => {
    expect(geo.zones).toHaveLength(38);
    expect(geo.zones[0]!.zoneId).toBe('utc+1400');
    expect(geo.zones.at(-1)!.zoneId).toBe('utc-1200');
    const byId = new Map(schedule.zones.map((z) => [z.id, z]));
    for (const z of geo.zones) {
      const s = byId.get(z.zoneId);
      expect(s).toBeDefined();
      expect(z.offsetMinutes).toBe(s!.offsetMinutes);
      expect(z.offset).toBe(fmt(s!.offsetMinutes));
    }
  });

  it('кожен пояс має суходіл; цілогодинні — ще й смугу в океані; дрібні пояси — маркер (Кірітіматі, Чатем)', () => {
    for (const z of geo.zones) {
      expect(z.countries.map((c) => c.d).join('').length).toBeGreaterThan(20);
      // Пояси з хвилинами (Іран, Індія, Непал, М’янма, центр Австралії, Чатем…) — лише суходіл.
      if (z.offsetMinutes % 60 === 0) expect((z.band ?? '').length).toBeGreaterThan(20);
    }
    expect(geo.markers.map((m) => m.zoneId)).toEqual(expect.arrayContaining(['utc+1400', 'utc+1345']));
  });

  it('лінії: кордони, межі поясів, кордони в морі, лінія зміни дат; області островів у межах полотна', () => {
    for (const k of ['borders', 'zoneLines', 'sea', 'dayline'] as const) expect((geo[k] ?? '').length).toBeGreaterThan(100);
    expect(geo.areas?.length).toBe(4); // Лакшадвіп, Андамани й Нікобари, Мальдіви, Маркізькі
    for (const a of geo.areas ?? []) {
      expect(a.x0).toBeGreaterThanOrEqual(0);
      expect(a.x1).toBeLessThanOrEqual(geo.meta.width);
      expect(a.y0).toBeLessThan(a.y1);
    }
  });

  it('походження: стара мапа + tzdata 2026f; проекція Міллера в кадрі 1781×911', () => {
    expect(geo.meta.source).toMatch(/2026f/);
    expect(geo.meta.projection).toMatch(/miller/);
    expect([geo.meta.width, geo.meta.height]).toEqual([1781, 911]);
  });

  it('розмір ≤ 450 КБ (вантажиться окремим шматком, коли мапа близько)', () => {
    expect(statSync(jsonPath).size).toBeLessThanOrEqual(450 * 1024);
  });

  it('точка підпису кожного поясу лежить усередині полотна', () => {
    for (const z of geo.zones) {
      expect(z.label[0]).toBeGreaterThanOrEqual(0);
      expect(z.label[0]).toBeLessThanOrEqual(geo.meta.width);
      expect(z.label[1]).toBeGreaterThanOrEqual(0);
      expect(z.label[1]).toBeLessThanOrEqual(geo.meta.height);
    }
  });

  it('mapPoint усіх міст потрапляє у видиму частину мапи (0–100 %)', () => {
    for (const city of allCities) {
      const p = pointToPercent(city.mapPoint, geo.meta);
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left).toBeLessThanOrEqual(100);
      expect(p.top).toBeGreaterThanOrEqual(0);
      expect(p.top).toBeLessThanOrEqual(100);
    }
  });

  it('усі 20 міст мапи є в розкладі (разом із Лас-Вегасом)', () => {
    const ids = new Set(allCities.map((c) => c.id));
    for (const id of MAP_CITY_IDS) expect(ids.has(id)).toBe(true);
  });

  it('9 міст регіонів США — точки без підпису (SPEC-24 В15)', () => {
    const model = buildMapModel(getData());
    for (const id of MAP_POINT_IDS) {
      const c = model.cities.find((x) => x.id === id);
      expect(c, id).toBeDefined();
      expect(c!.named).toBe(false);
    }
    expect(model.cities.filter((c) => c.named !== false).map((c) => c.id)).toEqual([...MAP_CITY_IDS]);
  });

  it('регіони США — окремі області суходолу, кожен лише у своєму поясі чи поясі частини штату (us_regions.py)', () => {
    const regions = (
      JSON.parse(readFileSync(resolve(root, 'data/prelaunch/regions.json'), 'utf8')) as {
        regions: { id: string; zoneId: string; splitStates: { zoneId: string }[] }[];
      }
    ).regions;
    const seen = new Set<string>();
    for (const z of geo.zones)
      for (const c of z.countries) {
        if (!c.region) continue;
        expect(c.iso).toBe('US');
        const r = regions.find((x) => x.id === c.region);
        expect(r, c.region).toBeDefined();
        const allowed = new Set([r!.zoneId, ...r!.splitStates.map((s) => s.zoneId), ...(r!.id === 'alaska' ? ['utc-1000'] : [])]);
        expect(allowed.has(z.zoneId), `${c.region} у ${z.zoneId}`).toBe(true);
        seen.add(c.region);
      }
    expect([...seen].sort()).toEqual(regions.map((r) => r.id).sort());
    // У поясах регіонів суходіл США весь поділено на регіони.
    for (const z of geo.zones.filter((g) => g.countries.some((c) => c.region)))
      expect(z.countries.filter((c) => c.iso === 'US' && !c.region)).toHaveLength(0);
    expect((geo.regionLines ?? '').length).toBeGreaterThan(200);
  });

  it('модель мапи: США в поясі — регіони цього поясу з містом і сторінкою регіону; пояс багатопоясної країни — місце', () => {
    const model = buildMapModel(getData());
    const us = (zoneId: string) => model.zones.find((z) => z.id === zoneId)!.countries.find((c) => c.iso === 'US')!;
    expect(us('utc-0600').regions!.map((r) => r.id)).toEqual(['chicago', 'texas', 'deep-south', 'great-plains']);
    const texas = us('utc-0600').regions!.find((r) => r.id === 'texas')!;
    expect(texas.cityId).toBe('dallas');
    expect(texas.href).toContain('/country/united-states/texas/');
    expect(us('utc-0800').regions!.find((r) => r.id === 'california-nevada')!.cityIds).toEqual(
      expect.arrayContaining(['los-angeles', 'las-vegas']),
    );
    const cd = model.zones.find((z) => z.id === 'utc+0200')!.countries.find((c) => c.iso === 'CD')!;
    expect(cd.place).toBe('Лубумбаші');
    expect(cd.href).toContain('/country/dr-congo/lubumbashi/');
    expect(model.cities.find((c) => c.id === 'boston')!.regionId).toBe('new-england');
  });

  it('модель мапи: головне місто країни для шапки вікна; немає міста — немає рядка', () => {
    const model = buildMapModel(getData());
    const at = (zoneId: string, iso: string) => model.zones.find((z) => z.id === zoneId)!.countries.find((c) => c.iso === iso)!;
    expect(at('utc+0200', 'UA').headCity).toBe('Київ');
    expect(at('utc+0100', 'DE').headCity).toBe('Берлін');
    expect(at('utc+0300', 'SA').headCity).toBe('Ер-Ріяд');
    // Назва міста = назва країни (Кувейт) або острів замість міста (Острів Різдва) — рядка немає.
    expect(at('utc+0300', 'KW').headCity).toBeUndefined();
    expect(at('utc+0700', 'CX').headCity).toBeUndefined();
  });

  it('Лондон стоїть там, де на мапі Великої Британії (46.6 % / ~33 %)', () => {
    const london = allCities.find((c) => c.id === 'london')!;
    const p = pointToPercent(london.mapPoint, geo.meta);
    expect(p.left).toBeCloseTo(46.6, 0);
    expect(Math.abs(p.top - 32.5)).toBeLessThan(1.5);
  });
});

describe('utcLabel', () => {
  it('UTC+0, UTC+5:45, UTC−9:30', () => {
    expect(utcLabel(0)).toBe('UTC+0');
    expect(utcLabel(345)).toBe('UTC+5:45');
    expect(utcLabel(-570)).toBe('UTC−9:30');
  });
});
