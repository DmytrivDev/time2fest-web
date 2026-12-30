/**
 * «У твоєму графіку» — перша група всіх списків вибору трансляції (рішення власника 2026-12-27): країни графіка в цій
 * півночі, у порядку додавання; у кожної — її трансляції (основні перші), далі сцена. Без трансляцій — лише сцена.
 */
import type { Dataset, Ms } from '@/lib/data/types';
import { eventPlace, placeIso, scheduledCountries } from '@/lib/schedule/countryZone';
import type { StreamRowData } from './countryData';
import { sceneRowsForMidnight } from './sceneRows';
import { sourceGroup } from './sourceRank';

export interface ScheduleGroup {
  /** Місце графіка: країна чи регіон США (`US@southeast`). */
  iso: string;
  name: string;
  streams: StreamRowData[];
  scenes: StreamRowData[];
}

export function scheduleGroups(data: Dataset, schedule: readonly string[], midnightMs: Ms, rows: readonly StreamRowData[], now: Ms): ScheduleGroup[] {
  if (!schedule.length) return [];
  const zoneIds = data.zones.filter((z) => z.midnightMs === midnightMs).map((z) => z.id);
  const isos = [...new Set(zoneIds.flatMap((id) => scheduledCountries(schedule, id, data)))];
  if (!isos.length) return [];
  const isMain = (r: StreamRowData) => sourceGroup({ id: r.id }, data.chainsByEventId.get(r.eventId), now) === 'main';
  const scenes = sceneRowsForMidnight(data, midnightMs);
  return isos.flatMap((iso) => {
    const own = rows.filter((r) => eventPlace(r.eventId, data) === iso && r.midnightMs === midnightMs);
    const ownScenes = scenes.filter((r) => eventPlace(r.eventId, data) === iso);
    if (!own.length && !ownScenes.length) return [];
    return {
      iso,
      name: iso === placeIso(iso) ? (data.countriesByIso.get(iso)?.name.uk ?? iso) : (ownScenes[0]?.title ?? own[0]?.title ?? iso),
      streams: [...own.filter(isMain), ...own.filter((r) => !isMain(r))],
      scenes: ownScenes,
    };
  });
}
