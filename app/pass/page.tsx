import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/PassPage') as typeof import('@/components/prelaunch/PassPage')).PassPage : null;
const Festive = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/pass/PassPage') as typeof import('@/components/pass/PassPage')).PassPage;
const FestiveShell = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/pass/PassShell') as typeof import('@/components/pass/PassShell')).PassShell;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Назва й опис: сайт - спільні для обох статусів, демо - зі словника. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.pass');
  return sitePageMetadata('pass', fullSiteMetadata('/pass/', { title: t('title') }));
}

export default function Pass() {
  return (
    <>
      <SiteJsonLd page="pass" />
      {Prefest ? <Prefest site={siteData(SITE_LOCALE)} /> : null}
      {/* Новий акаунт Google лишається на оформленні (власник 2026-12-23): нік і прапор - смугою «Налаштуй акаунт» після оплати. */}
      {FestiveShell && Festive ? (
        <FestiveShell sidePanel profileStep="none">
          <Festive />
        </FestiveShell>
      ) : null}
    </>
  );
}
