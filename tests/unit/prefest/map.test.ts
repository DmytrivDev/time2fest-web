import { describe, expect, it } from 'vitest';
import { buildDataset } from '@/lib/data/build';
import type { CountriesFile, ScheduleFile, StreamsFile } from '@/lib/data/types';
import countriesJson from '@/data/countries.json';
import scheduleJson from '@/data/schedule.json';
import streamsJson from '@/data/streams.json';
import { buildMapModel } from '@/lib/map/model';
import { prefestMapModel } from '@/lib/prefest/map';
import { buildPrefestModel } from '@/lib/prefest/model';


// Каталог `data/` без розповідей наборів — як у передсвятковій збірці (у тестах `rawData()` — дані святкової uk-збірки,
// де всі 246 країн уже з розповідями наборів, SPEC-22b ff2fe9e0).
const rawData = () =>
  buildDataset(
    scheduleJson as unknown as ScheduleFile,
    countriesJson as unknown as CountriesFile,
    streamsJson as unknown as StreamsFile,
  );

describe('prefestMapModel', () => {
  const data = rawData();
  const model = buildPrefestModel(data);
  const map = prefestMapModel(buildMapModel(data), (iso) => model.countriesByIso.get(iso)?.described ?? false);

  it('прибирає трансляції й події з поясів, країн і міст', () => {
    for (const z of map.zones) {
      expect(z.streams).toEqual([]);
      expect(z.streamCount).toBe(0);
      for (const c of z.countries) {
        expect(c.streams).toEqual([]);
        expect(c.eventIds).toEqual([]);
        expect(c.mainCity).toBeUndefined();
      }
    }
    expect(map.cities.every((c) => c.stream === 'none')).toBe(true);
  });

  it('традиції — лише в країн з описом', () => {
    const all = map.zones.flatMap((z) => z.countries);
    const fr = all.find((c) => c.iso === 'FR');
    const ad = all.find((c) => c.iso === 'AD');
    expect(fr?.described).toBe(true);
    expect(fr?.traditions?.length).toBeGreaterThan(0);
    expect(ad?.described).toBe(false);
    expect(ad?.traditions).toEqual([]);
  });
});
