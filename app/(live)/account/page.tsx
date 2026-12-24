import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { AccountPage } from '@/components/account/AccountPage';
import { LiveFrame } from '@/components/site/LiveFrame';
import { PREFEST } from '@/lib/site/status';

export const generateMetadata = (): Promise<Metadata> => siteMeta('account', { text: 'siteMeta.account' });

/** Кабінет — у макеті `(live)`: на десктопі праворуч на місці чату меню кабінету (рішення власника 2026-11-08). */
export default function Account() {
  return (
    <LiveFrame page="account">
      <AccountPage skeletonTitle={PREFEST} />
    </LiveFrame>
  );
}
