/** «Поділитися маршрутом» (2026-12-18): сторінка за коротким посиланням і картинка маршруту для 1–38 поясів. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import zonemap from '@/data/zonemap.json';
import { getData } from '@/lib/data/load';
import type { ZoneMapGeometry } from '@/lib/map/model';
import { scheduledCountries, zoneCountryIsos } from '@/lib/schedule/countryZone';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import { chainLayout, intersects, routeLayout, routeSvg, type Box, type RouteSlot } from '@/lib/schedule/routeImage';
import { sharedRouteOf, shareIdFromPath } from '@/lib/schedule/sharedRoute';
import { summarySvg } from '@/lib/passport/summaryImage';
import { shareFontStyle } from '@/lib/share/shareFont';
import { createTranslator } from 'next-intl';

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

describe('sharedRoute', () => {
  it('reads the id from the page address', () => {
    expect(shareIdFromPath('/uk/s/k3m9x2p7qa/')).toBe('k3m9x2p7qa');
    expect(shareIdFromPath('/s/K3M9X2P7QA')).toBe('k3m9x2p7qa');
    expect(shareIdFromPath('/s/')).toBeNull();
    expect(shareIdFromPath('/s/short')).toBeNull();
    expect(shareIdFromPath('/s/k3m9x2p7q0')).toBeNull();
  });

  it('keeps known events only, once; no nick means no flag', () => {
    const s = fullSchedule(3);
    const r = sharedRouteOf({ schedule: [...s, s[0]!, 'evt_nope_2027'], nick: ' Olena ', flagCode: 'UA' }, data);
    expect(r.schedule).toEqual(s);
    expect(r).toMatchObject({ nick: 'Olena', flagCode: 'ua' });
    expect(sharedRouteOf({ schedule: s, nick: null, flagCode: 'ua' }, data).flagCode).toBeNull();
    expect(sharedRouteOf({ schedule: s, nick: 'Olena', flagCode: 'zz' }, data).flagCode).toBeNull();
  });
});

describe('routeImage', () => {
  const geometry = zonemap as unknown as ZoneMapGeometry;
  const base = { kicker: 'MY NEW YEAR ROUTE · 2027', name: 'Olena', nameFlag: 'ua', host: 'time2fest.com', footer: 'Time2Fest · New Year 2027' };

  /** n поясів по порядку північ: «max» — до 4 країн у поясі, «min» — по одній. */
  function scheduleOf(n: number, max: boolean): string[] {
    const s = fullSchedule(n);
    if (max) return s;
    const seen = new Set<string>();
    return s.filter((id) => {
      const z = data.eventsById.get(id)!.zoneId;
      if (seen.has(z)) return false;
      seen.add(z);
      return true;
    });
  }

  function check(ratio: 'story' | 'square', n: number, max: boolean, name = base.name) {
    const schedule = scheduleOf(n, max);
    const slots = slotsOf(schedule);
    expect(slots).toHaveLength(n);
    const map = { geometry, zoneStates: {}, visited: [], points: buildSchedulePath([], schedule, data, BEFORE) };
    const text = { ...base, name, stats: `${n} midnights · ${slots.reduce((k, x) => k + x.flagCodes.length, 0)} countries`, ...(n === 1 ? { single: { city: 'Kiritimati', time: '12:00 Kyiv time' } } : {}) };
    const L = routeLayout(ratio, text, map, slots);
    const where = `${ratio} n=${n} ${max ? 'max' : 'min'}`;
    const inside = (b: Box, label: string) => {
      expect(b.x, `${where}: ${label} left`).toBeGreaterThanOrEqual(0);
      expect(b.y, `${where}: ${label} top`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w, `${where}: ${label} right`).toBeLessThanOrEqual(L.w);
      expect(b.y + b.h, `${where}: ${label} bottom`).toBeLessThanOrEqual(L.h);
    };
    const header = [L.chip, L.name, L.stats];
    const footer = [L.host, L.footer];
    for (const [i, b] of [...header, ...footer].entries()) inside(b, `text ${i}`);
    expect(L.mapBounds, where).not.toBeNull();
    inside(L.mapBounds!, 'map');
    for (const h of [...header, ...footer]) expect(intersects(L.mapBounds!, h), `${where}: map vs text`).toBe(false);
    const cells = [...L.flagBoxes, ...L.arrowBoxes, ...(L.single ? [L.single.text] : [])];
    expect(L.flagBoxes.length, where).toBe(n);
    cells.forEach((c, i) => {
      inside(c, `cell ${i}`);
      expect(intersects(c, L.mapBounds!), `${where}: cell ${i} vs map`).toBe(false);
      for (const h of [...header, ...footer]) expect(intersects(c, h), `${where}: cell ${i} vs text`).toBe(false);
      cells.forEach((d, j) => {
        if (j > i) expect(intersects(c, d), `${where}: cell ${i} vs ${j}`).toBe(false);
      });
    });
    for (const b of L.bursts) {
      const box = { x: b.x - b.r, y: b.y - b.r, w: 2 * b.r, h: 2 * b.r };
      inside(box, 'burst');
      for (const c of [...header, ...footer, L.mapBounds!, ...cells]) expect(intersects(box, c), `${where}: burst vs content`).toBe(false);
    }
    // Прапор не дрібніший за читабельний мінімум і не росте з кількістю поясів.
    const f = L.single?.f ?? L.chain!.f;
    expect(f, where).toBeGreaterThanOrEqual(ratio === 'story' ? 40 : 28);
    return f;
  }

  it('fits every count 1..38 (min and max countries) in both formats: nothing out of bounds or overlapping', () => {
    for (const ratio of ['story', 'square'] as const) {
      for (const max of [true, false]) {
        let prev = Infinity;
        for (let n = 2; n <= 38; n++) {
          const f = check(ratio, n, max);
          expect(f, `${ratio} n=${n}: flag grows`).toBeLessThanOrEqual(prev);
          prev = f;
        }
        check(ratio, 1, max);
      }
    }
  });

  it('fits a 20-character nick with 38 zones', () => {
    for (const ratio of ['story', 'square'] as const) check(ratio, 38, true, 'Владислава-Мирослава');
  });

  it('keeps 38 slots in the chain', () => {
    expect(chainLayout(slotsOf(fullSchedule(38)), 936, 64).rows.flat()).toHaveLength(38);
  });

  it('draws 1, 2, 3, 5, 10, 20 and 38 zones and a long nick next to the passport card (SKETCH_DIR writes the files)', () => {
    const geometry = zonemap as unknown as ZoneMapGeometry;
    const dir = process.env.SKETCH_DIR;
    const read = (p: string) => readFileSync(join(process.cwd(), p));
    const flagSrc = (code: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(read(`public/flags/round/${code.toLowerCase()}.svg`).toString('utf8'))}`;
    const woff = (f: string) => `data:font/woff2;base64,${read(`public/brand/fonts/${f}`).toString('base64')}`;
    const fontStyle = dir ? shareFontStyle(woff('manrope-cyrillic.woff2'), woff('manrope-latin.woff2')) : '';
    const locale = (process.env.SKETCH_LOCALE ?? 'en') as 'en' | 'uk';
    const messages = JSON.parse(read(`messages/${locale}.json`).toString('utf8'));
    const t = createTranslator({ locale, messages, namespace: 'schedulePage.share' });
    const write = (name: string, svg: string) => {
      if (!dir) return;
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), svg);
    };
    for (const n of [1, 2, 3, 5, 10, 20, 38, 'long'] as const) {
      const z = n === 'long' ? 38 : n;
      const schedule = z === 1 ? ['evt_kiritimati_2027'] : fullSchedule(z);
      const slots = slotsOf(schedule);
      const flags: Record<string, string> = { ua: flagSrc('ua') };
      for (const s of slots) for (const c of s.flagCodes) flags[c] = flagSrc(c);
      const points = buildSchedulePath([], schedule, data, BEFORE);
      const map = { geometry, zoneStates: {}, visited: [], points };
      const countries = slots.reduce((k, s) => k + s.flagCodes.length, 0);
      const text = {
        kicker: t('kicker'),
        name: n === 'long' ? (locale === 'uk' ? 'Владислава-Мирослава' : 'Maximilian-Alexander') : 'Olena',
        nameFlag: 'ua',
        stats: t('stats', { zones: slots.length, countries }),
        host: 'time2fest.com',
        footer: t('footer'),
        single: { city: 'Kiritimati', time: t('single', { time: '12:00', zone: 'Kyiv' }) },
      };
      for (const ratio of ['story', 'square'] as const) {
        const svg = routeSvg(ratio, text, map, slots, flags, fontStyle);
        expect(svg).toContain('<svg');
        write(`route-${n}-${ratio}.svg`, svg);
      }
    }
    // Еталон поруч: «Поділитися шляхом» паспорта тим самим генератором.
    const met = buildSchedulePath([], fullSchedule(6), data, BEFORE).map((p) => ({ ...p, planned: false }));
    const pflags: Record<string, string> = {};
    for (const p of met) pflags[p.flagCode] = flagSrc(p.flagCode);
    const stats = [
      { value: '9', label: 'stamps' },
      { value: '8', label: 'countries' },
      { value: '3', label: 'continents' },
      { value: '6', label: 'zones' },
    ];
    for (const ratio of ['story', 'square'] as const) {
      write(
        `passport-route-${ratio}.svg`,
        summarySvg(ratio, { kicker: 'MY NEW YEARS · 2027', name: 'Olena', stats, route: 'Kiritimati → Auckland → Sydney', brand: 'Time2Fest · time2fest.com' }, { geometry, zoneStates: {}, visited: [], points: met }, Object.keys(pflags), pflags),
      );
    }
  });
});
