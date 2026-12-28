'use client';

/**
 * Святкова головна повного сайту (SPEC-22b, рішення власника 2026-12-22: festive = time2fest.com + живі функції).
 * Під живою частиною (сцена з відліком або плеєр, чат, «Зараз і далі») — блоки головної з `HomeSections`: мапа (тут — жива
 * мапа поясів), пас, ігри, «Пройдися святом» (іде разом зі святом), «Коротко про головне».
 * Ті самі компоненти (`components/prefest`), не копії; дані — те саме `buildSiteValue`, що й у `SiteProvider`,
 * але адреси без мовного префікса: `basePath` мовної збірки (`/uk`, `/es`, `/fr`) додає `next/link`.
 *
 * Модуль вантажить лише повний сайт (`FestiveHomeLazy`): стилі time2fest.com не потрапляють у CSS демо.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { HomeSections, type HomeSection } from './HomeSections';
import { PrefestProvider, useClientReady, type PrefestSite } from '@/components/prefest/PrefestContext';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { FESTIVE_HERO_ON } from '@/lib/live/festiveHome';
import { homeZoneChoice, useDeviceSettings } from '@/lib/prelaunch/accountSettings';
import { PAGES } from '@/lib/prelaunch/href';
import type { SiteData } from '@/lib/prelaunch/site';
import { buildSiteValue } from '@/lib/prelaunch/siteValue';
import { useNow } from '@/lib/time/TimeProvider';
import p from '@/components/prefest/prefest.module.css';
import h from '@/components/prefest/PrefestHero.module.css';
import f from './FestiveHome.module.css';

/** Адреси повного сайту — шлях без мови: `next/link` сам додає `basePath` збірки. */
const ownPath = (path: string) => (path.startsWith('/') ? path : `/${path}`);

/** Обгортка блока на свято; `#map` - ціль посилання «Мапа поясів» у підвалі. */
const section = (name: HomeSection, block: ReactNode) => (
  <div data-section={name} id={name === 'map' ? 'map' : undefined} className={name === 'map' ? f.map : undefined}>
    {block}
  </div>
);

/**
 * Блоки time2fest.com під живою частиною. `map` — жива мапа поясів головної (стоїть там, де на time2fest.com мапа поясів).
 */
export function FestiveSections({ site, map, games = null }: { site: SiteData; map: ReactNode; games?: ReactNode }) {
  const ready = useClientReady();
  const value = useMemo(() => buildSiteValue(site, ownPath), [site]);
  // «Країна й часовий пояс» з кабінету: «Коли Новий рік прийде до тебе?» відкривається з цією країною (як на time2fest.com;
  // формат годин і пояс для всього часу сторінки ставить `TimeProvider` повного сайту).
  const device = useDeviceSettings(ready);
  const choice = useMemo(
    () => homeZoneChoice(value.data, device.homeCountry, device.homeZoneId),
    [value.data, device.homeCountry, device.homeZoneId],
  );
  // «Пройдися святом» стоїть на найближчій півночі: 12:00, 12:15, 13:00… - і сама переходить далі (власник 2026-12-24).
  const now = useNow({ granularity: 'minute' });
  const upcoming = value.model.zones.findIndex((z) => z.midnightMs > now);
  const nightIndex = upcoming < 0 ? value.model.zones.length - 1 : upcoming;
  const prefestSite = useMemo<PrefestSite>(
    () => ({ ...value.prefestSite, festive: true, nightIndex, home: choice ? { iso: choice.iso, zoneId: choice.zoneId } : null }),
    [value.prefestSite, choice, nightIndex],
  );
  return (
    <PrefestProvider model={value.model} data={value.data} site={prefestSite}>
      {/* `data-locale` — як у мовному дереві time2fest.com: ширина, каруселі й стрічки блоків — його вигляду. */}
      <div className={cn(p.page, f.sections)} data-locale={site.locale} data-festive-sections="">
        <HomeSections map={map} games={games} frame={section} />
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
