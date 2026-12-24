import type { Metadata } from 'next';
import { PassBuy } from '@/components/pass/PassBuy';
import { PassPage } from '@/components/pass/PassPage';
import { PassFrame } from '@/components/site/PassFrame';
import { SiteJsonLd, siteMeta } from '@/lib/i18n/fullSiteSeo';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Side = process.env.NEXT_PUBLIC_PRELAUNCH === '1'
  ? (require('@/components/pass/PassSide.prefest') as typeof import('@/components/pass/PassSide.prefest')).PassSide
  : (require('@/components/pass/PassSide.festive') as typeof import('@/components/pass/PassSide.festive')).PassSide;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('pass', { text: 'siteMeta.pass' });

export default function Pass() {
  return (
    <>
      <SiteJsonLd page="pass" />
      <PassFrame page="pass">
        <PassPage>
          <Side>
            <PassBuy variant="page" />
          </Side>
        </PassPage>
      </PassFrame>
    </>
  );
}
