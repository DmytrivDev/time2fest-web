/**
 * Сцена набору країни (`lib/prelaunch/kits.ts` `sceneFile`) за даними сайту, без моделі передстарту (SPEC-22b, паритет
 * повного сайту з time2fest.com): одиниця — сторінка країни, як на передстартовій сторінці країни
 * (`components/prelaunch/CountryPage.tsx`): основна сторінка — `ISO` або `ISO@пояс`, сторінка поясу — `ISO@пояс`,
 * регіон США, що не головний у поясі, — `ISO@пояс@регіон`.
 */
import type { Dataset, ScheduledEvent } from '@/lib/data/types';
import { countryPagesOf, pageOfCity, pageOfZone, type CountryPageModel } from '@/lib/pages/countryPages';
import { sceneFile, type SceneFile } from '@/lib/prelaunch/kits';
import { NEVER_REPRESENT } from '@/lib/prelaunch/zoneRepresentative';

function sceneOfPage(iso: string, zoneId: string, page: CountryPageModel | undefined): SceneFile | undefined {
  // Сторінки немає (країна без міст) — пояс країни як головний: сцена країни.
  if (!page) return sceneFile(iso, zoneId, true);
  const region = page.main || page.zoneMain ? undefined : (page.regionId ?? undefined);
  return sceneFile(iso, page.zoneId, page.main, region);
}

/** Сцена сторінки міста (місто поясу чи регіону США). */
export function kitSceneOfCity(data: Dataset, cityId: string): SceneFile | undefined {
  const city = data.citiesById.get(cityId);
  const country = city ? data.countriesByIso.get(city.countryIso) : undefined;
  if (!city || !country) return undefined;
  return sceneOfPage(country.iso, city.zoneId, pageOfCity(countryPagesOf(data, country), cityId));
}

/** Сцена першої сторінки поясу країни (графік, паспорт: картки «країна + пояс»). */
export function kitSceneOfZone(data: Dataset, iso: string, zoneId: string): SceneFile | undefined {
  const country = data.countriesByIso.get(iso);
  if (!country) return sceneFile(iso, zoneId, true);
  return sceneOfPage(iso, zoneId, pageOfZone(countryPagesOf(data, country), zoneId));
}

/** Сцена події — сторінки її міста. */
export function kitSceneOfEvent(data: Dataset, eventId: string): SceneFile | undefined {
  const event = data.eventsById.get(eventId);
  return event ? kitSceneOfCity(data, event.cityId) : undefined;
}

/**
 * Обличчя поясу (паспорт, «Наступний штамп»): головне святкування поясу, найпопулярніше, без Росії й Білорусі (правило
 * власника, `lib/prelaunch/zoneRepresentative.ts`), — якщо в поясі є інші країни.
 */
export function zoneFaceEvent(data: Dataset, zoneId: string): ScheduledEvent | undefined {
  const all = data.events.filter((e) => e.zoneId === zoneId);
  const others = all.filter((e) => !NEVER_REPRESENT.has(e.countryIso));
  const pool = others.length ? others : all;
  return [...pool].sort((a, b) => Number(b.isMainCelebration) - Number(a.isMainCelebration) || b.popularity - a.popularity)[0];
}
