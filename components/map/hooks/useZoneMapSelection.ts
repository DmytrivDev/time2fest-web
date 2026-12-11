// Вибір на мапі поясів: пояс / місто / країна, похідні значення вибору і вікно під мапою (`ZoneMap`).
import { useEffect, useRef, useState } from 'react';
import { isReducedMotionNow } from '@/lib/a11y/reducedMotion';
import type { MapCity, MapCountry, MapRegion, MapZone } from '@/lib/map/model';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';

export type Selection =
  | { kind: 'zone'; id: string }
  | { kind: 'city'; id: string }
  /** `fromZone` — відкрито кліком по країні у вікні поясу (вікно змінилось на місці). */
  /** `region` — регіон США (своя область мапи, SPEC-24): вікно країни про цей регіон, `zoneId` — пояс регіону. */
  | { kind: 'country'; zoneId: string; iso: string; fromZone?: boolean; region?: string }
  | null;

export function useZoneMapSelection(
  cities: readonly MapCity[],
  defaultSelectedZoneId: string | undefined,
) {
  const [selection, setSelection] = useState<Selection>(
    defaultSelectedZoneId ? { kind: 'zone', id: defaultSelectedZoneId } : null,
  );
  const selectedZoneId =
    selection?.kind === 'zone'
      ? selection.id
      : selection?.kind === 'country'
        ? selection.zoneId
        : selection?.kind === 'city'
          ? cities.find((c) => c.id === selection.id)?.zoneId
          : undefined;
  // Вибрана країна (`zoneId:iso`): підсвічується, як під курсором, поки відкрите її вікно. Вибраний регіон — лише він.
  const pickedCountry =
    selection?.kind === 'country' && !selection.region ? `${selection.zoneId}:${selection.iso}` : null;
  const pickedRegion = selection?.kind === 'country' ? (selection.region ?? null) : null;
  // Клік по суші країни — вікно країни (рішення власника 2026-11-03); по океану чи в черзі — вікно поясу.
  const selectCountry = (zoneId: string, iso: string) =>
    setSelection({ kind: 'country', zoneId, iso });
  return { selection, setSelection, selectedZoneId, pickedCountry, pickedRegion, selectCountry };
}

/**
 * Вікно під мапою — поясу (дошка `Desk-Map-ZonePanel`) чи країни (`Desk-Map-CountryVariants`), рішення власника
 * 2026-11-03: відкривається й закривається плавно (`Reveal`), тож під час закриття показує останній вибір.
 * Також прокручує сторінку до вікна, коли воно відкривається.
 */
export function useZoneMapCard(
  selection: Selection,
  selectedZoneId: string | undefined,
  zoneById: Map<string, MapZone>,
) {
  const current = selectedZoneId
    ? selection?.kind === 'country'
      ? { zoneId: selection.zoneId, iso: selection.iso, region: selection.region ?? null }
      : { zoneId: selectedZoneId, iso: null, region: null }
    : null;
  const [panelSel, setPanelSel] = useState<{ zoneId: string; iso: string | null; region: string | null } | null>(
    current,
  );
  if (
    current &&
    (current.zoneId !== panelSel?.zoneId || current.iso !== panelSel?.iso || current.region !== panelSel?.region)
  )
    setPanelSel(current);
  const panelZone = panelSel ? zoneById.get(panelSel.zoneId) : undefined;
  const panelCountry: MapCountry | undefined =
    panelSel?.iso && panelZone
      ? panelZone.countries.find((c) => c.iso === panelSel.iso)
      : undefined;
  const panelRegion: MapRegion | undefined =
    panelSel?.region && panelCountry ? panelCountry.regions?.find((r) => r.id === panelSel.region) : undefined;
  const slotRef = useRef<HTMLDivElement>(null);
  // Відкриття вікна (не перемикання поясу): сторінка прокручується так, щоб верх вікна став під низ мапи.
  // Передстартовий сайт (пакет 4.6, рішення власника 2026-12-04): прокрутка — при кожному виборі поясу чи країни, а не
  // лише при першому відкритті вікна.
  const wasOpen = useRef(false);
  const selKey = IS_PRELAUNCH_BUILD && current ? `${current.zoneId}:${current.iso ?? ''}:${current.region ?? ''}` : null;
  useEffect(() => {
    const open = Boolean(selectedZoneId);
    if (open && (!wasOpen.current || IS_PRELAUNCH_BUILD)) {
      const el = slotRef.current;
      if (el && typeof window !== 'undefined') {
        const r = el.getBoundingClientRect();
        if (r.top > window.innerHeight * 0.55) {
          const top = window.scrollY + r.top - Math.min(window.innerHeight * 0.35, 280);
          window.scrollTo({ top, behavior: isReducedMotionNow() ? 'auto' : 'smooth' });
        }
      }
    }
    wasOpen.current = open;
    // selKey — новий вибір у межах відкритого вікна (передстарт): ефект іде знову.
  }, [selectedZoneId, selKey]);
  return { slotRef, panelZone, panelCountry, panelRegion };
}
