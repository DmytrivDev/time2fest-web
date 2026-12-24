/**
 * Вхід і реєстрація. Вміст сторінки один; до свята навколо нього `SiteShell`, на свято - каркас нижче.
 */
import type { ReactNode } from 'react';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';
import { PREFEST_FRAMES, type FramedPage } from '@/lib/site/frames';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/SiteShell') as typeof import('@/components/prelaunch/SiteShell')).SiteShell : null;
const Festive = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/auth/AuthShell') as typeof import('@/components/auth/AuthShell')).AuthShell;
/* eslint-enable @typescript-eslint/no-require-imports */

export function AuthFrame({ page, children }: { page: FramedPage; children: ReactNode }) {
  if (Prefest)
    return (
      <Prefest site={siteData(SITE_LOCALE)} {...PREFEST_FRAMES[page]}>
        {children}
      </Prefest>
    );
  return Festive ? <Festive>{children}</Festive> : null;
}
