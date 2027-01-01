/** Подарунки після свята (власник 2027-01-01): картка з прапорами й плакат А3 - на плакаті є кожне місто. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import geometry from '@/data/zonemap.json';
import { getData } from '@/lib/data/load';
import type { ZoneMapGeometry } from '@/lib/map/model';
import { giftCardSvg, posterSvg } from '@/lib/passport/memoryImage';
import { passportStamps } from '@/lib/passport/passport';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';

const data = getData();
const at = Date.parse('2027-01-02T00:00:00Z');
const made = (n: number) => {
  const stamps = [...data.eventsById.values()]
    .slice(0, n)
    .map((e) => ({ eventId: e.id, countryIso: e.countryIso, cityName: '', illustrationId: 'generic', grantedAt: at, presenceSource: 'room' as const }));
  const rows = passportStamps(stamps, data);
  const codes = [...new Set(rows.map((r) => r.flagCode))];
  const flags = Object.fromEntries(
    codes.map((c) => [c, `data:image/svg+xml;base64,${fs.readFileSync(`public/flags/round/${c.toLowerCase()}.svg`).toString('base64')}`]),
  );
  return { rows, codes, flags, points: buildSchedulePath(stamps, [], data, at) };
};
// Для перегляду очима: `T2F_MEMORY_OUT=<тека>` - зберегти SVG.
const OUT = process.env.T2F_MEMORY_OUT;
const save = (name: string, svg: string) => {
  if (OUT) fs.writeFileSync(`${OUT}/${name}.svg`, svg);
};

describe('картка-подарунок', () => {
  it.each([2, 7, 60])('%i штампів: число й прапори, зайві - у «+N»', (n) => {
    const { rows, codes, flags } = made(n);
    const text = { kicker: 'НОВИЙ РІК 2027', line: 'Нових років за одне свято', sub: 'разом із Time2Fest', brand: 'time2fest.com' };
    for (const ratio of ['story', 'square'] as const) {
      const svg = giftCardSvg(ratio, text, rows.length, codes, flags);
      save(`gift-${ratio}-${n}`, svg);
      expect(svg).toContain(`>${rows.length}</text>`);
      const shown = svg.match(/<image /g)?.length ?? 0;
      const more = Number(/>\+(\d+)</.exec(svg)?.[1] ?? 0);
      expect(shown + more).toBe(codes.length);
    }
  });
});

describe('плакат', () => {
  it.each([2, 12, 200])('%i міст: кожне на аркуші', (n) => {
    const { rows, flags, points } = made(n);
    const stats = [
      { value: String(rows.length), label: 'штампів' },
      { value: '9', label: 'країн' },
      { value: '4', label: 'континенти' },
      { value: '7', label: 'поясів' },
    ];
    const svg = posterSvg(
      { kicker: 'Мій Новий рік 2027', name: 'Олена <b>', stats, route: '', brand: 'Time2Fest · time2fest.com' },
      { geometry: geometry as unknown as ZoneMapGeometry, zoneStates: {}, visited: rows.map((r) => ({ zoneId: r.zoneId, iso: r.countryIso })), points },
      rows.map((r) => ({ city: r.city, country: r.country, flagCode: r.flagCode, time: '12:00' })),
      flags,
    );
    save(`poster-${n}`, svg);
    expect(svg.match(/<image /g)?.length).toBe(rows.length);
    expect(svg).not.toContain('<b>');
    const ys = [...svg.matchAll(/<image [^>]*y="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys)).toBeLessThan(2382 - 170);
  });
});
