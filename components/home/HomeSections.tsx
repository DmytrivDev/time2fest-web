'use client';

/**
 * Блоки головної - один перелік і порядок на обидва статуси (рішення власника 2026-12-24): розклад, «Що таке Time2Fest»,
 * «Коли Новий рік прийде до тебе?», мапа, «Пройдися святом», пас, «Як зустрічають Новий рік у світі», «Коротко про головне».
 * До свята над ними перший екран з відліком, на свято - ефір. `map` - мапа статусу; `frame` - чим обгорнути блок (на свято).
 */
import { Fragment, type ReactNode } from 'react';
import { CountryCards } from '@/components/prefest/CountryCards';
import { MyMidnight } from '@/components/prefest/MyMidnight';
import { NightWalk } from '@/components/prefest/NightWalk';
import { PassBlock } from '@/components/prefest/PassBlock';
import { PrefestFaq } from '@/components/prefest/PrefestFaq';
import { ScheduleRail } from '@/components/prefest/ScheduleRail';
import { WhatIs } from '@/components/prefest/WhatIs';
// Після решти блоків, щоб порядок стилів не змінився.
import { useRailCalendar } from '@/components/prefest/useRailCalendar';

export const HOME_SECTIONS = ['schedule', 'what', 'mine', 'map', 'night', 'pass', 'countries', 'faq'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

/** «Розклад свята»: календарик картки - «Додати в графік», як на сторінці країни (2026-12-24). */
function Schedule() {
  return <ScheduleRail calendar={useRailCalendar()} />;
}

export function HomeSections({ map, frame = (_, block) => block }: { map: ReactNode; frame?: (name: HomeSection, block: ReactNode) => ReactNode }) {
  const blocks: Record<HomeSection, ReactNode> = {
    schedule: <Schedule />,
    // Ролик - одразу під розкладом, якомога вище (рішення власника 2026-12-07).
    what: <WhatIs />,
    mine: <MyMidnight />,
    map,
    night: <NightWalk />,
    // Пас - над «Як зустрічають Новий рік у світі» (рішення власника 2026-11-18).
    pass: <PassBlock />,
    countries: <CountryCards />,
    faq: <PrefestFaq />,
  };
  return HOME_SECTIONS.map((name) => <Fragment key={name}>{frame(name, blocks[name])}</Fragment>);
}
