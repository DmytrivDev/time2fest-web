'use client';

/**
 * Святкова головна повного сайту (SPEC-22b, рішення власника 2026-12-22: festive = time2fest.com + живі функції).
 * Під живою частиною (сцена з відліком або плеєр, чат, «Зараз і далі») — блоки головної time2fest.com у тому самому порядку,
 * з тим самим виглядом і текстами (`components/prelaunch/HomePage.tsx`): розклад, «Що таке Time2Fest», «Коли Новий рік
 * прийде до тебе?», мапа (тут — жива мапа поясів), «Пройдися святом», пас, «Як зустрічають Новий рік у світі», «Коротко про
 * головне». Ті самі компоненти (`components/prefest`), не копії; дані — те саме `buildSiteValue`, що й у `SiteProvider`,
 * але адреси без мовного префікса: `basePath` мовної збірки (`/uk`, `/es`, `/fr`) додає `next/link`.
 *
 * Модуль вантажить лише повний сайт (`FestiveHomeLazy`): стилі time2fest.com не потрапляють у CSS демо.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { CountryCards } from '@/components/prefest/CountryCards';
import { MyMidnight } from '@/components/prefest/MyMidnight';
import { NightWalk } from '@/components/prefest/NightWalk';
import { PassBlock } from '@/components/prefest/PassBlock';
import { PrefestFaq } from '@/components/prefest/PrefestFaq';
import { PrefestProvider, useClientReady, type PrefestSite } from '@/components/prefest/PrefestContext';
import { ScheduleRail } from '@/components/prefest/ScheduleRail';
import { WhatIs } from '@/components/prefest/WhatIs';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { FESTIVE_HERO_ON } from '@/lib/live/festiveHome';
import { homeZoneChoice, useDeviceSettings } from '@/lib/prelaunch/accountSettings';
import { PAGES } from '@/lib/prelaunch/href';
import type { SiteData } from '@/lib/prelaunch/site';
import { buildSiteValue } from '@/lib/prelaunch/siteValue';
import p from '@/components/prefest/prefest.module.css';
import h from '@/components/prefest/PrefestHero.module.css';
import f from './FestiveHome.module.css';
import fs from './festiveSchedule.module.css';
// Після решти блоків, щоб порядок стилів не змінився.
import { useRailCalendar } from '@/components/prefest/useRailCalendar';

/** Адреси повного сайту — шлях без мови: `next/link` сам додає `basePath` збірки. */
const ownPath = (path: string) => (path.startsWith('/') ? path : `/${path}`);

/** «Розклад свята»: календарик картки — «Додати в графік», як на сторінці країни (2026-12-24). */
function FestiveSchedule() {
  return <ScheduleRail calendar={useRailCalendar()} />;
}

/** Порядок блоків головної time2fest.com (`HomePage`) — для перевірок. */
export const FESTIVE_SECTIONS = ['schedule', 'what', 'mine', 'map', 'night', 'pass', 'countries', 'faq'] as const;

/**
 * Блоки time2fest.com під живою частиною. `map` — жива мапа поясів головної (стоїть там, де на time2fest.com мапа поясів).
 */
export function FestiveSections({ site, map }: { site: SiteData; map: ReactNode }) {
  const ready = useClientReady();
  const value = useMemo(() => buildSiteValue(site, ownPath), [site]);
  // «Країна й часовий пояс» з кабінету: «Коли Новий рік прийде до тебе?» відкривається з цією країною (як на time2fest.com;
  // формат годин і пояс для всього часу сторінки ставить `TimeProvider` повного сайту).
  const device = useDeviceSettings(ready);
  const choice = useMemo(
    () => homeZoneChoice(value.data, device.homeCountry, device.homeZoneId),
    [value.data, device.homeCountry, device.homeZoneId],
  );
  const prefestSite = useMemo<PrefestSite>(
    () => ({ ...value.prefestSite, festive: true, home: choice ? { iso: choice.iso, zoneId: choice.zoneId } : null }),
    [value.prefestSite, choice],
  );
  return (
    <PrefestProvider model={value.model} data={value.data} site={prefestSite}>
      {/* `data-locale` — як у мовному дереві time2fest.com: ширина, каруселі й стрічки блоків — його вигляду. */}
      <div className={cn(p.page, f.sections)} data-locale={site.locale} data-festive-sections="">
        {/* Без наїзду на «Зараз і далі» (на time2fest.com рейка заходить на героя): відступ — як між блоками (`.sec`). */}
        <div data-section="schedule" className={p.sec}>
          <div className={fs.flat}>
            <FestiveSchedule />
          </div>
        </div>
        <div data-section="what">
          <WhatIs />
        </div>
        <div data-section="mine">
          <MyMidnight />
        </div>
        {/* `#map` — ціль «Усі 38 поясів і країни ›» розкладу, як на time2fest.com. */}
        <div data-section="map" id="map" className={f.map}>
          {map}
        </div>
        <div data-section="night">
          <NightWalk />
        </div>
        {/* Пас — над «Як зустрічають Новий рік у світі» (рішення власника 2026-11-18). */}
        <div data-section="pass">
          <PassBlock />
        </div>
        <div data-section="countries">
          <CountryCards />
        </div>
        <div data-section="faq">
          <PrefestFaq />
        </div>
      </div>
    </PrefestProvider>
  );
}

/**
 * Заголовок time2fest.com і кнопки паса над блоком плеєра (перемикач `FESTIVE_HERO_ON`, типово вимкнено). Стоїть у потоці
 * над плеєром, не поверх нього: поверх плеєра YouTube нічого бути не може. Рядок над заголовком — святковий
 * (`eyebrowLive`, не «31 грудня — наживо»); вступ — базовий текст `prefest.hero.lead` (у святковому наборі `FULL_SITE_KEEP`
 * лишає його замість «31 грудня тут будуть…», рішення 2026-12-22).
 */
export function FestiveHero({ on = FESTIVE_HERO_ON, live = false }: { on?: boolean; live?: boolean } = {}) {
  const t = useTranslations('prefest.hero');
  if (!on) return null;
  return (
    <div className={cn(p.page, f.hero)} data-festive-hero="">
      {/* До першої трансляції - «31 грудня - наживо» без крапки; крапка й «Наживо - …» - лише поки трансляція справді в ефірі. */}
      <p className={cn(h.eyebrow, f.eyebrow)} data-hero-eyebrow={live ? 'live' : 'soon'}>
        {live ? <i aria-hidden="true" /> : null}
        {live ? t('eyebrowLive') : t('eyebrowSoon')}
      </p>
      <p className={f.title}>
        {t('titleStart')} <em>{t('titleEm')}</em>
      </p>
      <p className={cn(h.lead, f.lead)}>
        {t('lead')} <b>{t('leadFree')}</b>
      </p>
      <div className={f.cta} data-row="hero-pass" data-ga-location="hero">
        <p className={h.ctaAsk}>{t('passAsk')}</p>
        <div className={p.cta}>
          <NextLink href={`${PAGES.pass}#buy`} className={cn(p.btn, p.btnCoral)}>
            <Icon name="ticket" size={20} />
            {t('passBuy')}
          </NextLink>
          <NextLink href={`${PAGES.pass}#perks`} className={cn(p.btn, p.btnGhost)}>
            {t('passWhat')}
          </NextLink>
        </div>
      </div>
    </div>
  );
}
