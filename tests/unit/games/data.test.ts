import { describe, expect, it } from 'vitest';
import levels from '@/content/games/levels.json';
import continents from '@/content/games/continents.json';
import searchNames from '@/content/games/search-names.json';
import { LOCALES } from '@/i18n/locales';
import { getData } from '@/lib/data/load';
import { gameUnits } from '@/lib/games/units';
import { fold, search, searchRows } from '@/lib/games/search';
import { sceneName } from '@/lib/games/types';
import { countryPagesOf } from '@/lib/pages/countryPages';
import places from '@/workers/edge/src/weatherPlaces.json';
// @ts-expect-error - скрипт без типів
import { searchNames as built } from '@/scripts/games/gen-names.mjs';

const data = getData();
const keys = [...data.countriesByIso.values()].flatMap((c) => countryPagesOf(data, c).map((p) => p.unitKey));
const units = gameUnits('en');

describe('дані ігор', () => {
  it('кожна сторінка країни - рівно в одному рівні, зайвих ключів немає', () => {
    const listed = [...levels.easy, ...levels.medium, ...levels.hard];
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...keys].sort());
    for (const k of [...Object.keys(levels.sceneSkip), ...Object.keys(levels.sceneCity)]) expect(listed).toContain(k);
  });

  it('кожна одиниця має сцену, континент і місце в погоді', () => {
    expect(units.map((u) => u.key).sort()).toEqual([...keys].sort());
    const known = JSON.stringify(places);
    for (const u of units) expect(known, u.key).toContain(`"${u.weather}"`);
    const isos = Object.values(continents.countries).flatMap((s) => s.split(' '));
    expect(new Set(isos).size).toBe(isos.length);
  });

  it('у жодної пари одиниць немає однакової сцени', () => {
    expect(new Set(units.map((u) => u.scene.full)).size).toBe(units.length);
  });

  it('назви різні в усіх мовах - відповідь однозначна', () => {
    for (const l of LOCALES) {
      const names = gameUnits(l).map(sceneName);
      expect(names.filter((n, i) => names.indexOf(n) !== i), l).toEqual([]);
    }
  });

  it('файл назв для пошуку свіжий (`node scripts/games/gen-names.mjs`)', () => {
    expect(searchNames).toEqual(built());
  });
});

describe('пошук одиниці', () => {
  const rows = searchRows(units, 'en');
  const first = (q: string) => search(rows, q)[0]?.key;
  it('знаходить країну будь-якою з 4 мов, без наголосів і регістру', () => {
    for (const q of ['Germany', 'німеччина', 'ALEMANIA', 'allemagne']) expect(first(q), q).toBe('DE');
    for (const q of ["Côte d'Ivoire", 'cote divoire', 'Кот-д’Івуар']) expect(first(q), q).toBe('CI');
    expect(first('usa')).toMatch(/^US/);
    expect(first('велика британія')).toBe('GB');
  });
  it('знаходить за містом і за «країна місто»', () => {
    expect(first('Novosibirsk')).toBe('RU@utc+0700');
    expect(first('росія новосиб')).toBe('RU@utc+0700');
    expect(first('чикаго')).toBe('US@utc-0600');
    expect(first('Prague')).toBe('CZ');
  });
  it('порожній запит - увесь список за абеткою; нісенітниця - нічого', () => {
    expect(search(rows, ' ')).toHaveLength(units.length);
    expect(search(rows, 'qqqq')).toEqual([]);
    // Збіг усередині слова не засмічує список: «пол» - не Лівія (Триполі) й не США (Сполучені).
    expect([...new Set(search(rows, 'пол').map((u) => u.iso))]).toEqual(['PL', 'PF']);
    expect(fold('Їжак')).toBe('їжак');
  });
});
