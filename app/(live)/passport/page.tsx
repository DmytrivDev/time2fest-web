import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { LiveFrame } from '@/components/site/LiveFrame';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const PassportBody = process.env.NEXT_PUBLIC_PRELAUNCH === '1'
  ? (require('@/components/prelaunch/PassportPrelaunch') as typeof import('@/components/prelaunch/PassportPrelaunch')).PassportPrelaunch
  : (require('@/components/passport/PassportPage') as typeof import('@/components/passport/PassportPage')).PassportPage;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('passport', { text: 'siteMeta.passport' });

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
