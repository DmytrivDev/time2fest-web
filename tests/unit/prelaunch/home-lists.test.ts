// Передстартова головна (рішення власника 2026-12-02): графік святкувань — 18 міст; «Як світ зустрічає» — 8 країн.
import { describe, expect, it } from 'vitest';
import storiesEn from '@/data/prelaunch/content/en.json';
import storiesEs from '@/data/prelaunch/content/es.json';
import storiesFr from '@/data/prelaunch/content/fr.json';
import storiesUk from '@/data/prelaunch/content/uk.json';
import namesEn from '@/data/prelaunch/names/en.json';
import namesEs from '@/data/prelaunch/names/es.json';
import namesFr from '@/data/prelaunch/names/fr.json';
import { getData } from '@/lib/data/load';
import { FEATURED_ISOS, featuredCards, soonFlagIsos } from '@/lib/prefest/countryCards';
import { buildPrefestModel, MAIN_CELEBRATIONS } from '@/lib/prefest/model';
import { PRELAUNCH_CELEBRATIONS } from '@/lib/prelaunch/celebrations';
import { countryPath, localeHref } from '@/lib/prelaunch/href';
import { COUNTRY_EXTRAS, labelFor, localizeDataset, type SiteData } from '@/lib/prelaunch/site';

const SITES: SiteData[] = [
  { locale: 'uk', names: null, stories: storiesUk },
  { locale: 'en', names: namesEn, stories: storiesEn },
  { locale: 'es', names: namesEs, stories: storiesEs },
  { locale: 'fr', names: namesFr, stories: storiesFr },
];
const base = getData();
const build = (site: SiteData) =>
  buildPrefestModel(localizeDataset(base, site), {
    locale: site.locale,
    href: (c) => localeHref(site.locale, countryPath(COUNTRY_EXTRAS[c.iso]!.urlSlug), true),
    mainCityId: (iso) => COUNTRY_EXTRAS[iso]?.mainCityId,
    label: labelFor(base, site),
    celebrations: PRELAUNCH_CELEBRATIONS,
  });

/** Очікуваний графік: зсув UTC (хв) → місто. */
const EXPECTED: readonly [number, string][] = [
  [840, 'Кірітіматі'], [780, 'Окленд'], [660, 'Сідней'], [540, 'Токіо'], [480, 'Гонконг'], [420, 'Бангкок'],
  [330, 'Нью-Делі'], [240, 'Дубай'], [180, 'Стамбул'], [120, 'Київ'], [60, 'Париж'], [0, 'Лондон'],
  [-60, 'Прая'], [-180, 'Ріо-де-Жанейро'], [-300, 'Нью-Йорк'], [-360, 'Мехіко'], [-480, 'Лос-Анджелес'], [-600, 'Гонолулу'],
];

describe('графік святкувань передстарту', () => {
  const uk = build(SITES[0]!);

  it('18 карток, по одній на пояс, у порядку півночі', () => {
    expect(uk.celebrations).toHaveLength(18);
    expect(uk.celebrations.map((c) => c.city)).toEqual(EXPECTED.map(([, city]) => city));
    expect(uk.celebrations.map((c) => uk.zonesById.get(c.zoneId)!.offsetMinutes)).toEqual(EXPECTED.map(([m]) => m));
    expect(new Set(uk.celebrations.map((c) => c.zoneId)).size).toBe(18);
    const ms = uk.celebrations.map((c) => c.midnightMs);
    expect(ms).toEqual([...ms].sort((a, b) => a - b));
  });

  it('північ — рівно місцева 00:00 нового року за зсувом поясу', () => {
    for (const c of uk.celebrations) {
      const offset = uk.zonesById.get(c.zoneId)!.offsetMinutes;
      const local = new Date(c.midnightMs + offset * 60_000);
      expect([local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), local.getUTCHours(), local.getUTCMinutes()]).toEqual([2027, 0, 1, 0, 0]);
    }
  });

  it('Берліна й Рима немає; Париж — єдиний у поясі +1', () => {
    const cities = uk.celebrations.map((c) => c.city);
    expect(cities).not.toContain('Берлін');
    expect(cities).not.toContain('Рим');
    expect(uk.celebrations.filter((c) => c.zoneId === 'utc+0100').map((c) => c.city)).toEqual(['Париж']);
  });

  it.each(SITES)('назви міст і пам’яток є мовою $locale', (site) => {
    const m = build(site);
    expect(m.celebrations).toHaveLength(18);
    const cyrillic = /[А-Яа-яІіЇїЄєҐґ]/;
    for (const c of m.celebrations) {
      expect(c.city.trim(), c.zoneId).not.toBe('');
      expect(c.place.trim(), c.zoneId).not.toBe('');
      if (site.locale !== 'uk') {
        expect(cyrillic.test(c.city), `${site.locale} ${c.city}`).toBe(false);
        expect(cyrillic.test(c.place), `${site.locale} ${c.place}`).toBe(false);
      }
    }
    // Чотири мови дають різні назви хоча б для міст, що пишуться по-різному (Мехіко/Київ тощо).
    if (site.locale === 'es') expect(m.celebrations.find((c) => c.iso === 'MX')?.city).toBe('Ciudad de México');
    if (site.locale === 'en') expect(m.celebrations.find((c) => c.iso === 'UA')?.city).toBe('Kyiv');
  });

  it('сайт свята (MAIN_CELEBRATIONS) не змінено: 11 карток', () => {
    expect(MAIN_CELEBRATIONS).toHaveLength(11);
  });
});

describe('«Як світ зустрічає Новий рік» на передстарті', () => {
  it('список — вісім країн власника', () => {
    expect(FEATURED_ISOS).toEqual(['NZ', 'AU', 'JP', 'AE', 'FR', 'GB', 'BR', 'US']);
  });

  it.each(SITES)('картки ($locale): вісім країн за порядком півночі', (site) => {
    const m = build(site);
    const cards = featuredCards(m.described);
    expect(cards.map((c) => c.iso)).toEqual([...FEATURED_ISOS]);
    const zoneIndex = cards.map((c) => m.zonesById.get((c.main ?? c.zones[0])!.zoneId)!.index);
    expect(zoneIndex).toEqual([...zoneIndex].sort((a, b) => a - b));
  });

  it('країна без опису випадає зі списку, решта лишається в порядку', () => {
    const m = build(SITES[0]!);
    expect(featuredCards(m.described.filter((c) => c.iso !== 'JP')).map((c) => c.iso)).toEqual(['NZ', 'AU', 'AE', 'FR', 'GB', 'BR', 'US']);
  });

  it('прапори «Скоро» рахуються за описаними країнами', () => {
    expect(soonFlagIsos(['UA', 'DE']).slice(0, 1)).toEqual(['IT']);
    // Усі вісім країн списку вже описані — серед кандидатів «Скоро» лишаються лише інші (UA, DE, IT, ES).
    expect(soonFlagIsos(FEATURED_ISOS)).toEqual(['UA', 'DE', 'IT']);
  });
});
