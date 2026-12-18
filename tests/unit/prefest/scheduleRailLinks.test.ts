import { describe, expect, it } from 'vitest';
import { buildPrefestModel } from '@/lib/prefest/model';
import { PRELAUNCH_CELEBRATIONS } from '@/lib/prelaunch/celebrations';
import { getData } from '@/lib/data/load';
import { countryPagesOf, pageOfCity, pageOfZone } from '@/lib/pages/countryPages';
import { COUNTRY_EXTRAS } from '@/lib/prelaunch/site';

// «Графік святкування»: місто країни з кількома поясами веде на сторінку свого поясу/регіону (Лос-Анджелес, Гонолулу, Кірітіматі).
describe('schedule rail links', () => {
  it('points each celebration to its own zone page', () => {
    const data = getData();
    const model = buildPrefestModel(data, { celebrations: PRELAUNCH_CELEBRATIONS });
    const pathOf = (iso: string, zoneId: string) => {
      const c = model.celebrations.find((x) => x.iso === iso && x.zoneId === zoneId)!;
      const dc = data.countriesByIso.get(iso)!;
      const pages = countryPagesOf(data, dc, COUNTRY_EXTRAS[iso]?.urlSlug ?? dc.slug);
      return ((c.cityId ? pageOfCity(pages, c.cityId) : undefined) ?? pageOfZone(pages, zoneId))?.path;
    };
    const ny = pathOf('US', 'utc-0500');
    const la = pathOf('US', 'utc-0800');
    const hnl = pathOf('US', 'utc-1000');
    const kir = pathOf('KI', 'utc+1400');
    expect(new Set([ny, la, hnl]).size).toBe(3);
    expect(kir).toContain('/country/kiribati/');
    expect(kir).not.toContain('tarawa');
  });
});
