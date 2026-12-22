import { HomeLive } from '@/components/home/HomeLive';
import { FirstSceneEarly } from '@/components/scene/FirstSceneEarly';
import type { Metadata } from 'next';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';

/**
 * SEO-теги головної повного сайту — ті самі, що на передстарті (SPEC-22b M2; JSON-LD `WebSite` + `Organization` англійською);
 * демо — як було (заголовок з кореневого макета).
 */
export function generateMetadata(): Promise<Metadata> {
  return sitePageMetadata('home', fullSiteMetadata('/'));
}

/**
 * Головна, ефір (S-HOME-LIVE): склад сторінки — `components/home/HomeLive.tsx` (ІНВ 4.3). Повний сайт — святкова головна:
 * під живою частиною блоки time2fest.com мовою збірки (SPEC-22b, `components/home/FestiveHome.tsx`); демо — як було.
 */
export default function LivePage() {
  return (
    <>
      <SiteJsonLd page="home" />
      {/* Сцена плеєра в HTML з самого початку (холодне відкриття, 2026-12-22): `sizes` — як у сцени `PlayerBlock`. */}
      <FirstSceneEarly sizes="100vw" />
      <HomeLive festive={FULL_SITE_BUILD ? siteData(SITE_LOCALE) : null} />
    </>
  );
}
