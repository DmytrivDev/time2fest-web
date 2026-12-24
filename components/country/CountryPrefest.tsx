'use client';

/**
 * Спільні блоки сторінки країни - одні на обидва статуси (`components/prelaunch/CountryPage.tsx` і `CountryLive.tsx`):
 * крихти, ряд дій до трансляцій (`CountryActions`), «Трансляції - очікуються» (`ExpectedCards`), «Того ж часу Новий рік
 * зустрічають». Ті самі компоненти й тексти (`prelaunch.country.*`), що й на time2fest.com, тож щоденні правки наборів
 * лягають на обидва сайти. Адреси — без мовного префікса: `basePath` мовної збірки (`/uk`, `/es`, `/fr`) додає `next/link`.
 *
 * Модуль вантажить лише повний сайт (`CountryPrefestLazy`, `next/dynamic` під умовою збірки): стилі передстарту не
 * потрапляють у CSS демо (перевірка `demo-unchanged`).
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { CountryCrumbs } from '@/components/country/CountryCrumbs';
import { usePrefestSite } from '@/components/prefest/PrefestContext';
import { Flag } from '@/components/primitives/Flag';
import type { Dataset } from '@/lib/data/types';
import { countryHref } from '@/lib/live/countryHref';
import { byPreference } from '@/lib/prefest/model';
import { PAGES } from '@/lib/prelaunch/href';
import s from '@/components/prelaunch/site.module.css';

export { CountryActions } from '@/components/prelaunch/CountryActions';
export { ExpectedCards } from '@/components/prelaunch/ExpectedCards';

/** Скільки країн того ж поясу показати посиланнями (як на time2fest.com). */
const NEIGHBORS = 12;

/** «Головна › Країни › Японія»; неосновна сторінка поясу — «… › Австралія › Перт». */
export function CountryPrefestCrumbs({
  countryName,
  pageTitle,
  mainPath,
  className,
}: {
  countryName: string;
  /** Назва неосновної сторінки поясу/регіону; основна — `undefined`. */
  pageTitle?: string | undefined;
  /** Адреса основної сторінки країни (для неосновної сторінки). */
  mainPath?: string | undefined;
  className?: string;
}) {
  const t = useTranslations('prelaunch.country');
  const site = usePrefestSite();
  const to = (path: string) => site?.href(path) ?? path;
  return (
    <CountryCrumbs
      {...(className ? { className } : {})}
      label={t('breadcrumbLabel')}
      links={[
        { label: t('breadcrumbHome'), href: to(PAGES.home) },
        { label: t('breadcrumbCountries'), href: to(PAGES.countries) },
        ...(pageTitle && mainPath ? [{ label: countryName, href: to(mainPath) }] : []),
      ]}
      current={pageTitle ?? countryName}
    />
  );
}

/** Країни того ж поясу, як на time2fest.com: спершу відомі (`byPreference`), далі за популярністю. */
export function zoneNeighbours(data: Dataset, iso: string, zoneId: string, limit = NEIGHBORS) {
  return data.countries
    .filter((c) => c.iso !== iso && c.zoneIds.includes(zoneId))
    .sort((a, b) => b.popularity - a.popularity)
    .sort(byPreference)
    .slice(0, limit);
}

/** «Того ж часу Новий рік зустрічають» — чипи-посилання на сторінки країн того ж поясу. */
export function CountryNeighbours({
  data,
  iso,
  zoneId,
  className,
}: {
  data: Dataset;
  iso: string;
  zoneId: string;
  className?: string;
}) {
  const t = useTranslations('prelaunch.country');
  const site = usePrefestSite();
  const list = useMemo(() => zoneNeighbours(data, iso, zoneId), [data, iso, zoneId]);
  if (!list.length) return null;
  return (
    <section className={className} aria-labelledby="near-h" data-country-neighbours="">
      <h2 id="near-h" className="text-headline-sm text-text">
        {t('neighborsTitle')}
      </h2>
      <ul className={s.chips}>
        {list.map((c) => (
          <li key={c.iso}>
            <NextLink className={s.chipLink} href={site?.countryAt?.(c, zoneId) ?? countryHref(c, { zoneId })}>
              <Flag code={c.flagCode} diameter={24} decorative />
              {c.name.uk}
            </NextLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
