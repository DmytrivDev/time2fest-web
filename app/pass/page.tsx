import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { PassPage } from '@/components/pass/PassPage';
import { PassShell } from '@/components/pass/PassShell';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.pass');
  return fullSiteMetadata('/pass/', { title: t('title') });
}

export default function Pass() {
  return (
    <PassShell>
      <PassPage />
    </PassShell>
  );
}
