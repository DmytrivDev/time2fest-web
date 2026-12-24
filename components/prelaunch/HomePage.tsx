'use client';

/**
 * Головна мовного дерева — головна «до свята» (`components/prefest`, затверджений дизайн `home-prefest`) з правками
 * плану передстартового сайту (розділ 9) і рішень власника 2026-11-18. Шапка й підвал — мовного дерева.
 */
import { CountryCards } from '@/components/prefest/CountryCards';
import { MyMidnight } from '@/components/prefest/MyMidnight';
import { NightWalk } from '@/components/prefest/NightWalk';
import { PassBlock } from '@/components/prefest/PassBlock';
import { PrefestFaq } from '@/components/prefest/PrefestFaq';
import { PrefestHero } from '@/components/prefest/PrefestHero';
import { PrefestMap } from '@/components/prefest/PrefestMap';
import { ScheduleRail } from '@/components/prefest/ScheduleRail';
import { WhatIs } from '@/components/prefest/WhatIs';
import { localeHref, PAGES } from '@/lib/prelaunch/href';
import type { SiteData } from '@/lib/prelaunch/site';
import { SiteShell } from './SiteShell';
import { useSiteMapPrefest } from './useSiteMapPrefest';
// Після решти блоків: його стилі вже є на сторінці (мапа), порядок CSS не змінюється.
import { useRailCalendar } from '@/components/prefest/useRailCalendar';
import s from './site.module.css';

/** Мапа головної з плашкою «Кімната країни» (5.9); хук вікон — усередині оболонки (менеджер вікон). */
function SiteMap() {
  return <PrefestMap extra={useSiteMapPrefest()} />;
}

/** «Розклад свята»: календарик картки — «Додати в графік», як на сторінці країни (2026-12-24). */
function SiteSchedule() {
  return <ScheduleRail calendar={useRailCalendar()} />;
}

export function HomePage({ site }: { site: SiteData }) {
  const pass = localeHref(site.locale, PAGES.pass);
  return (
    <SiteShell site={site} current="home" page="S-PL-HOME" overlay>
      {/* Перший екран: питання й кнопки пасу замість календаря й розкладу (рішення власника 2026-12-09). */}
      <PrefestHero className={s.heroFit} passCta={{ buyHref: `${pass}#buy`, perksHref: `${pass}#perks` }} />
      <SiteSchedule />
      {/* Ролик «Що таке Time2Fest» — одразу під розкладом, якомога вище (рішення власника 2026-12-07). */}
      <WhatIs />
      <MyMidnight />
      <SiteMap />
      <NightWalk />
      {/* Пас — над «Як зустрічають Новий рік у світі» (рішення власника 2026-11-18). */}
      <PassBlock />
      <CountryCards />
      <PrefestFaq />
    </SiteShell>
  );
}
