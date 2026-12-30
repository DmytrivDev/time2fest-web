/**
 * «Поділитися маршрутом» (2026-12-18): сторінка за коротким посиланням і картка маршруту.
 * Гарантія — правило розкладу (`docs/site/schedule.md`, «Правило розкладу картки»); тест — страховка: кожне число
 * поясів 1–38 з мінімумом і максимумом країн, найширші й найвужчі ряди, 500 випадкових комбінацій з фіксованим seed, 4 мови, ніки від 1 до 20 знаків і найширші літери, без ніка, невідомий прапор, найдовші міста.
 * У кожній: усе в кадрі з відступом, блоки не перекриваються, прапор не менший за поріг, текст уміщено (менший кегль
 * або «…»), генератор не падає. `SKETCH_DIR` — ще й SVG для перегляду очима (`SKETCH_LOCALE`, `SKETCH_RANDOM=1`).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import zonemap from '@/data/zonemap.json';
import { getData } from '@/lib/data/load';
import type { ZoneMapGeometry } from '@/lib/map/model';
import { summarySvg } from '@/lib/passport/summaryImage';
import { placeIso, scheduledCountries, zoneCountryIsos as zonePlaces } from '@/lib/schedule/countryZone';
import { ROUTE_BG_SRC, intersects, routeLayout, routeSvg, type Box, type RouteImageText, type RouteLayout, type RouteSlot } from '@/lib/schedule/routeImage';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import { sharedRouteOf, shareIdFromPath } from '@/lib/schedule/sharedRoute';
import { shareFontStyle } from '@/lib/share/shareFont';
import { textWidth } from '@/lib/share/textFit';

const data = getData();
const BEFORE = Date.parse('2026-12-20T12:00:00Z');
const read = (p: string) => readFileSync(join(process.cwd(), p));
const geometry = zonemap as unknown as ZoneMapGeometry;
/** Для розкладу мапі потрібні лише пропорції; точки маршруту на розклад не впливають. */
const MAP = { geometry, zoneStates: {}, visited: [], points: [] };

/** Країни поясу (регіони США - одна країна, один прапор). */
const zoneCountryIsos = (zoneId: string, d = data) => [...new Set(zonePlaces(zoneId, d).map(placeIso))];

/** Пояси за північчю з кодами прапорів їхніх країн (до 4 — стільки вміщує слот). */
const ZONES = [...data.zones]
  .sort((a, b) => a.midnightMs - b.midnightMs)
  .map((z) => ({ zoneId: z.id, codes: zoneCountryIsos(z.id, data).slice(0, 4).map((iso) => data.countriesByIso.get(iso)!.flagCode) }))
  .filter((z) => z.codes.length > 0);

