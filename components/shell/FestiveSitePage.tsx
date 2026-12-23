'use client';

/**
 * Сторінка time2fest.com в оболонці повного сайту (SPEC-22b, рішення власника 2026-12-22: festive = time2fest.com + живі
 * функції). Вміст — той самий компонент передстарту (`PricingBody`, `HelpBody`, `NotFoundBody`), не копія; навколо —
 * шапка, меню й підвал повного сайту (вони вже як на time2fest.com, 933030c0) і та сама розмітка, що дає `SiteShell`:
 * `.page` блоків time2fest.com з `data-locale` (ширина, поля, скидання відступів заголовків), `<main id="content">`.
 * Дані блоків — `buildSiteValue`, адреси без мови: `basePath` збірки додає `next/link` (як `FestiveHome`).
 *
 * Модуль вантажить лише повний сайт (`app/pricing/page.full.tsx`, `FestivePagesLazy`): стилі time2fest.com не потрапляють
 * у CSS демо.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useHeaderPass, useHeaderUser } from '@/components/auth/session';
import { NotifDialog } from '@/components/notifications/NotifDialog';
import { PrefestProvider, type PrefestSite } from '@/components/prefest/PrefestContext';
import { SkipLinks } from '@/components/primitives/a11y/SkipLinks';
import { cn } from '@/components/primitives/cn';
import type { SiteData } from '@/lib/prelaunch/site';
import { buildSiteValue } from '@/lib/prelaunch/siteValue';
import p from '@/components/prefest/prefest.module.css';
import site from '@/components/prelaunch/site.module.css';
import { Footer } from './Footer';
import { Header } from './Header';
import { Menu } from './Menu';

/** Адреса повного сайту — шлях без мови (`basePath` додає `next/link`). */
const ownPath = (path: string) => (path.startsWith('/') ? path : `/${path}`);

export function FestiveSitePage({ data, page, children }: { data: SiteData; page: string; children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const user = useHeaderUser();
  const hasPass = useHeaderPass();
  const value = useMemo(() => buildSiteValue(data, ownPath), [data]);
  const prefestSite = useMemo<PrefestSite>(() => ({ ...value.prefestSite, festive: true }), [value.prefestSite]);
  return (
    <PrefestProvider model={value.model} data={value.data} site={prefestSite}>
      <div className={cn(p.page, site.page)} data-page={page} data-locale={data.locale}>
        <SkipLinks targets={['content']} />
        <Header
          user={user}
          hasPass={hasPass}
          onMenuClick={() => setMenuOpen(true)}
          menuOpen={menuOpen}
          onNotificationsClick={() => setNotifOpen((v) => !v)}
        />
        <Menu open={menuOpen} onOpenChange={setMenuOpen} />
        <NotifDialog open={notifOpen} onOpenChange={setNotifOpen} />
        <main id="content" tabIndex={-1} className={cn('focus:outline-none', site.main)}>
          {children}
        </main>
        <Footer />
      </div>
    </PrefestProvider>
  );
}
