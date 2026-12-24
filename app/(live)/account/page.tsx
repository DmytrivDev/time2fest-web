import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { AccountPage } from '@/components/account/AccountPage';
import { LiveFrame } from '@/components/site/LiveFrame';
import { PREFEST } from '@/lib/site/status';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.account');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('account', fullSiteMetadata('/account/', { title: t('title') }));
}

/** Кабінет — у макеті `(live)`: на десктопі праворуч на місці чату меню кабінету (рішення власника 2026-11-08). */
export default function Account() {
  return (
    <LiveFrame page="account">
      <AccountPage skeletonTitle={PREFEST} />
    </LiveFrame>
  );
}
