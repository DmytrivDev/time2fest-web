'use client';

/**
 * «Країни» мовного дерева — наявна сторінка «Країни й міста» (`components/countries/CountriesView`, той самий вигляд, що на
 * сайті свята): заголовок, пошук, «Мапа | Список», 38 поясів по черзі з країнами, «Питання й відповіді». Прибрано лише те,
 * чого до запуску немає: чат «Світ», фільтр «З трансляціями · Мій графік» і календарики графіка. Трансляцій у даних немає
 * (модель мапи «до свята»), тож картки країн — «лише відлік».
 *
 * Пояси й країни — уже в статичному HTML (`staticList`; вимога SEO): до гідратації час за UTC, далі — за часом відвідувача.
 */
import { usePrefest } from '@/components/prefest/PrefestContext';
import { usePrefestMap } from '@/components/prefest/PrefestMap';
import { CountriesView } from '@/components/countries/CountriesView';
import type { SiteData } from '@/lib/prelaunch/site';
import shell from '@/app/(live)/live-shell.module.css';
import { cn } from '@/components/primitives/cn';
import site from './site.module.css';
import { SiteShell } from './SiteShell';
import { useSiteMapPrefest } from './useSiteMapPrefest';

function Body() {
  const { data } = usePrefest();
  const { mapModel, prefest } = usePrefestMap(useSiteMapPrefest());
  // Та сама сітка колонки, що на сайті свята (місце чату праворуч лишається порожнім).
  return (
    <div className={cn(shell.shell, site.solo)}>
      <div className={shell.top}>
        <div className={shell.main}>
          <CountriesView
            data={data}
            model={mapModel}
            mapPrefest={prefest}
            filter={false}
            staticList
            faqCards
          />
        </div>
      </div>
    </div>
  );
}

export function CountriesPage({ site }: { site: SiteData }) {
  return (
    <SiteShell site={site} current="countries" page="S-PL-COUNTRIES" pinned>
      <Body />
    </SiteShell>
  );
}
