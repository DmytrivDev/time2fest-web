import type { Metadata } from 'next';
import { JsonLd } from '@/components/prelaunch/JsonLd';
import { FestivePricing } from '@/components/shell/FestivePages';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/**
 * «Ціни» повного сайту (SPEC-22b): та сама сторінка, що на time2fest.com (`app/[locale]/pricing/page.pl.tsx`) — ті самі
 * метадані, JSON-LD і вміст (`PricingBody`), мовою збірки, в оболонці повного сайту.
 *
 * Розширення `.full.tsx` бачить лише повний сайт (`pageExtensions` у `next.config.ts`): демо цієї сторінки не має, його
 * список сторінок і CSS не змінюються (`tests/unit/site/festive-pages.test.tsx`).
 */
export function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SITE_LOCALE, 'pricing');
}

export default function Page() {
  return (
    <>
      <JsonLd locale={SITE_LOCALE} page="pricing" />
      <FestivePricing data={siteData(SITE_LOCALE)} />
    </>
  );
}
