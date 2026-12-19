'use client';

/**
 * «Мій графік» мовного дерева — наявна сторінка (`components/schedule/SchedulePage`). Картки країн у вікні поясу й
 * заміни (пакет 4.14): без трансляції — справжня сцена країни з наборів (немає — синій прямокутник); трансляція —
 * мініатюра трансляції, як і було.
 */
import { useCallback, useEffect } from 'react';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { SchedulePage } from '@/components/schedule/SchedulePage';
import { SharedSchedulePage } from '@/components/schedule/SharedSchedulePage';
import { setScheduleArt } from '@/components/schedule/scheduleArt';
import type { ScheduleCountry } from '@/lib/schedule/scheduleCountry';
import { KitScene, kitSceneFor } from './KitScene';

/** Сцени наборів у картках вікна поясу й заміни (і на сторінці країни — «Інші країни поясу», 6.4). */
export function useKitScheduleArt(): void {
  const { model, data } = usePrefest();
  const art = useCallback(
    (c: ScheduleCountry) => {
      const zoneId = data.eventsById.get(c.eventId)?.zoneId;
      return <KitScene scene={zoneId ? kitSceneFor(model, c.iso, zoneId) : undefined} />;
    },
    [model, data],
  );
  // Вікна поясу й заміни живуть у менеджері вікон, поза деревом сторінки, — тому сховище, а не контекст.
  useEffect(() => setScheduleArt(art), [art]);
}

export function SchedulePrelaunch() {
  useKitScheduleArt();
  return <SchedulePage />;
}

/** Чужий графік за посиланням (2026-12-18) — та сама мапа шляху, без складання графіка. */
export function SharedSchedulePrelaunch() {
  return <SharedSchedulePage />;
}
