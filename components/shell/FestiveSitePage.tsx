'use client';

/**
 * Сторінка time2fest.com в оболонці повного сайту (SPEC-22b, рішення власника 2026-12-22: festive = time2fest.com + живі
 * функції). Вміст — той самий компонент передстарту (`PricingBody`, `HelpBody`, `NotFoundBody`), не копія; навколо —
 * шапка, меню й підвал повного сайту (вони вже як на time2fest.com, 933030c0) і та сама розмітка, що дає `SiteShell`:
 * `.page` блоків time2fest.com з `data-locale` (ширина, поля, скидання відступів заголовків), `<main id="content">`.
 * Дані блоків — `buildSiteValue`, адреси без мови: `basePath` збірки додає `next/link` (як `FestiveHome`).
 *
 * Модуль вантажить лише `components/site/SiteFrame` на свято: стилі time2fest.com не потрапляють
 * у CSS демо.
 */
import { useMemo, type ReactNode } from 'react';
import { PrefestProvider, type PrefestSite } from '@/components/prefest/PrefestContext';
import { cn } from '@/components/primitives/cn';
import type { SiteData } from '@/lib/prelaunch/site';
import { buildSiteValue } from '@/lib/prelaunch/siteValue';
import p from '@/components/prefest/prefest.module.css';
import site from '@/components/prelaunch/site.module.css';
import { PageFrame } from './PageFrame';

/** Адреса повного сайту — шлях без мови (`basePath` додає `next/link`). */
const ownPath = (path: string) => (path.startsWith('/') ? path : `/${path}`);

export function FestiveSitePage({ data, page, children }: { data: SiteData; page: string; children: ReactNode }) {
  const value = useMemo(() => buildSiteValue(data, ownPath), [data]);
  const prefestSite = useMemo<PrefestSite>(() => ({ ...value.prefestSite, festive: true }), [value.prefestSite]);
  return (
    <PrefestProvider model={value.model} data={value.data} site={prefestSite}>
      <PageFrame className={cn(p.page, site.page)} attrs={{ 'data-page': page, 'data-locale': data.locale }}>
        <main id="content" tabIndex={-1} className={cn('focus:outline-none', site.main)}>
          {children}
        </main>
      </PageFrame>
    </PrefestProvider>
  );
}
