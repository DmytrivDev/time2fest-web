'use client';

/**
 * «Північ на мапі» (головна «до свята»): наявна мапа сайту (`ZoneMap`: масштаб, перетягування, підказки, «Мапа |
 * Список») у режимі `prefest` — пояси «найближча північ» і «попереду», вікно поясу з країнами під мапою, вікно країни
 * з традиціями й «Сторінкою країни» лише для країн з описом і «Додати в календар».
 */
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { ZoneMap } from '@/components/map/ZoneMap';
import type { MapPrefest } from '@/components/map/mapPrefest';
import { cn } from '@/components/primitives/cn';
import { buildMapModel, type MapModel } from '@/lib/map/model';
import { splitLocalePath } from '@/lib/prelaunch/href';
import { addToCalendar } from '@/lib/prefest/addToCalendar';
import { prefestMapModel } from '@/lib/prefest/map';
import { usePrefest } from './PrefestContext';
import s from './prefest.module.css';
import m from './PrefestMap.module.css';

/**
 * Модель мапи «до свята» і «Додати в календар» вікна країни — для мапи головної й для списку країн передстартового
 * сайту (той самий вигляд, ті самі дані).
 */
export function usePrefestMap(extra?: Partial<MapPrefest>): { mapModel: MapModel; prefest: MapPrefest } {
  const { model, data, site } = usePrefest();
  const t = useTranslations('prefest.map');
  const room = extra?.room === true;
  const mapModel = useMemo(() => {
    const full = buildMapModel(data);
    const base = prefestMapModel(full, (iso) => model.countriesByIso.get(iso)?.described ?? false);
    if (!site) return base;
    // Плашка «Кімната країни» (5.9): «Додати в графік» потребує подій країни — їх повертаємо (трансляцій не показуємо).
    const eventsOf = new Map(full.zones.flatMap((z) => z.countries.map((c) => [`${z.id}|${c.iso}`, c.eventIds ?? []] as const)));
    // Мовне дерево: «Сторінка країни» веде на сторінку цієї мови, а не на сторінку ефіру. Країна з кількома сторінками
    // (SPEC-24) — на сторінку свого поясу / регіону цієї мови (Лубумбаші, а не Кіншаса; Техас, а не Нью-Йорк).
    const own = (href: string) => site.href(splitLocalePath(href.split('?')[0]!).path);
    return {
      ...base,
      zones: base.zones.map((z) => ({
        ...z,
        countries: z.countries.map((c) => ({
          ...c,
          href: c.place ? own(c.href) : (model.countriesByIso.get(c.iso)?.href ?? c.href),
          ...(c.regions ? { regions: c.regions.map((r) => ({ ...r, href: own(r.href) })) } : {}),
          ...(room ? { eventIds: eventsOf.get(`${z.id}|${c.iso}`) ?? [] } : {}),
        })),
      })),
    };
  }, [model, data, site, room]);
  const prefest = useMemo<MapPrefest>(
    () => ({
      onCountryCalendar: (zone, country, anchor) =>
        addToCalendar(
          {
            uid: `time2fest-${zone.id}-${country.iso.toLowerCase()}`,
            title: t('calendarTitle', { country: country.name }),
            description: t('calendarText', { country: country.name }),
            startMs: zone.midnightMs,
          },
          `time2fest-${country.iso.toLowerCase()}.ics`,
          anchor,
          { country: country.iso, zone: zone.id, location: 'map' },
        ),
      ...(site?.expectedKinds ? { expectedKinds: site.expectedKinds, linkAllPages: true } : {}),
      ...extra,
    }),
    [t, site, extra],
  );
  return { mapModel, prefest };
}

/** `extra` — доповнення режиму «до свята» від передстартового сайту (плашка «Кімната країни», графік). */
export function PrefestMap({ extra }: { extra?: Partial<MapPrefest> } = {}) {
  const { mapModel, prefest } = usePrefestMap(extra);
  return (
    <div id="map" className={cn(s.sec, s.wrap, m.root)}>
      <ZoneMap {...mapModel} prefest={prefest} />
    </div>
  );
}
