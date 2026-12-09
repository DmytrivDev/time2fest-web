import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { AccountPage } from '@/components/account/AccountPage';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.account');
  return fullSiteMetadata('/account/', { title: t('title') });
}

/** Кабінет — у макеті `(live)`: на десктопі праворуч на місці чату меню кабінету (рішення власника 2026-11-08). */
export default function Account() {
  return <AccountPage />;
}
