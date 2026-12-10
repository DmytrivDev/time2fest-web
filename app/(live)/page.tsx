import { HomeLive } from '@/components/home/HomeLive';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';

/** SEO-теги головної повного сайту (SPEC-25 AC-13); демо — як було (заголовок з кореневого макета). */
export const metadata = fullSiteMetadata('/');

/** Головна, ефір (S-HOME-LIVE): склад сторінки — `components/home/HomeLive.tsx` (ІНВ 4.3). */
export default function LivePage() {
  return <HomeLive />;
}
