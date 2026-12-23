import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { PassPage } from '@/components/pass/PassPage';
import { PassShell } from '@/components/pass/PassShell';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.pass');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('pass', fullSiteMetadata('/pass/', { title: t('title') }));
}

export default function Pass() {
  return (
    // Новий акаунт Google лишається на оформленні (власник 2026-12-23): нік і прапор - смугою «Налаштуй акаунт» після оплати.
    <PassShell sidePanel profileStep="none">
      <SiteJsonLd page="pass" />
      <PassPage />
    </PassShell>
  );
}
