import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { FestiveHelpLazy } from '@/components/shell/FestivePagesLazy';
import { legalCrumb, SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteLegalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';
import { siteData } from '@/lib/prelaunch/siteData';

/** Службова сторінка (S-LEGAL): метадані — як на time2fest.com (`app/[locale]/help/page.pl.tsx`); демо — як було. */
export function generateMetadata() {
  return siteLegalMetadata('help');
}

/**
 * Повний сайт — «Допомога» time2fest.com: форма звернення (`/api/support/contact`; людина увійшла — пошта облікового запису),
 * часті питання й «Коротко про сайт» (`HelpBody`), JSON-LD з тією самою крихтою (SPEC-22b). Демо — текстовий документ, як було.
 */
export default function Page() {
  if (FULL_SITE_BUILD && FestiveHelpLazy)
    return (
      <>
        <SiteJsonLd page="help" crumb={legalCrumb('help')} />
        <FestiveHelpLazy data={siteData(SITE_LOCALE)} />
      </>
    );
  return <SiteLegalPage id="help" />;
}
