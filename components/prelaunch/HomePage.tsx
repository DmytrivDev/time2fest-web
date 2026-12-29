'use client';

/**
 * Головна мовного дерева — головна «до свята» (`components/prefest`, затверджений дизайн `home-prefest`) з правками
 * плану передстартового сайту (розділ 9) і рішень власника 2026-11-18. Шапка й підвал — мовного дерева.
 */
import type { ReactNode } from 'react';
import { HomeSections } from '@/components/home/HomeSections';
import { PrefestHero } from '@/components/prefest/PrefestHero';
import { PrefestMap } from '@/components/prefest/PrefestMap';
import { localeHref, PAGES } from '@/lib/prelaunch/href';
import type { SiteData } from '@/lib/prelaunch/site';
import type { RailScenes } from '@/lib/scene/railSceneKey';
import { SiteShell } from './SiteShell';
import { useSiteMapPrefest } from './useSiteMapPrefest';
import s from './site.module.css';

/** Мапа головної з плашкою «Кімната країни» (5.9); хук вікон — усередині оболонки (менеджер вікон). */
function SiteMap() {
  return <PrefestMap extra={useSiteMapPrefest()} />;
}

export function HomePage({ site, games, railScenes }: { site: SiteData; games: ReactNode; railScenes?: RailScenes | undefined }) {
  const pass = localeHref(site.locale, PAGES.pass);
  return (
    <SiteShell site={site} current="home" page="S-PL-HOME" overlay>
      {/* Перший екран: питання й кнопки пасу замість календаря й розкладу (рішення власника 2026-12-09). */}
      <PrefestHero className={s.heroFit} passCta={{ buyHref: `${pass}#buy`, perksHref: `${pass}#perks` }} />
      <HomeSections map={<SiteMap />} games={games} railScenes={railScenes} />
    </SiteShell>
  );
}
