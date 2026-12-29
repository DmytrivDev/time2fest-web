'use client';

/** Блоки головної, які є лише до свята (рішення власника 2026-12-24); порядок - у `HomeSections`. */
import { ScheduleRail } from '@/components/prefest/ScheduleRail';
import type { RailScenes } from '@/lib/scene/railSceneKey';
import { useRailCalendar } from '@/components/prefest/useRailCalendar';

export { CountryCards } from '@/components/prefest/CountryCards';
export { MyMidnight } from '@/components/prefest/MyMidnight';
export { WhatIs } from '@/components/prefest/WhatIs';

/** «Розклад головної сторінки»: сцени місць (власник 2026-12-29); календарик картки - «Додати в графік», як на сторінці країни (2026-12-24). */
export function Schedule({ scenes }: { scenes?: RailScenes | undefined }) {
  return <ScheduleRail calendar={useRailCalendar()} scenes={scenes} />;
}
