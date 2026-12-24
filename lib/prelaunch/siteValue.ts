/**
 * Дані блоків головної time2fest.com (`components/prefest`) мовою сторінки: каталог, модель і `PrefestSite` (адреси, фото,
 * міста поясів). Одне джерело для передстартового сайту (`components/prelaunch/SiteProvider`, адреси з мовою) і святкової
 * головної повного сайту (`components/home/FestiveHome`, адреси без мови: `basePath` збірки додає `next/link`) —
 * правки блоків лягають на обидва стани однаково (SPEC-22b, рішення власника 2026-12-22).
 */
import mediaJson from '@/data/prelaunch/media.json';
import type { MediaItem, PrefestSite } from '@/components/prefest/PrefestContext';
import type { Dataset } from '@/lib/data/types';
import { viewerZoneChoice, viewerZoneLabel } from '@/lib/i18n/time';
import { ZONE_CITY_IDS } from '@/lib/i18n/zoneCity';
import { countryPageHref } from '@/lib/pages/countryPages';
import { buildPrefestModel, type PrefestModel } from '@/lib/prefest/model';
import { expectedKinds } from './broadcastStatus';
import { PRELAUNCH_CELEBRATIONS } from './celebrations';
import { ZONE_FACE_CITY } from './zoneRepresentative';
import { unitKey } from './kits';
import { catalogData } from './pageData';
import { COUNTRY_EXTRAS, inCountryOf, labelFor, localizeDataset, type SiteData } from './site';

const MEDIA = (mediaJson as { items: Record<string, MediaItem> }).items;

export interface SiteValue {
  data: Dataset;
  model: PrefestModel;
  /** Без `home` (країна з кабінету): її додає той, хто знає налаштування пристрою. */
  prefestSite: PrefestSite;
}

/**
 * Назви 18 міст графіка — за ідентифікатором міста каталогу (`ZONE_FACE_CITY`), а не за українським текстом: у збірці
 * сайту свята каталог уже мовою сторінки, тож пошук за `name.uk` не знаходив міста й лишав кирилицю (AC-24, SPEC-22b).
 */
function celebrationLabel(base: ReturnType<typeof catalogData>, site: SiteData): (uk: string) => string {
  const label = labelFor(base, site);
  const byUk = new Map<string, string>();
  for (const e of PRELAUNCH_CELEBRATIONS) {
    const id = ZONE_FACE_CITY[e.zoneId];
    const name = id ? (site.names?.cities[id] ?? base.cities.find((c) => c.id === id)?.name.uk) : undefined;
    if (name) byUk.set(e.city, name);
  }
  return (uk) => byUk.get(uk) ?? label(uk);
}

/** `href` — адреса сторінки за шляхом без мови (`/countries/`). */
export function buildSiteValue(site: SiteData, href: (path: string) => string): SiteValue {
  const base = catalogData();
  const data = localizeDataset(base, site);
  const model = buildPrefestModel(data, {
    locale: site.locale,
    href: (c) => href(countryPageHref(base, c, undefined, COUNTRY_EXTRAS[c.iso]?.urlSlug ?? c.slug)),
    mainCityId: (iso) => COUNTRY_EXTRAS[iso]?.mainCityId,
    label: celebrationLabel(base, site),
    celebrations: PRELAUNCH_CELEBRATIONS,
  });
  const prefestSite: PrefestSite = {
    locale: site.locale,
    href,
    media: MEDIA,
    countryAt: (c, zoneId) => href(countryPageHref(base, c, { zoneId }, COUNTRY_EXTRAS[c.iso]?.urlSlug ?? c.slug)),
    expectedKinds,
    zoneStory: (iso, zoneId, regionId) => site.stories[unitKey(iso, zoneId, regionId)],
    inCountry: (iso) => inCountryOf(site, iso),
    zoneCity: (timeZone) => {
      // Пояс, обраний у кабінеті, — з містом, яке там показано («за твоїм часом (Варшава)»).
      const chosen = viewerZoneChoice();
      if (chosen && chosen.timeZone === timeZone) return chosen.label;
      const raw = (timeZone.split('/').pop() ?? '').toLowerCase();
      const city = data.citiesById.get(ZONE_CITY_IDS[raw] ?? raw.replace(/_/g, '-'));
      if (city) return city.name.uk;
      // Української назви немає — краще без міста, ніж латинкою («за твоїм часом»).
      return site.locale === 'uk' ? '' : viewerZoneLabel(timeZone);
    },
  };
  return { data, model, prefestSite };
}
