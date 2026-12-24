import type { Metadata } from 'next';
import { PassPage } from '@/components/pass/PassPage';
import { PassFrame } from '@/components/site/PassFrame';
import { SiteJsonLd, siteMeta } from '@/lib/i18n/fullSiteSeo';

export const generateMetadata = (): Promise<Metadata> => siteMeta('pass', { text: 'siteMeta.pass' });

export default function Pass() {
  return (
    <>
      <SiteJsonLd page="pass" />
      <PassFrame page="pass">
        <PassPage />
      </PassFrame>
    </>
  );
}
