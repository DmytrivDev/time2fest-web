import { HomeLive } from '@/components/home/HomeLive';
import type { Metadata } from 'next';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';

/**
 * SEO-теги головної повного сайту — ті самі, що на передстарті (SPEC-22b M2; JSON-LD `WebSite` + `Organization` англійською);
 * демо — як було (заголовок з кореневого макета).
 */
export function generateMetadata(): Promise<Metadata> {
  return sitePageMetadata('home', fullSiteMetadata('/'));
}

/** Головна, ефір (S-HOME-LIVE): склад сторінки — `components/home/HomeLive.tsx` (ІНВ 4.3). */
export default function LivePage() {
  return (
    <>
      <SiteJsonLd page="home" />
      <HomeLive />
    </>
  );
}
