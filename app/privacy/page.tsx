import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { legalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';

/** Службова сторінка (S-LEGAL): текст — той самий, що на time2fest.com (`content/prelaunch/legal/privacy.uk.md`). */
export const metadata = legalMetadata('privacy', SITE_LOCALE);

export default function Page() {
  return <SiteLegalPage id="privacy" />;
}
