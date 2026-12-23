import type { Metadata } from 'next';
import { NotFoundContent } from '@/components/shell/NotFoundContent';
import { FestiveNotFoundLazy } from '@/components/shell/FestivePagesLazy';
import { StaticShell } from '@/components/shell/StaticShell';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** Метадані 404 повного сайту — ті самі, що на time2fest.com (`app/[locale]/404/page.pl.tsx`); демо — як було. */
export async function generateMetadata(): Promise<Metadata> {
  if (!FULL_SITE_BUILD) return {};
  return pageMetadata(SITE_LOCALE, 'notFound');
}

/** Повний сайт — 404 time2fest.com (`NotFoundBody`: тексти й вигляд) в оболонці повного сайту (SPEC-22b); демо — як було. */
export default function NotFound() {
  if (FULL_SITE_BUILD && FestiveNotFoundLazy)
    return (
      <>
        <SiteJsonLd page="notFound" />
        <FestiveNotFoundLazy data={siteData(SITE_LOCALE)} />
      </>
    );
  return (
    <StaticShell>
      <NotFoundContent />
    </StaticShell>
  );
}
