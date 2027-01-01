/**
 * Пас, запрошення стрімера, заявка стримера й подарунок: новий акаунт Google лишається на сторінці (власник 2026-12-23). Вміст сторінки один; до свята навколо нього `SiteShell`, на свято - каркас нижче.
 */
import type { ReactNode } from 'react';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';
import { PREFEST_FRAMES } from '@/lib/site/frames';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/SiteShell') as typeof import('@/components/prelaunch/SiteShell')).SiteShell : null;
const Festive = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/pass/PassShell') as typeof import('@/components/pass/PassShell')).PassShell;
/* eslint-enable @typescript-eslint/no-require-imports */

export function PassFrame({ page, children }: { page: 'pass' | 'streamer' | 'gift' | 'apply' | 'myGifts' | 'survey'; children: ReactNode }) {
  if (Prefest)
    return (
      <Prefest site={siteData(SITE_LOCALE)} {...PREFEST_FRAMES[page]}>
        {children}
      </Prefest>
    );
  return Festive ? (
    <Festive passCurrent={page === 'pass'} sidePanel={page === 'pass'} profileStep="none" notice={page === 'apply' ? 'streamer' : page === 'myGifts' || page === 'survey' ? 'gift' : page}>
      {children}
    </Festive>
  ) : null;
}
