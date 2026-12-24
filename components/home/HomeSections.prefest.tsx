'use client';

/** Блоки головної, які є лише до свята (рішення власника 2026-12-24); порядок - у `HomeSections`. */
import { ScheduleRail } from '@/components/prefest/ScheduleRail';
import { useRailCalendar } from '@/components/prefest/useRailCalendar';

export { CountryCards } from '@/components/prefest/CountryCards';
export { MyMidnight } from '@/components/prefest/MyMidnight';
export { WhatIs } from '@/components/prefest/WhatIs';

/** «Розклад свята»: календарик картки - «Додати в графік», як на сторінці країни (2026-12-24). */
export function Schedule() {
  return <ScheduleRail calendar={useRailCalendar()} />;
}
