import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { LiveFrame } from '@/components/site/LiveFrame';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const PassportBody = process.env.NEXT_PUBLIC_PRELAUNCH === '1'
  ? (require('@/components/prelaunch/PassportPrelaunch') as typeof import('@/components/prelaunch/PassportPrelaunch')).PassportPrelaunch
  : (require('@/components/passport/PassportPage') as typeof import('@/components/passport/PassportPage')).PassportPage;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.passport');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('passport', fullSiteMetadata('/passport/', { title: t('title') }));
}

/**
 * «Мій паспорт Нових років» — у макеті `(live)` з чатом праворуч, як «Мій графік» (рішення власника 2026-11-07):
 * велика листівка, «Поділитися» й пропозиція пасу відкриваються на місці чату.
 */
export default function Passport() {
  return (
    <LiveFrame page="passport">
      <PassportBody />
    </LiveFrame>
  );
}