function fullSchedule(zoneLimit: number): string[] {
  const out: string[] = [];
  for (const z of [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs).slice(0, zoneLimit)) {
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

// ── Простір комбінацій ────────────────────────────────────────────────────────────────────────────────────────────

const LOCALES = ['uk', 'en', 'es', 'fr'] as const;
type Locale = (typeof LOCALES)[number];
const T = Object.fromEntries(
  LOCALES.map((l) => [l, createTranslator({ locale: l, messages: JSON.parse(read(`messages/${l}.json`).toString('utf8')), namespace: 'schedulePage.share' })]),
) as Record<Locale, ReturnType<typeof createTranslator>>;

/** Найдовша (найширша шрифтом картки) назва міста кожною мовою. */
const LONGEST_CITY: Record<Locale, string> = Object.fromEntries(
  LOCALES.map((l) => {
    const names = l === 'uk' ? data.cities.map((c) => c.name.uk) : Object.values(JSON.parse(read(`data/prelaunch/names/${l}.json`).toString('utf8')).cities as Record<string, string>);
    return [l, names.reduce((a, b) => (textWidth(b, 1) > textWidth(a, 1) ? b : a))];
  }),
) as Record<Locale, string>;

/** Ніки: 1 знак, 20 знаків, найширші літери, без ніка (`null` — «Traveller» без прапора). */
const NICKS: (string | null)[] = ['A', 'Ш', 'Olena', 'Владислава-Мирослава', 'ШЩШЩШЩШЩШЩШЩШЩШЩШЩШЩ', 'WMWMWMWMWMWMWMWMWMWM', 'ЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩ', null];
/** Прапор біля ніку: є, невідомий код (сіре коло), немає. */
const NICK_FLAGS = ['ua', 'zz', null] as const;

interface Combo {
  ratio: 'story' | 'square';
  slots: RouteSlot[];
  locale: Locale;
  nick: string | null;
  nickFlag: string | null;
  label: string;
}

function textOf(c: Combo): RouteImageText {
  const t = T[c.locale];
  const countries = c.slots.reduce((k, s) => k + s.flagCodes.length, 0);
  return {
    kicker: t('kicker'),
    name: c.nick ?? t('traveller'),
    nameFlag: c.nick ? c.nickFlag : null,
    stats: t('stats', { zones: c.slots.length, countries }),
    host: 'time2fest.com',
    footer: t('footer'),
    ...(c.slots.length === 1 ? { single: { city: LONGEST_CITY[c.locale], time: t('single', { time: '12:00', zone: 'Port-au-Prince' }) } } : {}),
  };
}

const inside = (b: Box, L: RouteLayout) => b.x >= L.margin - 0.5 && b.y >= L.margin - 0.5 && b.x + b.w <= L.w - L.margin + 0.5 && b.y + b.h <= L.h - L.margin + 0.5;

/** Усі вимоги до однієї картки; повертає перелік порушень (порожній — усе гаразд). */
function problems(c: Combo, render = false): { issues: string[]; L: RouteLayout } {
  const text = textOf(c);
  const issues: string[] = [];
  const L = routeLayout(c.ratio, text, MAP, c.slots);
  if (render) {
    const svg = routeSvg(c.ratio, text, { ...MAP, points: [] }, c.slots, {});
    if (/NaN|undefined|Infinity/.test(svg)) issues.push('svg has NaN/undefined');
  }
  const header: [string, Box][] = [
    ['chip', L.chip.pill],
    ['name', L.name],
    ['stats', L.stats],
  ];
  const bottom: [string, Box][] = [
    ['host', L.host],
    ['footer', L.footer],
  ];
  const cells: [string, Box][] = [
    ...L.flagBoxes.map((b, i): [string, Box] => [`cell${i}`, b]),
    ...L.arrowBoxes.map((b, i): [string, Box] => [`arrow${i}`, b]),
    ...(L.single ? ([['city', L.single.city], ['time', L.single.time]] as [string, Box][]) : []),
  ];
  const map: [string, Box][] = L.mapBounds ? [['map', L.mapBounds]] : [];
  if (!L.mapBounds) issues.push('no map');
  const all = [...header, ...bottom, ...map, ...cells];
  for (const [n, b] of all) if (!inside(b, L)) issues.push(`${n} out of frame`);
  // Ніщо ні з чим не перекривається: блоки між собою, рядки в шапці й унизу, клітинки й стрілки ланцюжка (задумане
  // накладання прапорів одного поясу — всередині однієї клітинки).
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) if (intersects(all[i]![1], all[j]![1])) issues.push(`${all[i]![0]} overlaps ${all[j]![0]}`);
  // Прапор не менший за поріг; усі пояси показано (або «+N» — запобіжник; рахуємо окремо).
  if (L.single) {
    if (L.single.f < 40) issues.push(`single flag ${L.single.f}`);
  } else if (L.chain) {
    if (L.chain.f < L.floor) issues.push(`flag ${L.chain.f} < ${L.floor}`);
    const shown = L.chain.rows.flat().filter((x) => x.slot >= 0).length;
    if (shown + L.chain.more !== c.slots.length) issues.push('slots lost');
    if (L.flagBoxes.length !== L.chain.rows.flat().length) issues.push('cells lost');
  } else issues.push('no chain');
  // Текст уміщено: або цілий, або скорочений з «…» (і тоді коротший за оригінал).
  const texts: [string, { text: string }, string][] = [
    ['kicker', L.chip, text.kicker],
    ['name', L.name, text.name],
    ['stats', L.stats, text.stats],
    ['host', L.host, text.host],
    ['footer', L.footer, text.footer],
    ...(L.single && text.single ? ([['city', L.single.city, text.single.city], ['time', L.single.time, text.single.time]] as [string, { text: string }, string][]) : []),
  ];
  for (const [n, got, want] of texts) if (got.text !== want && !(got.text.endsWith('…') && got.text.length <= want.length)) issues.push(`${n} text mangled`);
  return { issues, L };
}

/** Детермінований генератор (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCombo(r: () => number, i: number): Combo {
  const k = 1 + Math.floor(r() * ZONES.length);
  const picked = ZONES.filter(() => r() < k / ZONES.length);
  const zones = picked.length ? picked : [ZONES[Math.floor(r() * ZONES.length)]!];
  const slots = zones.map((z) => ({ zoneId: z.zoneId, flagCodes: z.codes.slice(0, 1 + Math.floor(r() * z.codes.length)) }));
  const locale = LOCALES[Math.floor(r() * LOCALES.length)]!;
  const nick = NICKS[Math.floor(r() * NICKS.length)]!;
  const nickFlag = NICK_FLAGS[Math.floor(r() * NICK_FLAGS.length)]!;
  return { ratio: r() < 0.5 ? 'story' : 'square', slots, locale, nick, nickFlag, label: `random#${i}` };
}

const pattern = (n: number, count: (i: number, max: number) => number) =>
  ZONES.slice(0, n).map((z, i) => ({ zoneId: z.zoneId, flagCodes: z.codes.slice(0, Math.max(1, Math.min(z.codes.length, count(i, z.codes.length)))) }));

describe('route card: every combination fits', () => {
  const failures: string[] = [];
  let checked = 0;
  let fallbacks = 0;
  const run = (c: Combo, render = false) => {
    checked += 1;
    let res: ReturnType<typeof problems>;
    try {
      res = problems(c, render);
    } catch (e) {
      failures.push(`${c.label} ${c.ratio} ${c.locale}: threw ${(e as Error).message}`);
      return null;
    }
    if (res.L.chain?.more) fallbacks += 1;
    if (res.issues.length) failures.push(`${c.label} ${c.ratio} ${c.locale} nick=${c.nick}: ${res.issues.slice(0, 4).join('; ')}`);
    return res.L;
  };
  const report = () => expect(failures.slice(0, 15), `${failures.length} of ${checked} failed`).toEqual([]);

  it('1..38 zones with min and max countries, both formats, 4 languages; flag never grows with more zones', () => {
    for (const ratio of ['story', 'square'] as const)
      for (const max of [true, false])
        for (const locale of LOCALES) {
          let prev = Infinity;
          for (let n = 1; n <= ZONES.length; n++) {
            const L = run({ ratio, slots: pattern(n, (_, m) => (max ? m : 1)), locale, nick: 'Владислава-Мирослава', nickFlag: 'ua', label: `n=${n} ${max ? 'max' : 'min'}` }, n % 7 === 0);
            if (L?.chain && n > 1) {
              expect(L.chain.f, `${ratio} ${locale} n=${n}: flag grows`).toBeLessThanOrEqual(prev);
              prev = L.chain.f;
            }
          }
        }
    report();
    expect(fallbacks, 'real schedules never need «+N»').toBe(0);
  });

  it('widest and narrowest rows: all 4, all 1, alternating 4/1 and 1/4, at every length', () => {
    const kinds: [string, (i: number, m: number) => number][] = [
      ['all4', (_, m) => m],
      ['all1', () => 1],
      ['4/1', (i, m) => (i % 2 ? 1 : m)],
      ['1/4', (i, m) => (i % 2 ? m : 1)],
    ];
    for (const ratio of ['story', 'square'] as const)
      for (const [label, count] of kinds) for (let n = 1; n <= ZONES.length; n++) run({ ratio, slots: pattern(n, count), locale: 'uk', nick: 'ШЩШЩШЩШЩШЩШЩШЩШЩШЩШЩ', nickFlag: 'ua', label: `${label} n=${n}` });
    report();
  });

  it('every nick (1..20 chars, widest letters, none) and nick flag (known, unknown, none) in 4 languages', () => {
    for (const ratio of ['story', 'square'] as const)
      for (const locale of LOCALES)
        for (const nick of NICKS)
          for (const nickFlag of NICK_FLAGS)
            for (const n of [1, 2, 19, 38]) run({ ratio, slots: pattern(n, (_, m) => m), locale, nick, nickFlag, label: `nick n=${n}` }, true);
    report();
  });

  it('one zone with the longest city name in every language, 1..4 countries', () => {
    for (const ratio of ['story', 'square'] as const)
      for (const locale of LOCALES)
        for (const z of ZONES.filter((x) => x.codes.length >= 4).slice(0, 1).concat(ZONES.slice(0, 1)))
          for (let k = 1; k <= z.codes.length; k++) {
            const L = run({ ratio, slots: [{ zoneId: z.zoneId, flagCodes: z.codes.slice(0, k) }], locale, nick: 'WMWMWMWMWMWMWMWMWMWM', nickFlag: 'ua', label: `single ${k}` }, true);
            expect(L?.single, `${ratio} ${locale}: single layout`).toBeTruthy();
          }
    report();
  });

  it('500 random combinations (seed 2027) in both formats: random zones, countries per zone, language and nick', () => {
    const r = rng(2027);
    for (let i = 0; i < 500; i++) {
      const c = randomCombo(r, i);
      run(c, i % 25 === 0);
      run({ ...c, ratio: c.ratio === 'story' ? 'square' : 'story' });
    }
    report();
  });

  it('safety net: more slots than any real schedule fall back to «+N» instead of breaking', () => {
    const huge = Array.from({ length: 90 }, (_, i) => ({ zoneId: `z${i}`, flagCodes: ['ua', 'pl', 'de', 'fr'] }));
    for (const ratio of ['story', 'square'] as const) {
      const L = run({ ratio, slots: huge, locale: 'en', nick: 'Olena', nickFlag: 'ua', label: 'huge' }, true);
      expect(L?.chain?.more, ratio).toBeGreaterThan(0);
    }
    report();
    // Підсумок одним рядком (без друку кожної комбінації).
    console.log(`route card: ${checked} cards checked, ${failures.length} failed, «+N» used ${fallbacks}×`);
  });
});

// ── Еталони для перегляду очима ───────────────────────────────────────────────────────────────────────────────────

describe('route card sketches (SKETCH_DIR writes the files)', () => {
  it('draws 1, 2, 3, 5, 10, 20 and 38 zones, a long nick, the passport card and 20 random cards', () => {
    const dir = process.env.SKETCH_DIR;
    if (!dir) return;
    const flagSrc = (code: string) => {
      try {
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(read(`public/flags/round/${code.toLowerCase()}.svg`).toString('utf8'))}`;
      } catch {
        return '';
      }
    };
    const woff = (f: string) => `data:font/woff2;base64,${read(`public/brand/fonts/${f}`).toString('base64')}`;
    const fontStyle = shareFontStyle(woff('manrope-cyrillic.woff2'), woff('manrope-latin.woff2'));
    const bg = (ratio: 'story' | 'square') => `data:image/webp;base64,${read(`public${ROUTE_BG_SRC[ratio]}`).toString('base64')}`;
    const locale = (process.env.SKETCH_LOCALE ?? 'en') as Locale;
    const t = T[locale];
    mkdirSync(dir, { recursive: true });
    const write = (name: string, svg: string) => writeFileSync(join(dir, name), svg);
    const flagsFor = (codes: readonly string[]) => Object.fromEntries(codes.map((c) => [c, flagSrc(c)]).filter(([, v]) => v));

    if (process.env.SKETCH_RANDOM) {
      const r = rng(2027);
      for (let i = 0; i < 20; i++) {
        const c = randomCombo(r, i);
        const text = textOf(c);
        const schedule = c.slots.flatMap((s) => s.flagCodes.map((code) => data.events.find((e) => e.zoneId === s.zoneId && data.countriesByIso.get(e.countryIso)?.flagCode === code)?.id ?? '')).filter(Boolean);
        const map = { geometry, zoneStates: {}, visited: [], points: buildSchedulePath([], schedule, data, BEFORE) };
        const flags = flagsFor([...c.slots.flatMap((s) => s.flagCodes), ...(text.nameFlag ? [text.nameFlag] : [])]);
        write(`random-${String(i + 1).padStart(2, '0')}-${c.locale}-${c.ratio}-${c.slots.length}z.svg`, routeSvg(c.ratio, text, map, c.slots, flags, fontStyle, bg(c.ratio)));
      }
      return;
    }

    for (const n of [1, 2, 3, 5, 10, 20, 38, 'long'] as const) {
      const z = n === 'long' ? 38 : n;
      const schedule = z === 1 ? ['evt_kiritimati_2027'] : fullSchedule(z);
      const slots = slotsOf(schedule);
      const flags = flagsFor(['ua', ...slots.flatMap((s) => s.flagCodes)]);
      const map = { geometry, zoneStates: {}, visited: [], points: buildSchedulePath([], schedule, data, BEFORE) };
      const countries = slots.reduce((k, s) => k + s.flagCodes.length, 0);
      const text: RouteImageText = {
        kicker: t('kicker'),
        name: n === 'long' ? (locale === 'uk' ? 'Владислава-Мирослава' : 'Maximilian-Alexander') : 'Olena',
        nameFlag: 'ua',
        stats: t('stats', { zones: slots.length, countries }),
        host: 'time2fest.com',
        footer: t('footer'),
        single: { city: data.citiesById.get('kiritimati')?.name.uk ?? 'Kiritimati', time: t('single', { time: '12:00', zone: locale === 'uk' ? 'Київ' : 'Kyiv' }) },
      };
      for (const ratio of ['story', 'square'] as const) write(`route-${n}-${ratio}.svg`, routeSvg(ratio, text, map, slots, flags, fontStyle, bg(ratio)));
      if (n === 10) write('route-10-story-plain.svg', routeSvg('story', text, map, slots, flags, fontStyle));
    }
    // Еталон поруч: «Поділитися шляхом» паспорта тим самим генератором.
    const met = buildSchedulePath([], fullSchedule(6), data, BEFORE).map((p) => ({ ...p, planned: false }));
    const pflags = flagsFor(met.map((p) => p.flagCode));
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
