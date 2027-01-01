/** Подарунки після свята (власник 2027-01-01): картка з гірляндами, два плакати - на них є кожне місто, посвідчення, архів і календар. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import geometry from '@/data/zonemap.json';
import { getData } from '@/lib/data/load';
import type { ZoneMapGeometry } from '@/lib/map/model';
import { crc32, nextYearIcs, zipStore } from '@/lib/passport/memoryFiles';
import { giftCardSvg, memberSvg, posterMap, posterSvg, shortCity } from '@/lib/passport/memoryImage';
import { passportStamps } from '@/lib/passport/passport';

const data = getData();
const made = (n: number) => {
  const stamps = [...data.eventsById.values()]
    .slice(0, n)
    .map((e) => ({ eventId: e.id, countryIso: e.countryIso, cityName: '', illustrationId: 'generic', grantedAt: 1, presenceSource: 'room' as const }));
  const rows = passportStamps(stamps, data);
  const codes = [...new Set(rows.map((r) => r.flagCode))];
  return { rows, codes, flags: Object.fromEntries(codes.map((c) => [c, 'data:image/svg+xml,x'])) };
};
const base = { bg: 'data:image/webp,x', fontCss: '', logo: 'data:image/svg+xml,x' };
// Для перегляду назв: `T2F_CITY_OUT=<файл>` - міста подій мовою збірки, як на плакаті.
const OUT = process.env.T2F_CITY_OUT;
if (OUT) fs.writeFileSync(OUT, [...new Set([...data.eventsById.values()].map((e) => shortCity(data.citiesById.get(e.cityId)?.name.uk ?? '?')))].join('\n'));

describe('картка-подарунок', () => {
  it.each([1, 2, 29, 208])('%i штампів: число й прапор кожної країни', (n) => {
    const { rows, codes, flags } = made(n);
    for (const format of ['story', 'square'] as const) {
      const svg = giftCardSvg({ ...base, format, kicker: 'НОВИЙ РІК 2027', line: 'Нових років <b>', count: rows.length, codes, flags });
      expect(svg).toContain(`>${rows.length}</text>`);
      // тло й логотип - ще дві картинки
      expect(svg.match(/<image /g)?.length).toBe(codes.length + 2);
      expect(svg).not.toContain('<b>');
    }
  });
});

describe('плакат', () => {
  it.each([1, 2, 29, 208])('%i міст: кожне на аркуші в обох стилях', (n) => {
    const { rows, flags } = made(n);
    const map = posterMap(geometry as unknown as ZoneMapGeometry, rows);
    expect(map.points).toHaveLength(rows.length);
    expect(map.hit).not.toBe('');
    for (const [x, y] of map.points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(map.width + 1);
      expect(Number.isFinite(y)).toBe(true);
    }
    for (const style of ['garland', 'paper'] as const) {
      const svg = posterSvg({
        ...base,
        style,
        title: 'Мій Новий рік 2027',
        name: 'Олена <i>',
        stats: [{ value: rows.length, label: 'штампів' }],
        cities: rows.map((r) => ({ city: shortCity(r.city), country: r.country, flagCode: r.flagCode, time: '12:00' })),
        flags,
        map,
      });
      expect(svg.match(/<image /g)?.length).toBe(rows.length + 2);
      expect(svg).not.toContain('<i>');
    }
  });
  it('назва міста - звична й коротка', () => {
    expect(shortCity('Région métropolitaine de São Paulo')).toBe('São Paulo');
    expect(shortCity('arrondissement de Pankow')).toBe('Pankow');
    expect(shortCity('Grand Buenos Aires')).toBe('Buenos Aires');
    expect(shortCity('Kiev')).toBe('Kyiv');
    expect(shortCity('Рейк’явік')).toBe('Рейк’явік');
  });
});

describe('посвідчення й файли', () => {
  it('ім’я екрановано, без штампів рядка результату немає', () => {
    const text = { kind: 'Новорічний пас', title: 'Перший сезон', result: '', nameLabel: 'Пас на ім’я', name: '<script>', untilLabel: 'Діє до', until: '15 січня 2028' };
    const svg = memberSvg(text, '');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg.match(/<text /g)).toHaveLength(6);
  });
  it('архів: підпис, кількість файлів, контрольна сума', async () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
    const size = zipStore([
      { name: 'a.txt', bytes },
      { name: 'b.txt', bytes },
    ]).size;
    expect(size).toBe(2 * (30 + 5 + 9) + 2 * (46 + 5) + 22);
  });
  it('подія календаря - 31 грудня 2027, рядки не довші за 75 байтів', () => {
    const ics = nextYearIcs('Новий рік 2028 на Time2Fest', 'Платити ще раз не треба. 31 грудня 2027 зайди у свій акаунт: графік, нагадування й переклад чату.', 'https://time2fest.com/uk/');
    expect(ics).toContain('DTSTART;VALUE=DATE:20271231');
    for (const l of ics.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
});
