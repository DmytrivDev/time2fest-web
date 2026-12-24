import type { Metadata } from 'next';
import { PricingBody } from '@/components/prelaunch/PricingPage';
import { SiteFrame } from '@/components/site/SiteFrame';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

/** «Ціни»: одна сторінка на обидва статуси. Розширення `.site.tsx` бачить лише сайт, не демо (`pageExtensions`). */
export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'pricing');
}

export default function Page() {
  return (
    <>
      <SiteJsonLd page="pricing" />
      <SiteFrame page="pricing">
        <PricingBody />
      </SiteFrame>
    </>
  );
}
