// Сторінки країн з кількома поясами для скриптів збірки й перевірок (SPEC-24): дзеркало правила
// `packages/rules/src/pages/countryPages.ts` (`countryPages`) на файлах даних. Тест `tests/unit/prelaunch/redirects.test.ts`
// («модель сторінок країн у скриптах = правило countryPages») звіряє повну модель із правилом — розбіжність ламає тест.
import fs from 'node:fs';
import path from 'node:path';
import { root } from './routes.mjs';

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

const pagePath = (urlSlug, slug) => (slug ? `/country/${urlSlug}/${slug}/` : `/country/${urlSlug}/`);

/**
 * Усі країни зі сторінками: `{ iso, urlSlug, multi, pages: [{ slug, path, zoneId, regionId?, cityIds, main, zoneMain, unitKey }] }`.
 * `multi` — країна з кількома поясами (основа `/country/<urlSlug>/` — 301, сторінки поясів — `pages`).
 */
export function countryPageModels() {
  const schedule = readJson('data/schedule.json');
  const extras = readJson('data/prelaunch/countries.json').countries;
  const regions = new Map(readJson('data/prelaunch/regions.json').regions.map((r) => [r.id, r]));
  const midnight = new Map(schedule.zones.map((z) => [z.id, Date.parse(z.midnightUtc)]));
  const byIso = new Map();
  for (const z of schedule.zones)
    for (const c of z.countries)
      for (const city of c.cities)
        (byIso.get(c.iso) ?? byIso.set(c.iso, []).get(c.iso)).push({ ...city, zoneId: z.id });

  const out = [];
  for (const [iso, cities] of byIso) {
    const urlSlug = extras[iso]?.urlSlug;
    if (!urlSlug) continue;
    const zoneIds = [...new Set(cities.map((c) => c.zoneId))].sort((a, b) => midnight.get(a) - midnight.get(b));
    if (zoneIds.length < 2) {
      out.push({
        iso,
        urlSlug,
        multi: false,
        pages: [{ slug: null, path: pagePath(urlSlug), zoneId: zoneIds[0], cityIds: cities.map((c) => c.id), main: true, zoneMain: true, unitKey: iso }],
      });
      continue;
    }
    const mainCity = cities.find((c) => c.id === extras[iso]?.mainCityId);
    const groups = [];
    for (const zoneId of zoneIds) {
      const own = cities.filter((c) => c.zoneId === zoneId);
      const lead = own.find((c) => c.isCountryMain && c.pageSlug) ?? own.find((c) => c.pageSlug);
      const map = new Map();
      for (const c of own) {
        const slug = c.pageSlug ?? lead?.pageSlug ?? c.id;
        let g = map.get(slug);
        if (!g) map.set(slug, (g = { slug, zoneId, cities: [] }));
        if (c.regionId && !g.regionId) g.regionId = c.regionId;
        g.cities.push(c);
      }
      const rank = (g) => {
        const r = g.regionId !== undefined ? regions.get(g.regionId)?.order : undefined;
        if (r !== undefined) return r;
        return g.cities.some((c) => c.isCountryMain) ? -1 : 0;
      };
      const list = [...map.values()].sort((a, b) => rank(a) - rank(b) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
      for (const g of list) {
        g.cities.sort((a, b) => Number(!!b.isCountryMain) - Number(!!a.isCountryMain));
        groups.push(g);
      }
    }
    const mainSlug = (mainCity && groups.find((g) => g.cities.includes(mainCity))?.slug) ?? groups[0].slug;
    const firstOfZone = new Set(zoneIds.map((z) => groups.find((g) => g.zoneId === z).slug));
    const pages = groups.map((g) => {
      const main = g.slug === mainSlug;
      const zoneMain = firstOfZone.has(g.slug);
      const region = zoneMain ? null : g.regionId;
      return {
        slug: g.slug,
        path: pagePath(urlSlug, g.slug),
        zoneId: g.zoneId,
        ...(g.regionId ? { regionId: g.regionId } : {}),
        cityIds: g.cities.map((c) => c.id),
        main,
        zoneMain,
        unitKey: main ? iso : region ? `${iso}@${g.zoneId}@${region}` : `${iso}@${g.zoneId}`,
      };
    });
    out.push({ iso, urlSlug, multi: true, pages });
  }
  return out;
}
